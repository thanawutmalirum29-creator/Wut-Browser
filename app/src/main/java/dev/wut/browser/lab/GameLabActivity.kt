package dev.wut.browser.lab

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.media.projection.MediaProjectionConfig
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.*
import android.view.WindowManager
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.RequiresApi
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.*
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.Executors

internal data class Launcher(val label: String, val game: Boolean, val intent: Intent)
internal enum class Step { HOME, PICK, CHOOSE, CONFIRM, VERIFY, SWITCH, RUN }

class GameLabActivity : ComponentActivity() {
    internal var thai = true
    internal fun t(th: String, en: String) = if (thai) th else en
    internal var batch by mutableStateOf(Batch.A)
    internal var target by mutableIntStateOf(1)
    internal var mode by mutableStateOf(Mode.CLOCK)
    internal var step by mutableStateOf(Step.HOME)
    internal var message by mutableStateOf("")
    internal var apps by mutableStateOf<List<Launcher>?>(null)
    internal var history by mutableStateOf(listOf<HistoryEntry>())
    internal var baseline by mutableStateOf<HistoryEntry?>(null)
        private set
    internal var current by mutableStateOf<Reading?>(null)
    internal var seconds by mutableIntStateOf(0)
    internal var preview by mutableStateOf(false)
    internal var lastDraw by mutableStateOf("")
    internal var clock: WebView? = null
    internal var capture: GameProjection? = null
    internal var sessionId: String? = null
    private var trial: Trial? = null
    private var timeout: Job? = null
    private var ticker: Job? = null
    private var clockProbe: Job? = null
    internal var media: Uri? = null
        private set
    private var grant: Intent? = null
    private var export: Pair<String, Boolean>? = null
    private val store by lazy { LabStore(noBackupFilesDir.resolve("lab-v1")) }
    private var generation = 0
    private var lastPaint = 0L
    private var clockStats: JSONObject? = null
    private val screenOff = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == Intent.ACTION_SCREEN_OFF && step != Step.HOME) finishRun(End.LOCKED)
        }
    }

    private val json = registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { writeReport(it) }
    private val csv = registerForActivityResult(ActivityResultContracts.CreateDocument("text/csv")) { writeReport(it) }
    private val png = registerForActivityResult(ActivityResultContracts.CreateDocument("image/png")) { destination(it) }
    private val mp4 = registerForActivityResult(ActivityResultContracts.CreateDocument("video/mp4")) { destination(it) }
    private val notification = registerForActivityResult(ActivityResultContracts.RequestPermission()) { allowed ->
        if (step == Step.CHOOSE) {
            if (allowed) selectOutput() else finishRun(End.USER, t("ต้องเปิดการแจ้งเตือนเพื่อแสดงปุ่มหยุด", "Enable notifications for the Stop action."))
        }
    }
    private val picker = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        if (step != Step.CHOOSE) return@registerForActivityResult
        if (result.resultCode != RESULT_OK || result.data == null) finishRun(End.USER)
        else {
            grant = result.data
            step = Step.CONFIRM
            expire(90)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        thai = intent.getBooleanExtra("thai", true)
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        ContextCompat.registerReceiver(this, screenOff, IntentFilter(Intent.ACTION_SCREEN_OFF), ContextCompat.RECEIVER_NOT_EXPORTED)
        loadHistory()
        setContent {
            MaterialTheme(colorScheme = darkColorScheme()) {
                LabScreen(this)
            }
        }
    }

    override fun onPause() {
        if (step == Step.RUN && (mode == Mode.CLOCK || mode == Mode.CLOCK_SHARE)) finishRun(End.CLOSED)
        if (step == Step.VERIFY) finishRun(End.CLOSED)
        super.onPause()
    }

    override fun onDestroy() {
        unregisterReceiver(screenOff)
        if (step != Step.HOME) finishRun(End.CLOSED)
        super.onDestroy()
    }

    private fun loadHistory() {
        lifecycleScope.launch { history = withContext(files) { store.history() } }
    }

    internal fun delete(id: String?) {
        lifecycleScope.launch {
            val ok = withContext(files) { runCatching { if (id == null) store.clear() else store.delete(id) }.isSuccess }
            if (!ok) message = t("ลบไม่สำเร็จ", "Could not delete")
            loadHistory()
        }
    }

    internal fun export(entry: HistoryEntry, asCsv: Boolean) {
        export = entry.id to asCsv
        val name = "Wut-${entry.summary.batch}-${entry.summary.mode}-${entry.summary.time}"
        runCatching {
            if (asCsv) csv.launch("$name.csv") else json.launch("$name.json")
        }.onFailure { export = null; fileError() }
    }

    private fun fileError() {
        message = t("เขียนไฟล์ไม่ได้ ตรวจพื้นที่และสิทธิ์ปลายทาง", "Could not write. Check free space and destination access.")
    }

    private fun writeReport(uri: Uri?) {
        val request = export ?: return
        export = null
        if (uri?.scheme != "content") return
        lifecycleScope.launch {
            val ok = withContext(files) {
                runCatching {
                    saveReport(uri, request.first, request.second)
                }.isSuccess
            }
            if (ok) message = t("ส่งออกรายงานแล้ว", "Report exported") else fileError()
        }
    }

    internal fun saveReport(uri: Uri, id: String, asCsv: Boolean) {
        require(uri.scheme == "content")
        val bytes = store.export(id, asCsv)
        checkNotNull(contentResolver.openOutputStream(uri, "wt")).use { it.write(bytes) }
    }

    internal fun openGames() {
        message = ""
        step = Step.PICK
        apps = null
        val serial = ++generation
        lifecycleScope.launch {
            val visible = withContext(Dispatchers.IO) {
                runCatching {
                    val launch = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
                    @Suppress("DEPRECATION")
                    packageManager.queryIntentActivities(launch, 0).filter {
                        it.activityInfo.exported && it.activityInfo.enabled && it.activityInfo.packageName != packageName
                    }.map { info ->
                        val a = info.activityInfo
                        Launcher(info.loadLabel(packageManager).toString().take(80),
                            a.applicationInfo.category == ApplicationInfo.CATEGORY_GAME,
                            Intent.makeMainActivity(android.content.ComponentName(a.packageName, a.name)))
                    }.distinctBy { it.intent.component }.sortedWith(compareByDescending<Launcher> { it.game }.thenBy { it.label.lowercase() })
                }.getOrDefault(emptyList())
            }
            if (serial == generation && step == Step.PICK) apps = visible
        }
    }

    internal fun launch(app: Launcher) {
        if (step != Step.PICK) return
        mode = Mode.GAME
        apps = null
        step = Step.RUN
        runCatching {
            startActivity(app.intent)
            beginMeasurement()
        }.onFailure { finishRun(End.FAILED, t("เปิดแอปนี้ไม่ได้", "Cannot launch this app.")) }
    }

    internal fun openClock(shared: Boolean) {
        mode = if (shared) Mode.CLOCK_SHARE else Mode.CLOCK
        message = ""
        step = Step.RUN
        val serial = ++generation
        // Pull only numeric counters from the fixed, offline clock origin. No JS interface.
        val script = if (shared)
            """({state:document.getElementById("status").dataset.state, interval:clockInterval,
               fps:
               parseInt(document.querySelector("iframe")?.contentDocument?.getElementById("fps")?.textContent)})"""
            else """({state:"direct",fps:fps})"""
        clockProbe = lifecycleScope.launch {
            while (isActive && serial == generation) {
                clock?.evaluateJavascript(script, { value ->
                    if (serial != generation) return@evaluateJavascript
                    val stats = runCatching { JSONObject(value) }.getOrNull() ?: return@evaluateJavascript
                    val state = stats.optString("state")
                    clockStats = stats
                    if (state == "live" || state == "direct" && stats.optInt("fps") > 0) beginMeasurement()
                    if (trial != null && state == "idle") finishRun(End.USER)
                })
                delay(250)
            }
        }
    }

    internal fun chooseApp(which: Mode, compareWith: HistoryEntry? = null) {
        if (step != Step.HOME || Build.VERSION.SDK_INT < 35) return
        if (compareWith != null) {
            val s = compareWith.summary
            if (which != Mode.APP_VIEW || s.mode != Mode.GAME || !s.complete || compareWith !in history) return
            batch = s.batch
            target = s.target
        }
        baseline = compareWith
        mode = which
        message = ""
        step = Step.CHOOSE
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            notification.launch(Manifest.permission.POST_NOTIFICATIONS)
        else selectOutput()
    }

    private fun selectOutput() {
        if (Build.VERSION.SDK_INT < 35 || !checkStopAction()) return
        val name = "Wut-${System.currentTimeMillis()}"
        runCatching {
            when (mode) {
                Mode.APP_PNG -> png.launch("$name.png")
                Mode.APP_MP4 -> mp4.launch("$name.mp4")
                else -> selectApp()
            }
        }.onFailure { finishRun(End.FAILED) }
    }

    private fun checkStopAction(): Boolean {
        if (LabService.canShowStop(this)) return true
        finishRun(End.USER, t("เปิดการแจ้งเตือนของแอปและช่อง Wut Game Sharing เพื่อให้ใช้ปุ่มหยุดแชร์ได้",
            "Enable app notifications and the Wut Game Sharing channel to use Stop sharing."))
        return false
    }

    private fun destination(uri: Uri?) {
        if (step != Step.CHOOSE) return
        if (uri?.scheme != "content" || Build.VERSION.SDK_INT < 35) return finishRun(End.USER)
        media = uri
        selectApp()
    }

    @RequiresApi(35)
    private fun selectApp() {
        runCatching {
            val manager = getSystemService(MediaProjectionManager::class.java)
            picker.launch(manager.createScreenCaptureIntent(MediaProjectionConfig.createConfigForUserChoice()))
        }.onFailure { finishRun(End.FAILED) }
    }

    @RequiresApi(35)
    internal fun confirm() {
        if (step != Step.CONFIRM || !hasWindowFocus() || !checkStopAction()) return
        val id = UUID.randomUUID().toString()
        sessionId = id
        step = Step.VERIFY
        expire(12)
        runCatching { LabService.arm(this, id) }.onFailure { finishRun(End.FAILED) }
    }

    @RequiresApi(35)
    internal fun serviceReady(id: String) {
        check(id == sessionId && step == Step.VERIFY)
        val token = checkNotNull(grant)
        grant = null
        val projection = GameProjection(this, mode, media)
        capture = projection
        projection.start(token)
    }

    internal fun verified() {
        step = Step.SWITCH
        expire(60)
    }

    private fun expire(seconds: Int) {
        timeout?.cancel()
        timeout = lifecycleScope.launch {
            delay(seconds * 1000L)
            finishRun(End.USER, t("หมดเวลารอ กรุณาเลือกใหม่", "Timed out. Please choose again."))
        }
    }

    internal fun frameAvailable() {
        preview = true
        val now = SystemClock.elapsedRealtime()
        if (now - lastPaint >= 500) {
            lastPaint = now
            lastDraw = android.text.format.DateFormat.format("HH:mm:ss", System.currentTimeMillis()).toString()
        }
    }
    internal fun hidePreview() { preview = false }

    internal fun saveSnapshot(bitmap: Bitmap) {
        val uri = checkNotNull(media)
        // The caller still owns an acquired Image. Close the session on the next turn.
        val serial = generation
        window.decorView.post {
            if (serial != generation) return@post
            finishRun(End.SAVED, t("กำลังบันทึก PNG", "Saving PNG"))
            val completion = generation
            lifecycleScope.launch {
                val ok = withContext(files) {
                    runCatching {
                        checkNotNull(contentResolver.openOutputStream(uri, "wt")).use {
                            check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, it))
                        }
                    }.isSuccess
                }
                if (completion == generation) {
                    if (ok) message = t("บันทึก PNG แล้ว", "PNG saved") else fileError()
                }
            }
        }
    }

    internal fun beginMeasurement() {
        if (trial != null) return
        timeout?.cancel()
        step = Step.RUN
        val r = Trial(mode, batch, target, System.currentTimeMillis(), SystemClock.elapsedRealtime())
        trial = r
        seconds = target * 60
        if (mode == Mode.APP_PNG) {
            expire(15)
            return
        }
        var previous = r.started
        var cpu = Process.getElapsedCpuTime()
        ticker = lifecycleScope.launch {
            while (isActive && trial === r) {
                delay(1000)
                val now = SystemClock.elapsedRealtime()
                val delta = now - previous
                val used = Process.getElapsedCpuTime()
                val base = withContext(Dispatchers.IO) {
                    deviceReading((now - r.started).coerceAtMost(r.limit), used - cpu, delta)
                }
                if (trial !== r) break
                previous = now
                cpu = used
                val reading = when (mode) {
                    Mode.CLOCK, Mode.CLOCK_SHARE -> clockReading(base)
                    Mode.GAME -> base
                    else -> if (Build.VERSION.SDK_INT >= 35) capture?.sample(base, delta) ?: base else base
                }
                current = reading
                r.accept(reading)
                seconds = ((r.limit - reading.ms + 999) / 1000).toInt()
                if (now - r.started >= r.limit) finishRun(End.TIMER)
            }
        }
        timeout = lifecycleScope.launch {
            delay(r.limit)
            if (trial === r) finishRun(End.TIMER)
        }
    }

    private fun clockReading(base: Reading): Reading {
        val s = clockStats
        val interval = s?.optJSONObject("interval")
        val stalled = s?.optString("state") == "stalled"
        val sourceFps = s?.optDouble("fps")?.takeIf(Double::isFinite)
        return base.copy(
            source = sourceFps,
            drawn = if (stalled) 0.0 else interval?.optDouble("drawn")?.takeIf(Double::isFinite),
            p50 = if (stalled) null else interval?.optInt("p50"), p95 = if (stalled) null else interval?.optInt("p95"),
            skipped = interval?.optInt("skipped"), width = 960, height = 540, stalled = stalled)
    }

    private fun deviceReading(ms: Long, used: Long, delta: Long): Reading {
        val battery = runCatching { applicationContext.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED)) }.getOrNull()
        val level = battery?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = battery?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
        val temp = battery?.takeIf { it.hasExtra(BatteryManager.EXTRA_TEMPERATURE) }
            ?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0)?.div(10.0)
        return Reading(ms,
            if (delta > 0 && used >= 0) (100.0 * used / delta).rounded() else null,
            runCatching { Debug.getPss().toInt().takeIf { it > 0 } }.getOrNull(),
            if (scale > 0 && level in 0..scale) level * 100 / scale else null, temp,
            if (Build.VERSION.SDK_INT >= 29) runCatching { getSystemService(PowerManager::class.java).currentThermalStatus }.getOrNull() else null)
    }

    internal fun finishRun(end: End, detail: String? = null) {
        if (step == Step.HOME) return
        val now = SystemClock.elapsedRealtime()
        generation++
        timeout?.cancel()
        ticker?.cancel()
        clockProbe?.cancel()
        clockStats = null
        clock = null
        lastDraw = ""
        val wasService = sessionId != null
        sessionId = null
        val r = trial
        val baselineId = baseline?.id
        baseline = null
        trial = null
        step = Step.HOME
        current = null
        seconds = 0
        apps = null
        grant = null
        media = null
        val ok = if (Build.VERSION.SDK_INT >= 35) capture?.close() != false else true
        capture = null
        if (wasService && Build.VERSION.SDK_INT >= 35) stopService(Intent(this, LabService::class.java))
        val result = if (ok) end else End.FAILED
        message = detail ?: when {
            result == End.FAILED -> t("ทำรายการไม่ได้ ตรวจสิทธิ์ พื้นที่ และรูปแบบไฟล์", "Failed. Check access, storage and format.")
            r == null -> t("ยกเลิกแล้ว", "Cancelled")
            result == End.LOCKED -> t("หยุดเมื่อล็อกหน้าจอ", "Stopped on screen lock")
            result == End.REVOKED -> t("ระบบยุติการแชร์แล้ว", "System ended sharing")
            result == End.RESIZED -> t("หยุดวิดีโอเมื่อขนาดภาพเปลี่ยน", "Video stopped on resize")
            result == End.HIDDEN -> t("หยุดวิดีโอเมื่อซ่อนแอป", "Video stopped when hidden")
            else -> t("จบการทดสอบแล้ว ดูผลในประวัติ", "Test finished. See history.")
        }
        if (r != null && r.mode != Mode.APP_PNG) {
            val serial = generation
            // Complete a pending atomic write even if the user closes the activity.
            val write = storageScope.async {
                runCatching { store.add(r.report(now, result, Build.VERSION.SDK_INT), baselineId) }.isSuccess
            }
            lifecycleScope.launch {
                if (!write.await() && serial == generation) fileError()
                loadHistory()
            }
        }
    }

    private companion object {
        val files = Executors.newSingleThreadExecutor().asCoroutineDispatcher()
        val storageScope = CoroutineScope(SupervisorJob() + files)
    }
}
