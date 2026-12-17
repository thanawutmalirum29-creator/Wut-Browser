package dev.wut.browser.host

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.os.SystemClock
import android.text.Html
import android.text.StaticLayout
import android.text.TextPaint
import android.text.style.URLSpan
import android.util.Base64
import androidx.core.graphics.createBitmap
import java.io.ByteArrayOutputStream
import java.net.Proxy
import java.net.URI
import java.security.MessageDigest
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.*
import okhttp3.Call
import okhttp3.Dns
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import org.json.JSONObject

/** A bounded, read-only HTTPS reader. No WebView, page scripts, subresources, cookies or forms. */
internal class TextHostPage(private var height: Int, initial: String) : HostPage {
    private companion object {
        const val MAX_BYTES = 192 * 1024L
        val client = OkHttpClient.Builder().proxy(Proxy.NO_PROXY)
            .dns(object : Dns {
                override fun lookup(hostname: String) = HostEgress.resolve("$hostname:443")
            })
            .protocols(listOf(Protocol.HTTP_1_1))
            .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
            .callTimeout(10, TimeUnit.SECONDS).build()
    }

    private data class Link(val start: Int, val end: Int, val target: String)
    private data class Article(val text: String, val links: List<Link> = emptyList())

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val history = mutableListOf<String>()
    private var index = -1
    private var pending: Call? = null
    private var viewport = HostViewport.display
    private var scroll = 0
    private var down: Float? = null
    private var dragged = false
    private var version = 0L
    private var article = Article("")
    private var layout: StaticLayout? = null
    private var cache: Pair<Triple<Long, Int, Int>, JSONObject>? = null
    override var url = initial
        private set
    override val title get() = "Wut · Text · " + URI(url).host

    init { visit(initial) }

    private fun load(target: String) {
        require(HostEgress.allowed(target))
        pending?.cancel()
        url = target
        replace(Article("Loading…"))
        val request = Request.Builder().url(target).header("Accept", "text/html, text/plain").build()
        require(request.url.host.equals(URI(target).host, ignoreCase = true))
        val call = client.newCall(request)
        pending = call
        scope.launch {
            val content = try {
                withContext(Dispatchers.IO) { read(call, target) }
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) { Article("Cannot read this page. Text mode supports small public HTTPS pages only.") }
            if (pending === call) {
                pending = null
                replace(content)
            }
        }
    }

    private fun read(call: Call, base: String): Article = call.execute().use { response ->
        if (response.isRedirect) {
            val target = URI(base).resolve(requireNotNull(response.header("Location"))).toString()
            require(HostEgress.allowed(target))
            return Article("Follow redirect → $target", listOf(Link(0, Int.MAX_VALUE, target)))
        }
        require(response.isSuccessful)
        val body = requireNotNull(response.body)
        val type = requireNotNull(body.contentType())
        require(type.type == "text" && type.subtype in listOf("html", "plain"))
        val source = body.source()
        val partial = source.request(MAX_BYTES)
        val raw = source.readString(if (partial) MAX_BYTES else source.buffer.size, type.charset(Charsets.UTF_8) ?: Charsets.UTF_8)
        if (type.subtype == "plain") return Article(raw.take(32_000))
        // Html.fromHtml with no image getter performs no network requests.
        val clean = buildString {
            var start = 0
            val hidden = Regex("(?i)<(head|style|script|svg)\\b")
            while (start < raw.length) {
                val tag = hidden.find(raw, start) ?: break
                append(raw, start, tag.range.first)
                val closing = "</" + tag.groupValues[1] + ">"
                val end = raw.indexOf(closing, tag.range.last, ignoreCase = true)
                start = if (end == -1) raw.length else end + closing.length
            }
            append(raw, start, raw.length)
        }
        require(clean.count { it == '<' } <= 4096)
        val page = Html.fromHtml(clean, Html.FROM_HTML_MODE_COMPACT)
        val text = page.toString().take(32_000)
        val links = page.getSpans(0, text.length, URLSpan::class.java).take(256).mapNotNull { span ->
            val link = runCatching { URI(base).resolve(span.url).toString() }.getOrNull() ?: return@mapNotNull null
            if (HostEgress.allowed(link)) Link(page.getSpanStart(span), page.getSpanEnd(span), link) else null
        }
        Article(text.ifBlank { "This page needs a full browser. Text mode cannot run games or scripts." }, links)
    }

    private fun replace(value: Article) {
        article = value
        scroll = 0
        down = null
        layout = null
        version++
    }

    override suspend fun navigate(url: String) = visit(url)

    private fun visit(url: String) {
        require(HostEgress.allowed(url))
        history.subList(index + 1, history.size).clear()
        if (history.size == 32) history.removeAt(0)
        history.add(url)
        index = history.lastIndex
        load(url)
    }

    override suspend fun history(op: String) {
        when (op) {
            "back" -> if (index > 0) index-- else return
            "forward" -> if (index < history.lastIndex) index++ else return
            "reload" -> Unit
            else -> return
        }
        load(history[index])
    }

    override suspend fun resize(height: Int, viewport: HostViewport?) {
        this.height = height
        if (viewport != null && this.viewport != viewport) {
            this.viewport = viewport
            replace(article)
        }
    }

    private fun lines(): StaticLayout = layout ?: run {
        val paint = TextPaint(TextPaint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            textSize = (viewport.width / 43f).coerceIn(12f, 32f)
        }
        val body = android.text.SpannableString(article.text)
        article.links.forEach { link ->
            val end = link.end.coerceAtMost(body.length)
            if (link.start in 0 until end) body.setSpan(android.text.style.ForegroundColorSpan(0xff94d6ff.toInt()),
                link.start, end, android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        }
        StaticLayout.Builder.obtain(body, 0, body.length, paint, (viewport.width - 24).coerceAtLeast(1))
            .build().also { layout = it }
    }

    override suspend fun input(command: JSONObject): JSONObject {
        val result = JSONObject().put("ok", true)
        if (command.optString("op") != "game") return result.put("ok", false)
        val page = lines()
        val y = (command.optDouble("y", 0.0).coerceIn(0.0, 1.0) * viewport.height).toFloat()
        fun move(delta: Int) {
            scroll = (scroll + delta).coerceIn(0, (page.height + 24 - viewport.height).coerceAtLeast(0))
            version++
        }
        when (command.optString("type")) {
            "wheel" -> move(command.getInt("dy").coerceIn(-4096, 4096))
            "down", "touchStart" -> { down = y; dragged = false }
            "move", "touchMove" -> down?.let {
                if (kotlin.math.abs(it - y) >= 1f) { move((it - y).toInt()); dragged = true }
                down = y
            }
            "tap", "up", "touchEnd" -> {
                val tap = command.getString("type") == "tap" || (down != null && !dragged)
                down = null
                if (tap) {
                    val x = (command.getDouble("x") * viewport.width).toFloat() - 12
                    val top = scroll + y.toInt() - 12
                    val line = page.getLineForVertical(top)
                    if (top in 0 until page.height && x in page.getLineLeft(line)..page.getLineRight(line)) {
                        val offset = page.getOffsetForHorizontal(line, x)
                        article.links.firstOrNull { offset in it.start until it.end }?.let { navigate(it.target) }
                    }
                }
            }
            "release", "touchCancel" -> down = null
            else -> return result.put("ok", false)
        }
        return result
    }

    override suspend fun snapshot(known: String, limit: Int?, jpeg: Int, fps: Int): JSONObject {
        val size = viewport.image(limit ?: height)
        val key = Triple(version, size.height, jpeg)
        val frame = cache?.takeIf { it.first == key }?.second ?: run {
            val start = SystemClock.elapsedRealtime()
            val page = lines()
            val offset = scroll
            val area = viewport
            val bytes = withContext(Dispatchers.Default) {
                val bitmap = createBitmap(size.width, size.height)
                try {
                    val canvas = Canvas(bitmap)
                    canvas.drawColor(0xff151928.toInt())
                    canvas.scale(size.width.toFloat() / area.width, size.height.toFloat() / area.height)
                    canvas.translate(12f, 12f - offset)
                    page.draw(canvas)
                    val stream = ByteArrayOutputStream()
                    check(bitmap.compress(Bitmap.CompressFormat.JPEG, jpeg, stream))
                    stream.toByteArray()
                } finally { bitmap.recycle() }
            }
            if (key.first != version) throw HostRejection("recovering")
            val hash = Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(bytes),
                Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
            JSONObject().put("hash", hash).put("data", Base64.encodeToString(bytes, Base64.NO_WRAP))
                .put("captureMs", 0).put("encodeMs", SystemClock.elapsedRealtime() - start).also { cache = key to it }
        }
        return JSONObject().put("hash", frame.get("hash")).put("captureMs", frame.get("captureMs"))
            .put("encodeMs", frame.get("encodeMs")).put("data", if (known == frame.getString("hash")) JSONObject.NULL else frame.get("data"))
    }

    override fun close() {
        pending?.cancel()
        pending = null
        scope.cancel()
        version++
        cache = null
    }
}
