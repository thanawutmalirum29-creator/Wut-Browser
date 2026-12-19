package dev.wut.browser.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.SystemClock
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.SoundEffectConstants
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.webkit.WebView
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.*
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.onLongClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import dev.wut.browser.core.RoomControls
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import org.json.JSONTokener

// One Compose overlay at the selected pane's parent. Website JavaScript has
// neither a native message handler nor a clipboard bridge.
internal class WebsiteView(context: Context) : WebView(context) {
    val traffic = dev.wut.browser.engine.WebRequestWindow()
    @Volatile var blockChallenge = false
    var sharing by mutableStateOf(false)
    private var retired = false
    private var systemDefault = false
    private var systemScript: androidx.webkit.ScriptHandler? = null
    var preview by mutableStateOf<InputPreview?>(null)
        private set
    var kind by mutableStateOf("")
        private set
    var manual by mutableStateOf(false)
        private set
    private var generation = 0
    private var previewRequest = 0
    private val ime get() = context.getSystemService(InputMethodManager::class.java)
    private val atStart get() = WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)

    fun installEditor(source: String) {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) WebViewCompat.addDocumentStartJavaScript(this, source, setOf("*"))
    }

    fun loaded(source: String) {
        if (!atStart) evaluateJavascript(source, null)
        if (systemDefault) evaluateJavascript("window.WutEditor?.preferSystem?.(true)", null)
    }

    override fun destroy() {
        retired = true
        generation++
        systemScript = null
        super.destroy()
    }

    fun useSystemDefault(enabled: Boolean) {
        if (retired) return
        val allow = enabled && !sharing
        if (allow == systemDefault) return
        dismissKeys()
        systemDefault = allow
        systemScript?.remove()
        val script = "window.WutEditor?.preferSystem?.($allow)"
        // Registered after the editor so the same mode applies on subsequent navigations.
        systemScript = if (allow && atStart) WebViewCompat.addDocumentStartJavaScript(this, script, setOf("*")) else null
        evaluateJavascript(script, null)
        if (isAttachedToWindow && hasFocus()) ime.restartInput(this)
    }

    // Input mode is set before the document focuses. Withhold the native
    // connection as well, including on WebView builds that ignore inputmode.
    override fun onCreateInputConnection(outAttrs: EditorInfo) =
        if (sharing || (!systemDefault && !manual)) null else super.onCreateInputConnection(outAttrs).also {
            if (systemDefault || kind == "pin" || kind == "password") {
                outAttrs.imeOptions = outAttrs.imeOptions or EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING
            }
        }

    // A quick action can move focus to a chat field. It is never a request
    // to show the typing overlay, even when that field was previously focused.
    fun roomTouch(event: MotionEvent): Boolean {
        if (event.actionMasked == MotionEvent.ACTION_DOWN) dismissKeys()
        return super.onTouchEvent(event)
    }

    // WebView handles taps and accessibility clicks in super.onTouchEvent.
    // Calling performClick here as well would turn scroll gestures into clicks.
    @android.annotation.SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (sharing || systemDefault) return super.onTouchEvent(event)
        if (event.actionMasked == MotionEvent.ACTION_DOWN) dismissKeys()
        val result = super.onTouchEvent(event)
        if (event.actionMasked == MotionEvent.ACTION_UP) {
            val ticket = generation
            val page = url
            val x = event.x / width.coerceAtLeast(1)
            val y = event.y / height.coerceAtLeast(1)
            val query = if (!RoomControls.allowed(page)) "window.WutEditor?.kind()" else """
                (() => {
                  const editor = window.WutEditor, field = editor?.current()
                  if (!field) return ''
                  const r = field.getBoundingClientRect()
                  const x = $x * innerWidth, y = $y * innerHeight
                  // Ignore autofocus after joining a room. Keep canvas text
                  // inputs with a hidden backing field usable via their textbox.
                  const hit = document.elementFromPoint(x, y)
                  return (x >= r.left && x < r.right && y >= r.top && y < r.bottom) ||
                    hit?.closest('[role="textbox"]') ? editor.kind() : ''
                })()
            """.trimIndent()
            postDelayed({
                if (ticket == generation && isAttachedToWindow && hasWindowFocus() && url == page) {
                    evaluateJavascript(query) { value ->
                        if (generation == ticket && url == page) {
                            kind = value.trim('"').takeIf { it in setOf("text", "number", "pin", "password") }.orEmpty()
                            refreshPreview(ticket)
                        }
                    }
                }
            }, 60)
        }
        return result
    }

    fun dismissKeys() {
        generation++
        kind = ""
        preview = null
        if (manual && !retired) systemKeyboard(false)
    }

    private fun refreshPreview(ticket: Int) {
        if (ticket != generation || manual || kind.isEmpty() || !isShown || !hasWindowFocus()) return
        val request = ++previewRequest
        if (kind == "password" || kind == "pin") {
            preview = InputPreview.Masked
            return
        }
        evaluateJavascript("window.WutEditor?.preview()") { value ->
            if (ticket != generation || request != previewRequest || manual || !isShown || !hasWindowFocus()) return@evaluateJavascript
            preview = runCatching {
                val data = JSONObject(value)
                if (data.optBoolean("masked")) {
                    kind = "password"
                    InputPreview.Masked
                } else {
                    val text = data.getString("value")
                    val start = data.getInt("start")
                    val end = data.getInt("end")
                    require(text.length <= 513 && start in 0..end && end in 0..text.length)
                    InputPreview(text, start, end)
                }
            }.getOrNull()
        }
    }

    fun systemKeyboard(enabled: Boolean) {
        manual = enabled
        if (!enabled) ime.hideSoftInputFromWindow(windowToken, 0)
        val ticket = generation
        evaluateJavascript("window.WutEditor?.system($enabled)") {
            if (isAttachedToWindow && ticket == generation) {
                ime.restartInput(this)
                if (manual && hasWindowFocus()) ime.showSoftInput(this, 0)
                else refreshPreview(ticket)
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
        if (copy && protectedInput(kind, preview)) return
        val action = when {
            copy -> "copy"
            op == "extend" -> "key"
            else -> op
        }
        val cmd = JSONObject().put("op", action).put(if (action == "key") "key" else "text", arg)
            .put("shift", op == "extend")
        evaluateJavascript("window.WutEditor?.edit($cmd)") { value ->
            refreshPreview(ticket)
            if (op == "key" && arg == "Enter") postDelayed({ refreshPreview(ticket) }, 200)
            if (copy && generation == ticket && !manual && !protectedInput(kind, preview) &&
                hasWindowFocus() && isAttachedToWindow) {
                val text = runCatching { JSONTokener(value).nextValue() as? String }.getOrNull()
                if (!text.isNullOrEmpty() && runCatching {
                        clipboard.setPrimaryClip(ClipData.newPlainText("Wut", text))
                    }.isSuccess && op == "cutSelection") edit("cut", text)
            }
        }
    }
}

internal data class InputPreview(val value: String, val start: Int, val end: Int) {
    override fun toString() = "InputPreview(redacted)"
    companion object { val Masked = InputPreview("••••••", 6, 6) }
}

@Composable
private fun PreviewBar(preview: InputPreview?, th: Boolean, colors: KeyColors) {
    val scroll = rememberScrollState()
    val content = buildAnnotatedString {
        if (preview == null) append(if (th) "ไม่สามารถอ่านตัวอย่างข้อความได้" else "Input preview unavailable")
        else {
            val text = preview.value.replace('\r', '↵').replace('\n', '↵')
            append(text.substring(0, preview.start))
            withStyle(SpanStyle(background = colors.accent, color = Color.White)) {
                append(text.substring(preview.start, preview.end))
            }
            withStyle(SpanStyle(color = colors.ink)) { append('│') }
            append(text.substring(preview.end))
        }
    }
    val scope = rememberCoroutineScope()
    Surface(Modifier.fillMaxWidth(), shape = KeyShape, color = colors.key, contentColor = colors.ink) {
        Text(content, maxLines = 1, softWrap = false, fontSize = 16.sp,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp).horizontalScroll(scroll),
            onTextLayout = { result ->
                val caret = preview?.end ?: 0
                val x = result.getCursorRect(caret).right.toInt()
                scope.launch {
                    val width = scroll.viewportSize
                    if (x !in scroll.value..(scroll.value + width - 10)) scroll.scrollTo((x - width * 3 / 4).coerceAtLeast(0))
                }
            })
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun WebsiteKeyboard(view: WebsiteView?, th: Boolean, modifier: Modifier) {
    if (view == null) return
    val system = preferSystemKeyboard()
    DisposableEffect(view, system, view.sharing) {
        view.useSystemDefault(system)
        onDispose {
            view.dismissKeys()
            view.useSystemDefault(false)
        }
    }
    if (system || view.kind.isEmpty()) return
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
    WutKeyboardLayout(view, view.kind, th, modifier, view::edit, { view.systemKeyboard(true) }, view::dismissKeys, view.preview)
}

internal fun protectedInput(kind: String, preview: InputPreview?) =
    kind == "password" || kind == "pin" || preview === InputPreview.Masked

// 0 = normal, 1 = next character, 2 = locked. Numeric symbols use their own page.
internal fun nextShift(state: Int, elapsedMs: Long) = when {
    state == 0 -> 1
    state == 1 && elapsedMs >= 0 && elapsedMs < KeyboardStandard.SHIFT_MS -> 2
    else -> 0
}

internal fun keyboardRows(thai: Boolean, digits: Boolean, symbols: Boolean, shift: Int): Array<String> = when {
    digits -> if (symbols) KeyboardStandard.SYM else KeyboardStandard.NUM
    thai -> if (shift == 0) KeyboardStandard.TH else KeyboardStandard.UPPER
    shift == 0 -> KeyboardStandard.EN
    else -> KeyboardStandard.EN.map { it.uppercase() }.toTypedArray()
}

// Combining marks need a visible base on the keycap only.
internal fun keyCaption(c: Char) = when (c.category) {
    CharCategory.NON_SPACING_MARK, CharCategory.COMBINING_SPACING_MARK, CharCategory.ENCLOSING_MARK -> "◌$c"
    else -> c.toString()
}

// A held arrow keeps the original selection intent after one-shot Shift is consumed.
internal fun repeatOperation(key: String, shift: Int) =
    if (key != "Backspace" && shift != 0) "extend" else "key"

private val KeyShape = RoundedCornerShape(8.dp)
private data class KeyColors(val deck: Color, val key: Color, val ink: Color, val tool: Color, val accent: Color)
private val LightKeys = KeyColors(Color(0xFFE6E8F1), Color.White, Color(0xFF1E2031), Color(0xFFD3D7EB), Color(0xFF5944BF))
private val DarkKeys = KeyColors(Color(0xFF171929), Color(0xFF32364D), Color(0xFFF4F3FF), Color(0xFF272A40), Color(0xFF6C57D5))
private val BlackKeys = DarkKeys.copy(deck = Color.Black, key = DarkKeys.deck, tool = Color(0xFF10121E))

/** Pointer jobs belong to one key and are cancelled on release, disposal or editor change. */
@Composable
private fun RowScope.pressKey(
    owner: Any, kind: String, glyph: String, colors: KeyColors, fontSize: Float,
    moreLabel: String, onMore: (String) -> Unit, onTap: () -> Unit,
) {
    val more = remember(glyph) { KeyboardStandard.alternatives(glyph) }
    val tap by rememberUpdatedState(onTap)
    val choose by rememberUpdatedState(onMore)
    var pressed by remember(owner, kind, glyph) { mutableStateOf(false) }
    val input = Modifier.weight(1f).fillMaxHeight().padding(1.dp)
        .semantics(mergeDescendants = true) {
            role = Role.Button
            onClick { tap(); true }
            if (more.isNotEmpty()) onLongClick(moreLabel) { choose(more); true }
        }
        .pointerInput(owner, kind, glyph) {
            detectTapGestures(onPress = {
                coroutineScope {
                    pressed = true
                    var held = false
                    val timer = if (more.isNotEmpty()) launch {
                        delay(KeyboardStandard.HOLD_MS.toLong())
                        held = true
                        choose(more)
                    } else null
                    try {
                        if (tryAwaitRelease() && !held) tap()
                    } finally {
                        timer?.cancel()
                        pressed = false
                    }
                }
            })
        }
    Surface(input, shape = KeyShape, color = if (pressed) colors.accent else colors.key,
        contentColor = if (pressed) Color.White else colors.ink) {
        Box(contentAlignment = Alignment.Center) {
            Text(keyCaption(glyph.single()), fontSize = fontSize.sp, maxLines = 1)
        }
    }
}

@Composable
internal fun WutKeyboardLayout(
    owner: Any, kind: String, th: Boolean, modifier: Modifier,
    onEdit: (String, String) -> Unit, system: () -> Unit, hide: () -> Unit,
    preview: InputPreview?,
) {
    val currentEdit by rememberUpdatedState(onEdit)
    val host = LocalView.current
    val prefs = keyboardStore()
    var theme by remember { mutableIntStateOf(prefs.getInt("theme", 0)) }
    var size by remember { mutableIntStateOf(prefs.getInt("size", 1)) }
    var sound by remember { mutableStateOf(prefs.getBoolean("sound", false)) }
    var haptics by remember { mutableStateOf(prefs.getBoolean("haptics", false)) }
    var settings by remember(owner, kind) { mutableStateOf(false) }
    var alternatives by remember(owner, kind) { mutableStateOf("") }
    val thai = keyboardThai(th)
    var compact by remember(owner, kind) { mutableStateOf(false) }
    var digits by remember(owner, kind) { mutableStateOf(kind == "number" || kind == "pin") }
    var symbols by remember(owner, kind) { mutableStateOf(false) }
    var shift by remember(owner, kind) { mutableIntStateOf(0) }
    var lastShift by remember(owner, kind) { mutableLongStateOf(0L) }
    val isProtected = protectedInput(kind, preview)
    val colors = when (theme) {
        1 -> LightKeys
        2 -> DarkKeys
        3 -> BlackKeys
        else -> if (isSystemInDarkTheme()) DarkKeys else LightKeys
    }
    val rows = remember(thai, digits, symbols, shift) { keyboardRows(thai, digits, symbols, shift) }
    val height = with(LocalDensity.current) { LocalWindowInfo.current.containerSize.height.toDp() }
    val scale = when (size) { 0 -> .85f; 2 -> 1.15f; else -> 1f }
    val keyHeight = ((height / 12f).coerceIn(28.dp, 52.dp) * scale)
        .coerceAtMost(((height - 42.dp) / (rows.size + 2).toFloat()).coerceAtLeast(22.dp))
    val barHeight = keyHeight.coerceAtMost(44.dp)
    val fontSize = (keyHeight.value * .67f / LocalDensity.current.fontScale).coerceIn(11f, 17f)
    val moreLabel = if (th) "ตัวอักษรเพิ่มเติม" else "More characters"

    fun feedback() {
        if (sound) host.playSoundEffect(SoundEffectConstants.CLICK)
        if (haptics) host.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
    }
    fun insert(value: String) {
        alternatives = ""
        currentEdit("insert", value)
        if (shift == 1) shift = 0
    }
    fun toggleLayout(numbers: Boolean) {
        digits = numbers
        symbols = false
        shift = 0
    }
    BackHandler(settings || alternatives.isNotEmpty()) {
        settings = false
        alternatives = ""
    }

    @Composable fun RowScope.control(
        icon: ImageVector, name: String, enabled: Boolean = true, active: Boolean = false,
        tool: Boolean = false, action: () -> Unit,
    ) {
        val color = if (active) colors.accent else if (tool) colors.tool else Color.Transparent
        Surface(onClick = { feedback(); alternatives = ""; action() }, enabled = enabled,
            modifier = Modifier.weight(1f).fillMaxHeight().padding(1.dp),
            shape = KeyShape, color = color, contentColor = when {
                !enabled -> colors.ink.copy(alpha = .38f)
                active -> Color.White
                else -> colors.ink
            }) {
            Box(contentAlignment = Alignment.Center) { Icon(icon, name, Modifier.size(21.dp)) }
        }
    }

    @Composable fun RowScope.held(icon: ImageVector, name: String, key: String, weight: Float = 1f) {
        var pressed by remember(owner, kind, key) { mutableStateOf(false) }
        fun press(): String {
            val operation = repeatOperation(key, shift)
            if (operation == "extend" && shift == 1) shift = 0
            alternatives = ""
            feedback()
            currentEdit(operation, key)
            return operation
        }
        val input = Modifier.weight(weight).fillMaxHeight().padding(1.dp)
            .semantics(mergeDescendants = true) {
                role = Role.Button
                onClick { press(); true }
            }
            .pointerInput(owner, kind, key) {
                detectTapGestures(onPress = {
                    coroutineScope {
                        pressed = true
                        val operation = press()
                        val repeat = launch {
                            delay(KeyboardStandard.REPEAT_DELAY_MS.toLong())
                            while (true) {
                                currentEdit(operation, key)
                                delay(KeyboardStandard.REPEAT_MS.toLong())
                            }
                        }
                        try { tryAwaitRelease() } finally {
                            repeat.cancel()
                            pressed = false
                        }
                    }
                })
            }
        val resting = if (key == "Backspace") colors.tool else Color.Transparent
        Surface(input, shape = KeyShape, color = if (pressed) colors.accent else resting,
            contentColor = if (pressed) Color.White else colors.ink) {
            Box(contentAlignment = Alignment.Center) { Icon(icon, name, Modifier.size(21.dp)) }
        }
    }

    @Composable fun RowScope.option(
        label: String, active: Boolean = false, weight: Float = 1f, action: () -> Unit,
    ) {
        Surface(onClick = { feedback(); alternatives = ""; action() },
            modifier = Modifier.weight(weight).fillMaxHeight().padding(1.dp).semantics { selected = active },
            shape = KeyShape, color = if (active) colors.accent else colors.key,
            contentColor = if (active) Color.White else colors.ink) {
            Box(contentAlignment = Alignment.Center) {
                Text(label, fontSize = if (label.length == 1) fontSize.sp else 13.sp, maxLines = 1)
            }
        }
    }

    @Composable fun RowScope.character(c: Char) {
        pressKey(owner, kind, c.toString(), colors, fontSize, moreLabel,
            onMore = { feedback(); alternatives = it },
            onTap = { feedback(); insert(c.toString()) })
    }

    CompositionLocalProvider(LocalMinimumInteractiveComponentSize provides 0.dp) {
        Surface(modifier, color = colors.deck, shadowElevation = 6.dp) {
            Box(contentAlignment = Alignment.Center) {
                Column(Modifier.widthIn(max = 800.dp).fillMaxWidth().padding(3.dp)) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.weight(1f)) {
                            PreviewBar(if (isProtected) InputPreview.Masked else preview, th, colors)
                        }
                        IconButton(onClick = {
                            feedback()
                            alternatives = ""
                            settings = false
                            compact = !compact
                        }, modifier = Modifier.size(width = 44.dp, height = 36.dp)) {
                            Icon(if (compact) Icons.Default.ExpandLess else Icons.Default.ExpandMore,
                                if (compact) { if (th) "ขยายแป้นพิมพ์" else "Expand keyboard" }
                                else { if (th) "ย่อแป้นพิมพ์" else "Collapse keyboard" },
                                tint = colors.ink)
                        }
                    }
                    Row(Modifier.fillMaxWidth().height(barHeight)) {
                        if (alternatives.isNotEmpty()) {
                            alternatives.forEach { c -> option(keyCaption(c)) { insert(c.toString()) } }
                            control(Icons.Default.Close, if (th) "ปิดตัวเลือก" else "Close alternatives") {}
                        } else {
                            control(Icons.Default.ContentCopy, "Copy", enabled = !isProtected) { currentEdit("copy", "") }
                            control(Icons.Default.ContentCut, "Cut", enabled = !isProtected) { currentEdit("cutSelection", "") }
                            control(Icons.Default.ContentPaste, "Paste") { currentEdit("paste", "") }
                            control(Icons.Default.SelectAll, "Select all") { currentEdit("all", "") }
                            held(Icons.AutoMirrored.Filled.KeyboardArrowLeft, "Left", "ArrowLeft")
                            held(Icons.AutoMirrored.Filled.KeyboardArrowRight, "Right", "ArrowRight")
                            control(Icons.Default.Keyboard, "System keyboard") { system() }
                            control(Icons.Default.Tune, if (th) "ตั้งค่าแป้นพิมพ์" else "Keyboard settings",
                                active = settings) { compact = false; settings = !settings }
                            control(Icons.Default.KeyboardHide, "Hide") { hide() }
                        }
                    }
                    if (compact) return@Column
                    if (settings) {
                        val themes = if (th) listOf("ระบบ", "สว่าง", "มืด", "AMOLED")
                            else listOf("System", "Light", "Dark", "AMOLED")
                        val sizes = if (th) listOf("กะทัดรัด", "มาตรฐาน", "สูง") else listOf("Compact", "Standard", "Tall")
                        val row = Modifier.fillMaxWidth().height(keyHeight.coerceAtLeast(32.dp))
                        Column(Modifier.height(keyHeight * (rows.size + 1).toFloat()).verticalScroll(rememberScrollState())) {
                            Row(row) {
                                themes.forEachIndexed { i, label -> option(label, theme == i) {
                                    theme = i
                                    prefs.edit().putInt("theme", i).apply()
                                } }
                            }
                            Row(row) {
                                sizes.forEachIndexed { i, label -> option(label, size == i) {
                                    size = i
                                    prefs.edit().putInt("size", i).apply()
                                } }
                            }
                            Row(row) {
                                option(if (th) "เสียง" else "Sound", sound) {
                                    sound = !sound
                                    prefs.edit().putBoolean("sound", sound).apply()
                                }
                                option(if (th) "การสั่น" else "Haptics", haptics) {
                                    haptics = !haptics
                                    prefs.edit().putBoolean("haptics", haptics).apply()
                                }
                                option(if (th) "เสร็จสิ้น" else "Done") { settings = false }
                            }
                            Text("Wut Keyboard  ·  ${KeyboardStandard.VERSION}", fontSize = 12.sp, color = colors.ink,
                                modifier = Modifier.align(Alignment.CenterHorizontally).padding(4.dp))
                        }
                    } else {
                        rows.forEachIndexed { i, row ->
                            Row(Modifier.fillMaxWidth().height(keyHeight)) {
                                if (i == rows.lastIndex) {
                                    if (digits) option(if (symbols) "123" else "=\\<") { symbols = !symbols }
                                    else control(when (shift) {
                                        2 -> Icons.Default.KeyboardCapslock
                                        1 -> Icons.Default.ArrowUpward
                                        else -> Icons.Default.KeyboardArrowUp
                                    }, "Shift", tool = true, active = shift > 0) {
                                        val now = SystemClock.uptimeMillis()
                                        shift = nextShift(shift, now - lastShift)
                                        lastShift = now
                                    }
                                }
                                row.forEach { c -> character(c) }
                                if (i == rows.lastIndex) held(Icons.AutoMirrored.Filled.Backspace,
                                    "Backspace", "Backspace", 1.35f)
                            }
                        }
                        Row(Modifier.fillMaxWidth().height(keyHeight)) {
                            option(if (!digits) "?123" else if (thai) "กขค" else "ABC", weight = 1.4f) {
                                toggleLayout(!digits)
                            }
                            control(Icons.Default.Language, "Language", tool = true) {
                                KeyboardPrefs.choose(prefs, if (thai) "en" else "th")
                                toggleLayout(false)
                            }
                            character(',')
                            option(if (thai) "ไทย" else "English", weight = 4f) { insert(" ") }
                            character('.')
                            control(Icons.AutoMirrored.Filled.KeyboardReturn, "Enter", active = true) {
                                currentEdit("key", "Enter")
                            }
                        }
                    }
                }
            }
        }
    }
}
