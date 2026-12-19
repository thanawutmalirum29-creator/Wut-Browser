package dev.wut.browser.runtime

import android.content.Context
import android.content.ComponentCallbacks2
import androidx.compose.runtime.*
import dev.wut.browser.core.EngineResourceManager
import dev.wut.browser.core.SessionNumbers
import dev.wut.browser.core.UrlPolicy
import dev.wut.browser.core.isKnownGameUrl
import dev.wut.browser.data.SessionStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import org.mozilla.geckoview.*
import java.util.UUID

internal data class GeckoTab(val id: String, val profile: String, val url: String,
                             val title: String = "", val muted: Boolean = true, val number: Int = 0)

internal object ProfileManager {
    fun newId() = UUID.randomUUID().toString()

    fun session(profile: String, protection: Boolean): GeckoSession {
        val expected = container(profile)
        val settings = GeckoSessionSettings.Builder().contextId(expected)
            .useTrackingProtection(protection).allowJavascript(true).suspendMediaWhenInactive(true).build()
        return GeckoSession(settings).also { check(it.settings.contextId == expected) }
    }

    fun container(profile: String): String {
        require(UUID.fromString(profile).toString() == profile)
        return "wut-" + profile
    }
}

/** Write a single authenticated snapshot of metadata and bounded history, never WebView data. */
internal class GeckoSessionManager(
    private val read: () -> String?,
    private val write: (String) -> Unit,
) {
    constructor(store: SessionStore) : this(store::loadGecko, store::saveGecko)

    val states = mutableMapOf<String, String>()
    private var readable = false
    private var owners = emptyMap<String, String>()

    suspend fun restore(): List<GeckoTab> = withContext(Dispatchers.IO) {
        readable = false
        val histories = mutableMapOf<String, String>()
        val rows = read()?.let { JSONArray(it) } ?: JSONArray()
        val used = mutableSetOf<Int>()
        val result = List(rows.length()) { i ->
            val row = rows.getJSONObject(i)
            val id = row.getString("id")
            val profile = row.getString("profile")
            require(UUID.fromString(id).toString() == id)
            ProfileManager.container(profile)
            val url = row.getString("url")
            require(UrlPolicy.isAllowedNavigation(url) && UrlPolicy.externalLink(url) != null)
            if (row.has("historyProfile")) require(row.getString("historyProfile") == profile)
            if (!row.isNull("history")) histories[id] = row.getString("history")
            val number = row.optInt("number", i + 1).takeIf { it > 0 && it !in used } ?: SessionNumbers.firstFree(used)
            used.add(number)
            GeckoTab(id, profile, url, row.optString("title").take(160), muted = true, number = number)
        }
        require(result.distinctBy { it.id }.size == result.size)
        states.clear()
        states.putAll(histories)
        owners = result.associate { it.id to it.profile }
        readable = true
        result
    }

    fun save(tabs: List<GeckoTab>) {
        if (!readable) return
        require(tabs.distinctBy { it.id }.size == tabs.size)
        tabs.forEach {
            ProfileManager.container(it.profile)
            require(owners[it.id]?.let { owner -> owner == it.profile } != false)
        }
        owners = tabs.associate { it.id to it.profile }
        states.keys.retainAll(owners.keys)
        var remaining = 2_000_000
        val rows = JSONArray()
        for (tab in tabs) {
            val row = JSONObject().put("id", tab.id).put("profile", tab.profile)
                .put("url", tab.url).put("title", tab.title).put("number", tab.number)
            states[tab.id]?.takeIf { it.length <= remaining }?.let {
                row.put("history", it).put("historyProfile", tab.profile)
                remaining -= it.length
            }
            rows.put(row)
        }
        write(rows.toString())
    }
}

/** Only user navigation starts the process-wide runtime. Sessions and views are per tab. */
internal class GeckoViewEngine(context: Context) {
    private val app = context.applicationContext
    private val store = SessionStore(app)
    private val saved = GeckoSessionManager(store)
    val tabs = mutableStateListOf<GeckoTab>()
    private val live = mutableStateMapOf<String, GeckoSession>()
    private val media = mutableMapOf<String, MediaSession>()
    private val history = mutableStateMapOf<String,Pair<Boolean,Boolean>>()
    private val recency = linkedSetOf<String>()
    var visible by mutableStateOf(listOf<String>()); private set
    var selected by mutableStateOf<String?>(null); private set
    var full by mutableStateOf<String?>(null); private set
    var error by mutableStateOf<String?>(null); private set
    var ready by mutableStateOf(false); private set
    private var foreground = true
    private var closed = false
    private var switching = false

    init { store.onStorageError = { if (!closed) error = it } }

    suspend fun restore() {
        if (ready || closed) return
        try {
            val restored = saved.restore()
            if (!closed) { tabs.addAll(restored); ready = true }
        } catch (_: Exception) {
            error = "Cannot restore Gecko tabs · เก็บข้อมูลเดิมไว้แล้ว"
        }
    }

    fun tab(id: String?) = tabs.find { it.id == id }
    fun session(id: String?) = id?.let(live::get)
    private fun edit(id: String, change: (GeckoTab) -> GeckoTab) {
        val i = tabs.indexOfFirst { it.id == id }
        if (i >= 0) tabs[i] = change(tabs[i])
    }
    fun blockAds(enabled: Boolean) {
        live.values.forEach { it.settings.setUseTrackingProtection(enabled) }
    }

    private fun runtime(): GeckoRuntime = runtime ?: GeckoRuntime.create(app, GeckoRuntimeSettings.Builder()
        .javaScriptEnabled(true).lowMemoryDetection(true).remoteDebuggingEnabled(false).consoleOutput(false)
        .inputAutoZoomEnabled(false).doubleTapZoomingEnabled(false)
        .aboutConfigEnabled(false).debugLogging(false).build()).also { runtime = it }

    fun navigate(value: String, new: Boolean = false) {
        val url = UrlPolicy.normalize(value)?.let(UrlPolicy::externalLink)
        if (url == null) { error = "HTTPS only · กรุณาใช้ลิงก์ HTTPS"; return }
        if (!ready || closed) return
        val current = tab(selected)
        if (new || current == null) {
            val tab = GeckoTab(ProfileManager.newId(), ProfileManager.newId(), url,
                number = SessionNumbers.firstFree(tabs.map { it.number }))
            tabs.add(tab)
            checkpoint()
            show(tab.id)
        } else {
            val session = session(current.id)
            if (session != null) session.loadUri(url) else {
                saved.states.remove(current.id)
                edit(current.id) { it.copy(url = url) }
                show(current.id)
            }
        }
    }

    fun show(id: String, split: Boolean = false) {
        val tab = tab(id) ?: return
        if (closed || !ready) return
        error = null
        visible = if (split) (visible + id).distinct() else listOf(id)
        focus(id)
        if (live[id] == null) {
            try {
                val session = ProfileManager.session(tab.profile, dev.wut.browser.engine.AdFilter.enabled(app))
                live[id] = session
                delegates(id, session)
                session.open(runtime())
                val state = saved.states[id]?.let { runCatching { GeckoSession.SessionState.fromString(it) }.getOrNull() }
                if (state != null) session.restoreState(state) else session.loadUri(tab.url)
            } catch (_: Exception) { failed(id) }
              catch (_: LinkageError) { failed(id) }
        }
        sync()
    }

    fun focus(id: String) {
        if (id !in visible) return
        if (full != null && full != id) fullscreen(false)
        selected = id
        recency.remove(id)
        recency.add(id)
        sync()
    }

    private fun delegates(id: String, owner: GeckoSession) {
        fun current() = !closed && live[id] === owner
        owner.navigationDelegate = object : GeckoSession.NavigationDelegate {
            override fun onLoadRequest(session: GeckoSession, request: GeckoSession.NavigationDelegate.LoadRequest): GeckoResult<AllowOrDeny> =
                GeckoResult.fromValue(if (current() && UrlPolicy.isAllowedNavigation(request.uri) &&
                    UrlPolicy.externalLink(request.uri) != null) AllowOrDeny.ALLOW else AllowOrDeny.DENY)
            override fun onLocationChange(session: GeckoSession, url: String?,
                perms: MutableList<GeckoSession.PermissionDelegate.ContentPermission>, hasUserGesture: Boolean) {
                if (!current() || url == null || !UrlPolicy.isAllowedNavigation(url) || UrlPolicy.externalLink(url) == null) return
                edit(id) { it.copy(url = url) }
                saved.states.remove(id)
                checkpoint()
            }
            override fun onCanGoBack(session: GeckoSession, value: Boolean) {
                if (current()) history[id] = value to (history[id]?.second == true)
            }
            override fun onCanGoForward(session: GeckoSession, value: Boolean) {
                if (current()) history[id] = (history[id]?.first == true) to value
            }
        }
        owner.contentDelegate = object : GeckoSession.ContentDelegate {
            override fun onTitleChange(session: GeckoSession, title: String?) {
                if (current()) edit(id) { it.copy(title = title.orEmpty().take(160)) }
            }
            override fun onFullScreen(session: GeckoSession, enabled: Boolean) {
                if (current() && id == selected) { full = if (enabled) id else null; sync() }
            }
            override fun onCrash(session: GeckoSession) { if (current()) failed(id) }
            override fun onKill(session: GeckoSession) { if (current()) failed(id) }
        }
        owner.progressDelegate = object : GeckoSession.ProgressDelegate {
            override fun onSessionStateChange(session: GeckoSession, state: GeckoSession.SessionState) {
                if (!current()) return
                val serialized = state.toString()
                if (serialized.length <= 512_000) saved.states[id] = serialized else saved.states.remove(id)
                checkpoint()
            }
        }
        owner.mediaSessionDelegate = object : MediaSession.Delegate {
            override fun onActivated(session: GeckoSession, value: MediaSession) {
                if (current()) { media[id] = value; value.muteAudio(tab(id)?.muted != false) }
            }
            override fun onDeactivated(session: GeckoSession, value: MediaSession) { media.remove(id, value) }
        }
    }

    private fun failed(id: String) {
        release(id)
        if (full == id) { full = null; sync() }
        error = "Gecko stopped · แตะโหลดใหม่หรือเลือกเอนจินในการตั้งค่า"
    }

    fun mute() {
        val id = selected ?: return
        edit(id) { it.copy(muted = !it.muted) }
        media[id]?.muteAudio(tab(id)?.muted != false)
    }
    fun fullscreen(enable: Boolean) {
        full = if (enable) selected else null
        if (!enable) session(selected)?.exitFullScreen()
        sync()
    }
    fun back(): Boolean {
        if (full != null) { fullscreen(false); return true }
        if (history[selected]?.first != true) return false
        session(selected)?.goBack()
        return true
    }
    fun forward() { if (history[selected]?.second == true) session(selected)?.goForward() }
    fun reload() { selected?.let { session(it)?.reload() ?: show(it, true) } }
    fun park(id: String) {
        if (tab(id) == null || closed) return
        release(id)
        visible = visible - id
        if (selected == id) selected = visible.firstOrNull()
        if (full == id) full = null
        checkpoint()
        sync()
    }

    fun share(id: String) {
        val source = tab(id) ?: return
        if (!ready || closed || selected != id) return
        val child = GeckoTab(ProfileManager.newId(), source.profile, source.url,
            number = SessionNumbers.firstFree(tabs.map { it.number }))
        tabs.add(child)
        checkpoint()
        show(child.id)
    }

    fun remove(id: String) {
        val profile = tab(id)?.profile ?: return
        release(id)
        visible = visible - id
        if (selected == id) selected = visible.firstOrNull()
        if (full == id) full = null
        tabs.removeAll { it.id == id }
        saved.states.remove(id)
        checkpoint()
        if (tabs.none { it.profile == profile }) store.flushAsync { saved ->
            if (saved && tabs.none { it.profile == profile }) {
                runtime().storageController.clearDataForSessionContext(ProfileManager.container(profile))
            }
        }
        sync()
    }
    private fun release(id: String) {
        val session = live.remove(id)
        media.remove(id)
        history.remove(id)
        recency.remove(id)
        if (session != null) runCatching { if (session.isOpen) session.close() }
    }
    fun foreground(active: Boolean) {
        foreground = active
        if (!active) {
            live.values.forEach { it.flushSessionState() }
            checkpoint()
        }
        sync()
    }
    fun trim(level: Int = 0) {
        val (free, low) = CompatibilityDiagnostics.memory(app)
        val budget = EngineResourceManager.budget(free, low, CompatibilityDiagnostics.heat(app),
            level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW)
        val games = tabs.filter { isKnownGameUrl(it.url) || it.id in media }.map { it.id }.toSet()
        EngineResourceManager.reclaim(recency.toList(), visible.toSet(), games, budget).forEach(::release)
    }
    private fun sync() {
        live.forEach { (id, session) ->
            val shown = foreground && id in visible && (full == null || full == id)
            session.setActive(shown)
            session.setFocused(shown && id == selected)
        }
        trim()
    }
    fun checkpoint() = saved.save(tabs)
    fun beforeSwitch(next: () -> Unit) {
        if (closed || switching) return
        if (!ready) { next(); return }
        switching = true
        checkpoint()
        store.flushAsync { ok ->
            switching = false
            if (!closed && ok) next()
            else if (!closed) error = "Cannot save tabs · บันทึกไม่สำเร็จ ยังไม่ได้สลับเอนจิน"
        }
    }
    fun close() {
        checkpoint()
        closed = true
        live.keys.toList().forEach(::release)
        store.onStorageError = null
    }
    private companion object { var runtime: GeckoRuntime? = null }
}
