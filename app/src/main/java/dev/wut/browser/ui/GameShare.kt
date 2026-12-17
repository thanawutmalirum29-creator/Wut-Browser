package dev.wut.browser.ui

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.*
import android.util.Base64
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import dev.wut.browser.MainActivity
import dev.wut.browser.core.BrowserTab
import dev.wut.browser.core.WOLVESVILLE_URL
import dev.wut.browser.core.RoomControls
import dev.wut.browser.core.UrlPolicy
import dev.wut.browser.host.CloudHostService
import dev.wut.browser.host.PeerScreens
import dev.wut.browser.host.PeerWire
import kotlinx.coroutines.*
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import kotlin.math.roundToInt

/** A single offer can have at most one outstanding request. A lost response
 * or reconnect cannot create another game. Only the host can approve it. */
internal class ScreenRequest {
    var status by mutableStateOf("idle")
        private set
    private var ticket = PeerWire.token()
    fun describe(): JSONObject = JSONObject().put("status",status).apply {
        if (status != "waiting" && status != "opening") put("ticket",ticket)
    }
    fun request(key: String): Boolean {
        if (ticket != key || status == "waiting" || status == "opening") return false
        status = "waiting"
        return true
    }
    fun expire(key: String) { if (ticket == key) decide(false) }
    fun decide(allow: Boolean): Boolean {
        if (status != "waiting") return false
        status = if (allow) "opening" else "declined"
        ticket = PeerWire.token()
        return allow
    }
    fun finish(opened: Boolean) {
        if (status == "opening") status = if (opened) "added" else "unavailable"
    }
}

/** A frame ticket belongs to a single live view and is consumed before dispatch. */
internal class GameFrameTicket {
    private val keys = linkedMapOf<String,Long>()
    private var size = 0 to 0
    fun issue(w: Int, h: Int, now: Long): String {
        if (size != (w to h)) keys.clear()
        size = w to h
        if (keys.size >= 2) keys.remove(keys.keys.first())
        return PeerWire.token().also { keys[it] = now + 4000 }
    }
    fun consume(id: String, w: Int, h: Int, now: Long): Boolean {
        if (id.isEmpty() || size != (w to h) || now >= (keys[id] ?: return false)) return false
        keys.clear()
        return true
    }
}

internal class GameShare(private val activity: MainActivity) {
    private val engine get() = activity.engine
    private data class Screen(val tab: BrowserTab, val view: WebsiteView, val document: Long,
                              val label: String, val ticket: GameFrameTicket = GameFrameTicket())
    private var screens = linkedMapOf<String, Screen>()
    var addition by mutableStateOf(ScreenRequest())
        private set
    var peerCode = ""
        private set
    var active by mutableStateOf(false)
        private set
    private var endpoint: Messenger? = null

    fun available() = RoomControls.targets(engine.tabs).filter {
        it.cloud == null && it.id in engine.visibleIds && engine.sameRoomTab(it) &&
            engine.roomResident(it.id) is WebsiteView && it.progress == 100
    }

    private fun current(screen: Screen): Boolean {
        val id = screen.tab.id
        return active && activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) &&
            activity.hasWindowFocus() && id in engine.visibleIds && engine.sameRoomTab(screen.tab) &&
            engine.roomReady(id, screen.view) && engine.roomDocument(id) == screen.document &&
            UrlPolicy.origin(screen.view.url.orEmpty()) == UrlPolicy.origin(screen.tab.url)
    }

    fun stop() {
        if (!active) return
        active = false
        screens = linkedMapOf()
        addition = ScreenRequest()
        endpoint = null
        activity.sendBroadcast(Intent(CloudHostService.QUERY).setPackage(activity.packageName)
            .putExtra("op", "stopGames"))
    }

    fun start(device: String, approved: List<BrowserTab>, control: Boolean) {
        val eligible = available().associateBy { it.id }
        val chosen = approved.filter {
            eligible[it.id]?.let { live -> live.profileId == it.profileId && live.url == it.url } == true
        }
        if (chosen.isEmpty()) return
        stop()
        val offer = chosen.associateTo(linkedMapOf()) { tab ->
            val profile = engine.profiles.single { it.id == tab.profileId }
            val label = profile.name + (profile.sessionNumber?.let { " · #$it" } ?: "")
            PeerWire.token() to Screen(tab, engine.roomResident(tab.id) as WebsiteView,
                engine.roomDocument(tab.id), label)
        }
        peerCode = device.take(10)
        screens = offer
        active = true
        endpoint = Messenger(Handler(Looper.getMainLooper()) { msg ->
            if (screens !== offer || msg.sendingUid != android.os.Process.myUid()) return@Handler true
            if (msg.what == PeerScreens.STOP) {
                stop()
            } else if (msg.what == PeerScreens.REQUEST) {
                val reply = msg.replyTo
                val request = msg.data.getString("body").orEmpty()
                val until = msg.data.getLong("until")
                activity.lifecycleScope.launch {
                    val value = runCatching {
                        check(screens === offer && SystemClock.elapsedRealtime() < until)
                        execute(JSONObject(request), control).toString()
                    }.getOrNull()
                    runCatching {
                        reply.send(Message.obtain().apply {
                            data = Bundle().apply { if (screens === offer) putString("reply", value) }
                        })
                    }
                }
            }
            true
        })
        activity.sendBroadcast(Intent(CloudHostService.QUERY).setPackage(activity.packageName)
            .putExtra("op","shareGames").putExtra("games",endpoint).putExtra("value",device))
    }

    fun decide(change: ScreenRequest, allow: Boolean) {
        if (!active || change !== addition || !change.decide(allow)) return
        val offer = screens
        activity.lifecycleScope.launch {
            var opened = false
            try {
                if (offer !== screens || !engine.networkReady || !engine.multiProfileSupported) return@launch
                val id = engine.addTab(WOLVESVILLE_URL, isGame = true, select = false)
                if (id.isEmpty()) return@launch
                engine.setVisibleTabs(engine.visibleIds.toList() + id)
                val ready = withTimeoutOrNull(30_000L) {
                    while (screens === offer && id in engine.visibleIds) {
                        val tab = engine.tab(id) ?: break
                        if (tab.error != null || !RoomControls.allowed(tab.url)) break
                        val view = engine.roomResident(id) as? WebsiteView
                        if (view != null && engine.roomReady(id,view)) {
                            val profile = engine.profiles.single { it.id == tab.profileId }
                            return@withTimeoutOrNull Screen(tab,view,engine.roomDocument(id),
                                profile.name + (profile.sessionNumber?.let { " · #$it" } ?: ""))
                        }
                        delay(120)
                    }
                    null
                }
                if (screens === offer && ready != null) {
                    offer[PeerWire.token()] = ready
                    opened = true
                }
            } finally {
                change.finish(opened)
                if (!opened && screens === offer) activity.onMessage(
                    "ตรวจจอใหม่ที่โฮสต์ก่อนลองอีกครั้ง / Check the host screen before retrying")
            }
        }
    }

    private suspend fun execute(request: JSONObject, control: Boolean): JSONObject {
        val action = request.getString("action")
        if (action == "list") {
            val list = JSONArray()
            screens.forEach { (key,s) -> list.put(JSONObject().put("id",key).put("label",s.label)) }
            return JSONObject().put("screens",list).put("control",control).apply {
                if (control) put("addition",addition.describe())
            }
        }
        if (action == "request") {
            check(control && active)
            val change = addition
            if (change.request(request.getString("ticket"))) {
                activity.lifecycleScope.launch {
                    delay(60_000)
                    change.expire(request.getString("ticket"))
                }
            }
            return change.describe()
        }
        val key = request.getString("screen")
        val screen = screens.getValue(key)
        check(current(screen))
        val view = screen.view
        val w = view.width
        val h = view.height
        if (action == "tap") {
            check(control && screen.ticket.consume(request.getString("frame"),w,h,SystemClock.elapsedRealtime()))
            val tap = JSONObject().put("op","game").put("type","tap")
                .put("x",request.getDouble("x")).put("y",request.getDouble("y"))
            RemoteViewInput(view) { screens[key] === screen && current(screen) }.input(tap)
            return JSONObject().put("ok",true)
        }
        check(action == "frame")
        // Capture only this WebView. Never capture the window, other apps or browser chrome.
        val scale = minOf(1f, request.getInt("edge").toFloat() / maxOf(w,h))
        val bitmap = Bitmap.createBitmap((w*scale).roundToInt().coerceAtLeast(1),
            (h*scale).roundToInt().coerceAtLeast(1), Bitmap.Config.ARGB_8888)
        val jpeg = try {
            val canvas = Canvas(bitmap)
            canvas.scale(scale,scale)
            canvas.translate(-view.scrollX.toFloat(),-view.scrollY.toFloat())
            view.draw(canvas)
            withContext(Dispatchers.Default) {
                val out = ByteArrayOutputStream()
                check(bitmap.compress(Bitmap.CompressFormat.JPEG,65,out) && out.size() <= 240000)
                Base64.encodeToString(out.toByteArray(),Base64.NO_WRAP)
            }
        } finally { bitmap.recycle() }
        check(screens[key] === screen && current(screen) && view.width == w && view.height == h)
        return JSONObject().put("image",jpeg).put("frame",screen.ticket.issue(w,h,SystemClock.elapsedRealtime()))
    }
}

@Composable
internal fun ScreenRequestDialog(share: GameShare, th: Boolean) {
    val change = share.addition
    if (change.status != "waiting") return
    fun t(en: String, thai: String) = if (th) thai else en
    AlertDialog(onDismissRequest = { share.decide(change,false) },
        title = { Text(share.peerCode + t(" requests a screen"," ขอจอเพิ่ม")) },
        text = { Text(t("Create one new Wolvesville session here and share it with this device?",
            "สร้างเซสชัน Wolvesville เพิ่ม 1 จอที่โฮสต์และให้เครื่องนี้ควบคุมด้วยใช่ไหม")) },
        confirmButton = { TextButton({ share.decide(change,true) }) { Text(t("Create and share","สร้างและแชร์")) } },
        dismissButton = { TextButton({ share.decide(change,false) }) { Text(t("Decline","ปฏิเสธ")) } })
}

@Composable
internal fun GameShareButton(activity: MainActivity, th: Boolean, handle: String) {
    val share = activity.gameShare
    var chosen by remember(handle) { mutableStateOf(emptyList<BrowserTab>()) }
    fun t(en: String, thai: String) = if (th) thai else en
    if (share.active) {
        TextButton(share::stop) { Text(t("Stop sharing games","หยุดแชร์เกม")) }
        return
    }
    val available = share.available()
    TextButton({ chosen = available }, enabled = available.isNotEmpty()) {
        Text(t("Share visible Wolvesville screens (${available.size})","แชร์จอ Wolvesville ในผัง (${available.size})"))
    }
    if (chosen.isEmpty()) return
    fun begin(control: Boolean) { share.start(handle,chosen,control); chosen = emptyList() }
    AlertDialog(onDismissRequest = { chosen = emptyList() },
        title = { Text(t("Share ${chosen.size} screens with ","แชร์ ${chosen.size} จอให้ ") + handle.take(10)) },
        text = { Text(t("Shares your signed-in game screens. Keep this app open. Tap access lets this device act as you. Stop before entering private data.",
            "เครื่องนี้จะเห็นจอเกมที่ล็อกอินอยู่ หากให้สิทธิ์แตะจะเล่นแทนคุณได้ เปิดแอปค้างไว้และหยุดแชร์ก่อนกรอกข้อมูลส่วนตัว")) },
        dismissButton = { TextButton({ chosen = emptyList() }) { Text(t("Cancel","ยกเลิก")) } },
        confirmButton = {
            TextButton({ begin(false) }) { Text(t("View only","ดูอย่างเดียว")) }
            TextButton({ begin(true) }) { Text(t("Allow taps","อนุญาตให้แตะ")) }
        })
}
