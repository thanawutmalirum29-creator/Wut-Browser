package dev.wut.browser.ui

import android.content.ClipData
import android.content.ClipboardManager
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.*
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.*
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupPositionProvider
import androidx.compose.ui.window.PopupProperties
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.delay

private object KeyboardPosition : PopupPositionProvider {
    override fun calculatePosition(anchorBounds: IntRect, windowSize: IntSize, layoutDirection: LayoutDirection,
                                   popupContentSize: IntSize): IntOffset {
        return IntOffset((windowSize.width - popupContentSize.width) / 2,
            (windowSize.height - popupContentSize.height).coerceAtLeast(0))
    }
}

/** Reuse the website keyboard for browser chrome. Keep native selection and physical typing. */
@OptIn(ExperimentalComposeUiApi::class, ExperimentalLayoutApi::class)
@Composable
internal fun WutTextField(
    th: Boolean, value: String, onValueChange: (String) -> Unit, modifier: Modifier = Modifier,
    enabled: Boolean = true, singleLine: Boolean = true, label: (@Composable () -> Unit)? = null,
    isError: Boolean = false, keyboardOptions: KeyboardOptions = KeyboardOptions.Default, onGo: (() -> Unit)? = null,
) {
    val focus = LocalFocusManager.current
    val ime = LocalSoftwareKeyboardController.current
    val clipboard = LocalContext.current.getSystemService(ClipboardManager::class.java)
    val owner = remember { Any() }
    var focused by remember { mutableStateOf(false) }
    val system = preferSystemKeyboard()
    var manual by remember(system) { mutableStateOf(false) }
    val useIme = system || manual
    var editor by remember { mutableStateOf(TextFieldValue(value, TextRange(value.length))) }
    val field = editor.copy(text = value)
    // Parent fields may sanitize e.g. a port number or cap a URL. Reconcile
    // after composition, without discarding taps between two rendered frames.
    SideEffect { if (editor.text != value) editor = field }
    val secret = keyboardOptions.keyboardType in setOf(KeyboardType.Password, KeyboardType.NumberPassword)
    val transformation = if (secret) PasswordVisualTransformation() else VisualTransformation.None
    val shown = WindowInsets.isImeVisible
    val interceptor = remember(useIme) {
        PlatformTextInputInterceptor { request, next ->
            if (useIme) next.startInputMethod(request) else awaitCancellation()
        }
    }
    fun change(next: TextFieldValue) {
        val changed = next.text != editor.text
        editor = next
        if (changed) onValueChange(next.text)
    }
    fun dismiss() {
        if (useIme) ime?.hide()
        manual = false
        focus.clearFocus()
    }
    fun enter() {
        onGo?.invoke()
        dismiss()
    }
    fun edit(op: String, arg: String) {
        val field = editor
        val value = field.text
        val start = field.selection.min
        val end = field.selection.max
        fun move(index: Int) = change(field.copy(selection = TextRange(index)))
        fun replace(text: String, from: Int = start) {
            val plain = text.replace("\n", "").replace("\r", "")
            change(TextFieldValue(value.replaceRange(from, end, plain), TextRange(from + plain.length)))
        }
        when (op) {
            "insert" -> replace(arg)
            "all" -> change(field.copy(selection = TextRange(0, value.length)))
            "extend" -> {
                val caret = field.selection.end
                val step = if (arg == "ArrowLeft") -1 else 1
                if (caret + step in 0..value.length) {
                    change(field.copy(selection = TextRange(field.selection.start, value.offsetByCodePoints(caret, step))))
                }
            }
            "paste" -> runCatching { clipboard.primaryClip?.getItemAt(0)?.text?.toString() }
                .getOrNull()?.let { replace(it) }
            "copy", "cutSelection" -> if (!secret && end > start && runCatching {
                    clipboard.setPrimaryClip(ClipData.newPlainText("Wut", value.substring(start, end)))
                }.isSuccess && op == "cutSelection") replace("")
            "key" -> when (arg) {
                "Backspace" -> if (start != end) replace("") else if (start > 0) replace("", value.offsetByCodePoints(start, -1))
                "ArrowLeft" -> move(if (start != end || start == 0) start else value.offsetByCodePoints(start, -1))
                "ArrowRight" -> move(if (start != end || end == value.length) end else value.offsetByCodePoints(end, 1))
                "Enter" -> enter()
            }
        }
    }
    Box(modifier) {
        InterceptPlatformTextInput(interceptor) {
            val input = Modifier.fillMaxWidth().onFocusChanged {
                focused = it.isFocused
                if (!focused) manual = false
            }
            val actions = KeyboardActions(onGo = { enter() }, onDone = { enter() })
            if (onGo != null) {
                TextField(field, ::change, modifier = input, singleLine = true,
                    textStyle = LocalTextStyle.current.copy(fontSize = 12.sp), keyboardOptions = keyboardOptions,
                    keyboardActions = actions, visualTransformation = transformation, colors = TextFieldDefaults.colors(
                        focusedContainerColor = Color.Transparent, unfocusedContainerColor = Color.Transparent,
                        focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent))
            } else {
                OutlinedTextField(field, ::change, modifier = input, enabled = enabled, label = label, isError = isError,
                    singleLine = singleLine, keyboardOptions = keyboardOptions, keyboardActions = actions,
                    visualTransformation = transformation)
            }
        }
        if (focused && enabled && !useIme) {
            BackHandler { dismiss() }
            Popup(popupPositionProvider = KeyboardPosition, properties = PopupProperties(focusable = false,
                dismissOnClickOutside = false)) {
                val kind = when (keyboardOptions.keyboardType) {
                    KeyboardType.Number -> "number"
                    KeyboardType.Password -> "password"
                    KeyboardType.NumberPassword -> "pin"
                    else -> "text"
                }
                val end = field.selection.max.coerceIn(0, value.length)
                val offset = (end - 384).coerceAtLeast(0)
                val preview = if (secret) InputPreview.Masked else InputPreview(
                    value.substring(offset, (end + 128).coerceAtMost(value.length)),
                    (field.selection.min - offset).coerceIn(0, end - offset), end - offset)
                WutKeyboardLayout(owner, kind, th, Modifier.fillMaxWidth().safeDrawingPadding(),
                    ::edit, { manual = true }, ::dismiss, preview)
            }
        }
        if (focused && manual) {
            var observed by remember { mutableStateOf(false) }
            LaunchedEffect(Unit) { ime?.show() }
            LaunchedEffect(shown) {
                if (shown) observed = true
                else {
                    if (!observed) delay(1500)
                    manual = false
                }
            }
        }
    }
}
