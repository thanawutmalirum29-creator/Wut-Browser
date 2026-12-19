package dev.wut.browser.ui

import android.content.Context
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import androidx.webkit.WebViewCompat
import dev.wut.browser.BuildConfig
import dev.wut.browser.core.DEFAULT_PROFILE
import dev.wut.browser.engine.BrowserEngine
import dev.wut.browser.runtime.GeckoViewEngine
import dev.wut.browser.runtime.ProfileManager
import java.text.DateFormat
import java.util.Date

private data class Boundary(val label: String, val expected: String, val tabs: List<String>, val remote: Boolean = false)

/** This checks actual live engine bindings only. It never starts a browser or touches user cookies. */
@Composable
internal fun ProfileIsolation(th: Boolean, browser: BrowserEngine? = null, gecko: GeckoViewEngine? = null) {
    fun t(en: String, thai: String) = if (th) thai else en
    val context = LocalContext.current
    val provider = remember(browser) {
        if (browser == null) "" else runCatching { WebViewCompat.getCurrentWebViewPackage(context)?.versionName }.getOrNull().orEmpty()
    }
    val supported = browser?.multiProfileSupported == true || gecko != null
    val engine = when {
        browser != null -> "Android System WebView $provider"
        gecko != null -> "GeckoView"
        else -> "Native Cloud"
    }
    val groups = if (browser != null) {
        val open = browser.tabs.groupBy { it.profileId }
        browser.profiles.filter { it.id != DEFAULT_PROFILE || open.containsKey(it.id) }.map {
            Boundary(it.name, it.id, open[it.id].orEmpty().map { tab -> tab.id }, it.cloud != null)
        } + open.filterKeys { id -> browser.profiles.none { it.id == id } }.map { (id, rows) ->
            Boundary(t("Unavailable", "ใช้ไม่ได้"), id, rows.map { it.id })
        }
    } else gecko?.tabs?.groupBy { it.profile }?.map { (profile, tabs) ->
        Boundary("#${tabs.first().number}", ProfileManager.container(profile), tabs.map { it.id })
    }.orEmpty()
    fun read(group: Boundary): String {
        if (group.remote) return "Not Verified"
        if (!supported) return "Unsupported"
        if (group.expected == DEFAULT_PROFILE) return "Shared"
        val actual = group.tabs.map { id ->
            browser?.attachedProfile(id) ?: gecko?.session(id)?.settings?.contextId
        }
        return when {
            actual.any { it != null && it != group.expected } -> "Shared"
            actual.isEmpty() || actual.any { it == null } -> "Not Verified"
            else -> "Isolated"
        }
    }
    val results = groups.map { it to read(it) }
    val verified = results.count { it.second == "Isolated" }
    val remote = browser?.tab(browser.selectedId)?.cloud != null
    val active = if (remote) t("Cloud • host not verified", "Cloud • ยังไม่ยืนยันโฮสต์") else engine
    val prefs = remember { context.getSharedPreferences("isolation-check", Context.MODE_PRIVATE) }
    val key = "${BuildConfig.VERSION_CODE}-$engine"
    var last by remember(key) { mutableStateOf(prefs.getString(key, null)) }
    SettingsGroup {
        Text(active, style = MaterialTheme.typography.titleMedium)
        Text(t("Verified local profiles", "โปรไฟล์ในเครื่องที่ยืนยันได้") + "  $verified",
            style = MaterialTheme.typography.headlineSmall, color = MaterialTheme.colorScheme.primary)
        Text(t("Live engine bindings only. Shared tabs in one profile use the same login. Sleeping tabs and remote stores remain unverified.",
            "ตรวจเฉพาะการผูกโปรไฟล์กับเอนจินที่เปิดอยู่ แท็บในโปรไฟล์เดียวกันใช้บัญชีร่วมกัน แท็บพักและข้อมูลฝั่งโฮสต์ยังไม่ยืนยัน"))
        if (!supported) Text(t("Unsupported • Independent local profiles unavailable", "Unsupported • อุปกรณ์นี้ไม่มีโปรไฟล์แยกในเครื่อง"))
        results.forEach { (group, state) ->
            Text("${group.label}  ·  ${group.tabs.size} " + t("tabs", "แท็บ") + "  ·  $state",
                color = if (state == "Isolated") MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface)
        }
    }
    SettingsGroup {
        Text(t("Scope of the check", "ขอบเขตการตรวจ"), style = MaterialTheme.typography.titleMedium)
        Text(t("Isolated • Separate engine profile IDs. Cookies and site storage depend on the engine. Each tab has its own navigation history.",
            "Isolated • เอนจินใช้รหัสโปรไฟล์แยกกัน คุกกี้และข้อมูลเว็บขึ้นกับเอนจิน แต่ละแท็บมีประวัติการนำทางของตนเอง"))
        Text(t("Shared • Network, device, app permissions and settings. Sites may link activity through IP, browser features or the same account.",
            "Shared • เครือข่าย อุปกรณ์ สิทธิ์ของแอป และการตั้งค่า เว็บอาจเชื่อมโยงจาก IP คุณสมบัติเบราว์เซอร์ หรือบัญชีเดียวกัน"))
        Text(t("Not Verified • This check does not read site data or test caches, workers, messaging, site permissions or the remote host.",
            "Not Verified • การตรวจนี้ไม่อ่านข้อมูลเว็บ ไม่ได้ทดสอบแคช เวิร์กเกอร์ การส่งข้อความ สิทธิ์เว็บไซต์ หรือโฮสต์ระยะไกล"))
        Button(enabled = supported && !remote, onClick = {
            val checks = groups.filter { !it.remote && it.tabs.isNotEmpty() && it.expected != DEFAULT_PROFILE }.map(::read)
            val state = when {
                "Shared" in checks -> "Shared"
                checks.size < 2 || checks.any { it != "Isolated" } -> "Not Verified"
                else -> "Isolated"
            }
            val result = DateFormat.getDateTimeInstance().format(Date()) + " · $state (${checks.count { it == "Isolated" }}/${checks.size})"
            last = result
            prefs.edit().putString(key, result).apply()
        }) { Text(t("Test profile bindings", "ทดสอบการแยกโปรไฟล์")) }
        Text(t("Last local check • Open two independent live profiles", "ผลล่าสุดในเครื่อง • เปิดอย่างน้อยสองโปรไฟล์อิสระที่ทำงานอยู่"))
        Text(last ?: "Not Verified")
    }
}
