package dev.wut.browser.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.view.MotionEvent
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.webkit.WebView
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.*
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import org.json.JSONTokener

// One Compose overlay at the selected pane's parent. Website JavaScript has
// neither a native message handler nor a clipboard bridge.
internal class WebsiteView(context: Context) : WebView(context) {
    var sharing = false
    var above by mutableStateOf(false)
        private set
    var kind by mutableStateOf("")
        private set
    var manual by mutableStateOf(false)
        private set
    private var generation = 0
    private val ime get() = context.getSystemService(InputMethodManager::class.java)
    private val atStart get() = WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)

    fun installEditor(source: String) {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) WebViewCompat.addDocumentStartJavaScript(this, source, setOf("*"))
    }

    fun loaded(source: String) {
        if (!atStart) evaluateJavascript(source, null)
    }

    // Input mode is set before the document focuses. Withhold the native
    // connection as well, including on WebView builds that ignore inputmode.
    override fun onCreateInputConnection(outAttrs: EditorInfo) =
        if (manual) super.onCreateInputConnection(outAttrs) else null

    // WebView handles taps and accessibility clicks in super.onTouchEvent.
    // Calling performClick here as well would turn scroll gestures into clicks.
    @android.annotation.SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (sharing) return super.onTouchEvent(event)
        if (event.actionMasked == MotionEvent.ACTION_DOWN) dismissKeys()
        val result = super.onTouchEvent(event)
        if (event.actionMasked == MotionEvent.ACTION_UP) {
            above = event.rawY > rootView.height * 0.58f
            val ticket = generation
            postDelayed({
                if (ticket == generation && isAttachedToWindow && hasWindowFocus()) {
                    evaluateJavascript("window.WutEditor?.kind()") { value ->
                        if (generation == ticket) kind = value.trim('"').takeIf {
                            it in setOf("text", "number", "pin", "password")
                        }.orEmpty()
                    }
                }
            }, 60)
        }
        return result
    }

    fun dismissKeys() {
        generation++
        kind = ""
        if (manual) systemKeyboard(false)
    }

    fun systemKeyboard(enabled: Boolean) {
        manual = enabled
        if (!enabled) ime.hideSoftInputFromWindow(windowToken, 0)
        val ticket = generation
        evaluateJavascript("window.WutEditor?.system($enabled)") {
            if (isAttachedToWindow && ticket == generation) {
                ime.restartInput(this)
                if (manual && hasWindowFocus()) ime.showSoftInput(this, 0)
            }
        }
    }

    fun edit(op: String, arg: String = "") {
        if (kind.isEmpty() || !isAttachedToWindow || !hasWindowFocus() || manual) return
        val clipboard = context.getSystemService(ClipboardManager::class.java)
        val ticket = generation
        if (op == "paste") {
            val text = runCatching { clipboard.primaryClip?.getItemAt(0)?.text?.toString() }.getOrNull()
            if (!text.isNullOrEmpty()) edit("insert", text)
            return
        }
        val copy = op == "copy" || op == "cutSelection"
        if (copy && (kind == "password" || kind == "pin")) return
        val cmd = JSONObject().put("op", if (copy) "copy" else op).put(if (op == "key") "key" else "text", arg)
        evaluateJavascript("window.WutEditor?.edit($cmd)") { value ->
            if (copy && generation == ticket && hasWindowFocus() && isAttachedToWindow) {
                val text = runCatching { JSONTokener(value).nextValue() as? String }.getOrNull()
                if (!text.isNullOrEmpty() && runCatching {
                        clipboard.setPrimaryClip(ClipData.newPlainText("Wut", text))
                    }.isSuccess && op == "cutSelection") edit("cut", text)
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun WebsiteKeyboard(view: WebsiteView?, th: Boolean, modifier: Modifier) {
    if (view == null) return
    DisposableEffect(view) { onDispose { view.dismissKeys() } }
    if (view.kind.isEmpty()) return
    val shown = WindowInsets.isImeVisible
    if (view.manual) {
        var wasShown by remember(view) { mutableStateOf(false) }
        LaunchedEffect(shown) {
            if (shown) wasShown = true
            else {
                if (!wasShown) delay(1500)
                if (view.manual) view.systemKeyboard(false)
            }
        }
        return
    }
    if (shown) return
    BackHandler { view.dismissKeys() }
    WutKeyboardLayout(view, view.kind, th, modifier, view::edit, { view.systemKeyboard(true) }, view::dismissKeys)
}

@Composable
internal fun WutKeyboardLayout(
    owner: Any, kind: String, th: Boolean, modifier: Modifier,
    onEdit: (String, String) -> Unit, system: () -> Unit, hide: () -> Unit,
) {
    val currentEdit by rememberUpdatedState(onEdit)
    fun edit(op: String, value: String = "") = currentEdit(op, value)
    var thai by remember { mutableStateOf(th) }
    var digits by remember(owner, kind) { mutableStateOf(kind in setOf("number", "pin")) }
    var shift by remember(owner) { mutableIntStateOf(0) }
    val keyHeight = with(LocalDensity.current) { (LocalWindowInfo.current.containerSize.height / 12).toDp().coerceIn(28.dp, 52.dp) }
    val rows = when {
        digits && shift != 0 -> listOf("~" + 96.toChar() + "|•√π÷×∆", "$€£¥^°={}\\", "[]<>*©®…")
        digits -> listOf("1234567890", "@#฿%&-+()", "!?\"':;_/,")
        thai && shift != 0 -> listOf("+๑๒๓๔ู฿๕๖๗๘๙", "๐\"ฎฑธํ๊ณฯญฐ,ฅ", "ฤฆฏโฌ็๋ษศซ.", "()ฉฮฺ์?ฒฬฦ")
        thai -> listOf("ๅ/-ภถุึคตจขช", "ๆไำพะัีรนยบลฃ", "ฟหกดเ้่าสวง", "ผปแอิืทมใฝ")
        else -> listOf("qwertyuiop", "asdfghjkl", "zxcvbnm").map { if (shift > 0) it.uppercase() else it }
    }
    @Composable fun RowScope.control(icon: ImageVector, name: String, action: () -> Unit) {
        IconButton(action, Modifier.weight(1f).fillMaxHeight()) { Icon(icon, name, Modifier.size(21.dp)) }
    }
    @Composable fun RowScope.letter(value: String, weight: Float = 1f, action: () -> Unit) {
        Surface(onClick = action, modifier = Modifier.weight(weight).fillMaxHeight().padding(1.dp),
            shape = MaterialTheme.shapes.small, color = MaterialTheme.colorScheme.surface) {
            Box(contentAlignment = androidx.compose.ui.Alignment.Center) {
                Text(value, fontSize = if (value.length > 1) 13.sp else 17.sp, maxLines = 1)
            }
        }
    }
    CompositionLocalProvider(LocalMinimumInteractiveComponentSize provides 0.dp) {
        Surface(modifier, color = MaterialTheme.colorScheme.surfaceVariant, shadowElevation = 6.dp) {
            Column(Modifier.padding(3.dp)) {
                Row(Modifier.fillMaxWidth().height(keyHeight)) {
                    control(Icons.Default.ContentCopy, "Copy") { edit("copy") }
                    control(Icons.Default.ContentCut, "Cut") { edit("cutSelection") }
                    control(Icons.Default.ContentPaste, "Paste") { edit("paste") }
                    control(Icons.Default.SelectAll, "Select all") { edit("all") }
                    control(Icons.AutoMirrored.Filled.KeyboardArrowLeft, "Left") { edit("key", "ArrowLeft") }
                    control(Icons.AutoMirrored.Filled.KeyboardArrowRight, "Right") { edit("key", "ArrowRight") }
                    control(Icons.Default.Keyboard, "System keyboard") { system() }
                    control(Icons.Default.KeyboardHide, "Hide") { hide() }
                }
                rows.forEachIndexed { i, row ->
                    Row(Modifier.fillMaxWidth().height(keyHeight)) {
                        if (i == rows.lastIndex) control(when (shift) {
                            2 -> Icons.Default.KeyboardCapslock
                            1 -> Icons.Default.ArrowUpward
                            else -> Icons.Default.KeyboardArrowUp
                        }, "Shift") { shift = (shift + 1) % if (digits) 2 else 3 }
                        row.forEach { c -> letter(c.toString()) {
                            edit("insert", c.toString())
                            if (shift == 1 && !digits) shift = 0
                        } }
                        if (i == rows.lastIndex) Box(Modifier.weight(1.35f).fillMaxHeight().pointerInput(owner) {
                            detectTapGestures(onPress = {
                                coroutineScope {
                                    edit("key", "Backspace")
                                    val repeat = launch {
                                        delay(410)
                                        while (true) { edit("key", "Backspace"); delay(74) }
                                    }
                                    try { tryAwaitRelease() } finally { repeat.cancel() }
                                }
                            })
                        }, contentAlignment = androidx.compose.ui.Alignment.Center) {
                            Icon(Icons.AutoMirrored.Filled.Backspace, "Backspace")
                        }
                    }
                }
                Row(Modifier.fillMaxWidth().height(keyHeight)) {
                    letter(if (digits) "ABC" else "?123", 1.4f) { digits = !digits; shift = 0 }
                    control(Icons.Default.Language, "Language") { thai = !thai; digits = false; shift = 0 }
                    letter(",", 1f) { edit("insert", ",") }
                    letter(if (thai) "ไทย" else "English", 4f) { edit("insert", " ") }
                    letter(".", 1f) { edit("insert", ".") }
                    control(Icons.AutoMirrored.Filled.KeyboardReturn, "Enter") { edit("key", "Enter") }
                }
            }
        }
    }
}
