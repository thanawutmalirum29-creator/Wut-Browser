package dev.wut.browser.ui

import android.content.Context
import android.content.SharedPreferences
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp

// App-wide presentation choices only. Input, selection, Shift and numeric mode belong to one editor.
internal object KeyboardPrefs {
    const val LANGUAGE = "language"
    const val SYSTEM = "systemDefault"

    fun store(context: Context) = context.getSharedPreferences("wut_keyboard", Context.MODE_PRIVATE)
    fun language(prefs: SharedPreferences) = prefs.getString(LANGUAGE, null)?.takeIf { it == "th" || it == "en" }

    fun choose(prefs: SharedPreferences, language: String) {
        if (language == "th" || language == "en") prefs.edit().putString(LANGUAGE, language).apply()
    }
}

@Composable
internal fun keyboardStore(): SharedPreferences {
    val context = LocalContext.current
    return remember(context) { KeyboardPrefs.store(context) }
}

@Composable
private fun <T> preference(key: String, read: (SharedPreferences) -> T): T {
    val prefs = keyboardStore()
    var value by remember(prefs, key) { mutableStateOf(read(prefs)) }
    DisposableEffect(prefs, key) {
        val listener = SharedPreferences.OnSharedPreferenceChangeListener { p, changed ->
            if (changed == key || changed == null) value = read(p)
        }
        prefs.registerOnSharedPreferenceChangeListener(listener)
        value = read(prefs)
        onDispose { prefs.unregisterOnSharedPreferenceChangeListener(listener) }
    }
    return value
}

@Composable
internal fun preferSystemKeyboard() = preference(KeyboardPrefs.SYSTEM) { it.getBoolean(KeyboardPrefs.SYSTEM, false) }

@Composable
internal fun keyboardThai(th: Boolean) = preference(KeyboardPrefs.LANGUAGE, KeyboardPrefs::language)
    ?.let { it == "th" } ?: th

@Composable
internal fun KeyboardSettings(th: Boolean) {
    val prefs = keyboardStore()
    val system = preferSystemKeyboard()
    val thai = keyboardThai(th)
    Text(if (th) "แป้นพิมพ์" else "Keyboard", style = MaterialTheme.typography.titleMedium)
    Column(Modifier.fillMaxWidth().selectableGroup()) {
        listOf(false, true).forEach { useSystem ->
            Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).selectable(
                selected = system == useSystem, role = Role.RadioButton,
                onClick = { prefs.edit().putBoolean(KeyboardPrefs.SYSTEM, useSystem).apply() }
            ), verticalAlignment = Alignment.CenterVertically) {
                RadioButton(selected = system == useSystem, onClick = null, modifier = Modifier.padding(horizontal = 12.dp))
                Text(if (useSystem) {
                    if (th) "แป้นพิมพ์ระบบ" else "System keyboard"
                } else if (th) "แป้นพิมพ์ Wut" else "Wut Keyboard")
            }
        }
    }
    if (system) {
        Text(if (th) "ใช้แป้นพิมพ์และภาษาที่ตั้งไว้ใน Android" else "Use the keyboard and languages selected in Android.",
            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    } else {
        Text(if (th) "ภาษาแป้น Wut" else "Wut keyboard language", style = MaterialTheme.typography.labelLarge)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(thai, { KeyboardPrefs.choose(prefs, "th") }, label = { Text("ไทย") })
            FilterChip(!thai, { KeyboardPrefs.choose(prefs, "en") }, label = { Text("English") })
        }
        Text(if (th) "จำภาษาที่เลือกจากปุ่มรูปโลก แยกจากภาษาเมนู" else "The globe key remembers your choice independently of the app language.",
            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
