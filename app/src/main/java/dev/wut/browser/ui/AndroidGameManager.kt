package dev.wut.browser.ui

import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Process
import android.provider.Settings
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.grid.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.pointer.*
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import dev.wut.browser.MainActivity
import dev.wut.browser.engine.BrowserEngine
import dev.wut.browser.games.*
import kotlinx.coroutines.*
import rikka.shizuku.Shizuku

private enum class Section { APPS, SCREENS, ACCESS, DEVICES }

@Composable
internal fun AndroidGameManager(activity: MainActivity, engine: BrowserEngine?, th: Boolean,
                               close: () -> Unit, hosts: (() -> Unit)?, cloud: () -> Unit, textOnly: Boolean = false) {
    fun t(en: String, thai: String) = if (th) thai else en
    val scope = rememberCoroutineScope()
    val focusManager = LocalFocusManager.current
    val prefs = remember { activity.getSharedPreferences("android-game-settings", 0) }
    val connection = remember { ShellConnection(activity) }
    var section by remember { mutableStateOf(Section.APPS) }
    var foreground by remember { mutableStateOf(true) }
    var catalog by remember { mutableStateOf<GameInventory?>(null) }
    var refresh by remember { mutableIntStateOf(0) }
    var search by rememberSaveable { mutableStateOf("") }
    var group by remember { mutableStateOf("") }
    var settings by remember { mutableStateOf<GameApp?>(null) }
    var clone by remember { mutableStateOf<GameApp?>(null) }
    var address by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf("") }
    val canProvision = remember(refresh, foreground) { WorkCopy.available(activity) }
    val requested = remember(refresh, foreground) { WorkCopy.requested(activity) }
    var busy by remember { mutableStateOf(false) }
    var confirm by remember { mutableStateOf<Pair<String, () -> Unit>?>(null) }
    var shell by remember { mutableStateOf(ShellState.OFFLINE) }
    var denied by remember { mutableStateOf(false) }
    var su by remember { mutableStateOf(SuCheck(SuState.NOT_FOUND)) }
    var load by remember { mutableStateOf<DeviceLoad?>(null) }
    val panes = remember { mutableStateListOf<NativePane>() }
    var focus by remember { mutableStateOf("") }
    val focused = panes.firstOrNull { it.app.key == focus } ?: panes.firstOrNull()
    var columns by remember { mutableIntStateOf(2) }
    val pressure = load?.pressure == true
    val requests = gameScreenRequests(activity, foreground)

    // Wut Keyboard uses a popup. Release the search editor before opening
    // a different window so it cannot cover the dialog's Save or Cancel.
    fun showOptions(app: GameApp, copying: Boolean = false) {
        focusManager.clearFocus(force = true)
        if (copying) clone = app else settings = app
    }
    fun groupOf(app: GameApp) = prefs.getString("group/${app.key}", "").orEmpty()
    fun quality(app: GameApp) = ScreenQuality(prefs.getInt("height/${app.key}", 720), prefs.getInt("fps/${app.key}", 10))
    fun launch(intent: Intent) {
        runCatching { activity.startActivity(intent) }.onFailure {
            message = t("Unavailable on this device. Open Android Settings manually.", "เครื่องนี้ไม่มีทางลัด ให้เปิดการตั้งค่า Android เอง")
        }
    }
    fun task(failure: String, action: suspend () -> Unit) {
        if (busy) return
        busy = true
        message = ""
        scope.launch {
            try { action() }
            catch (_: Exception) { message = failure }
            finally { busy = false }
        }
    }
    fun system(app: GameApp) {
        runCatching { app.open(activity) }.onFailure {
            message = t("Unlock the profile and refresh the app list.", "ปลดล็อกโปรไฟล์แล้วโหลดรายชื่อแอปใหม่")
        }
    }
    fun remove(pane: NativePane) {
        pane.close()
        panes.remove(pane)
    }
    fun open(app: GameApp, restart: Boolean = false) {
        focusManager.clearFocus(force = true)
        val existing = panes.firstOrNull { it.app.key == app.key }
        if (!restart && existing != null && existing.state != PaneState.LOST) {
            focus = app.key
            section = Section.SCREENS
            return
        }
        if (!restart && gameRoute(shell, app.unlocked, app.nativeEligible) == GameRoute.SYSTEM) {
            system(app)
            return
        }
        task(t("Check Shizuku (ADB), unlock the profile and retry. You can also open via Android.",
            "ตรวจ Shizuku โหมด ADB ปลดล็อกโปรไฟล์แล้วลองอีกครั้ง หรือเปิดผ่าน Android")) {
            val service = connection.get()
            existing?.let(::remove)
            if (restart) stopGame(service, app)
            val pane = NativePane(app, quality(app))
            pane.start(scope, service)
            panes.add(pane)
            focus = app.key
            section = Section.SCREENS
        }
    }
    fun workProfile(app: GameApp) {
        focusManager.clearFocus(force = true)
        clone = null
        confirm = t("Use Android setup to make Wut Browser the administrator of a new work profile for ${app.pkg}? This gives Wut management rights within the new profile. Open Wut with the briefcase badge and choose Enable and open. Removing the work profile later erases its data.",
            "ให้ Android สร้างโปรไฟล์งานสำหรับ ${app.pkg} และให้ Wut Browser เป็นผู้ดูแลโปรไฟล์ใหม่นี้หรือไม่ Wut จะได้รับสิทธิ์จัดการภายในโปรไฟล์งาน จากนั้นเปิด Wut ที่มีรูปกระเป๋า → เปิดใช้แล้วเล่น หากลบโปรไฟล์งานภายหลัง ข้อมูลในนั้นจะถูกลบ") to {
            runCatching { WorkCopy.request(activity, app) }.onSuccess {
                message = t("After approval, open Wut with the briefcase badge → Enable and open.",
                    "เมื่ออนุมัติแล้ว เปิด Wut ที่มีรูปกระเป๋า → เปิดใช้แล้วเล่น")
                launch(it)
            }.onFailure { message = t("Check work profile availability in Android Settings.",
                "ตรวจว่าเพิ่มโปรไฟล์งานได้ในการตั้งค่า Android") }
        }
    }
    fun stop(pane: NativePane, restart: Boolean) {
        confirm = t("Force stop ${pane.app.label} in profile #${pane.app.serial}? All its processes in this profile will stop. Unsaved progress may be lost.",
            "บังคับหยุด ${pane.app.label} ในโปรไฟล์ #${pane.app.serial} หรือไม่ ทุกโปรเซสของแอปในโปรไฟล์นี้จะหยุด อาจเสียความคืบหน้าที่ยังไม่บันทึก") to {
            if (restart) open(pane.app, true)
            else task(t("Could not confirm stop. Check the app in Android Settings.", "ยืนยันการหยุดไม่ได้ ตรวจแอปในการตั้งค่า Android")) {
                val service = connection.get()
                remove(pane)
                stopGame(service, pane.app)
            }
        }
    }
    var offerTo by remember { mutableStateOf<String?>(null) }
    suspend fun showCopies(apps: List<GameApp>, receiver: String?) {
        val service = connection.get()
        for (app in apps) {
            val old = panes.firstOrNull { it.app.key == app.key }
            if (old != null && old.state != PaneState.LOST) continue
            old?.let(::remove)
            val pane = NativePane(app, quality(app))
            pane.start(scope, service)
            panes.add(pane)
        }
        focus = apps.first().key
        offerTo = receiver?.takeIf { (it to apps.first().pkg) in requests }
        section = if (offerTo != null) Section.DEVICES else Section.SCREENS
    }
    fun openCopies(apps: List<GameApp>, receiver: String? = null) {
        focusManager.clearFocus(force = true)
        task(t("Check Shizuku access.", "ตรวจสิทธิ์ Shizuku")) { showCopies(apps, receiver) }
    }
    fun copiesFor(pkg: String) = catalog?.apps.orEmpty()
        .filter { it.pkg == pkg && it.nativeEligible && it.unlocked }
        .sortedWith(compareBy({ it.uid >= 100000 }, { it.serial }))

    fun create(app: GameApp, plan: List<ProfileKind>, quick: Boolean = false, receiver: String? = null) {
        val count = plan.size
        val root = shell != ShellState.READY
        val method = if (root) "SU" else "Shizuku · ADB"
        val purpose = when (plan.distinct().singleOrNull()) {
            null -> t("One clone, then one work profile. The first is kept if the second fails. Total",
                "โปรไฟล์โคลนหนึ่งชุด ตามด้วยโปรไฟล์งานหนึ่งชุด หากสร้างชุดที่สองไม่ได้จะเก็บชุดแรกไว้ รวม")
            ProfileKind.AUTO -> t("Clone profiles or separate Android users", "โปรไฟล์โคลนหรือผู้ใช้ Android แยก")
            ProfileKind.CLONE -> t("Clone profiles", "โปรไฟล์โคลน")
            ProfileKind.WORK -> t("Work profile", "โปรไฟล์งาน")
            ProfileKind.USER -> t("Separate Android users", "ผู้ใช้ Android แยก")
        }
        val launchInfo = if (quick) t(" Open the original and the new copy in separate screens.",
            " จากนั้นเปิดต้นฉบับกับชุดใหม่แยกจอกัน") else ""
        confirm = t("$method · $purpose × $count. Enable ${app.pkg} without copying its data? This creates permanent users up to the Android limit. Wut cannot remove them.$launchInfo",
            "$method · $purpose จำนวน $count ชุด เปิดใช้ ${app.pkg} โดยไม่คัดลอกข้อมูลหรือไม่ สร้างถาวรตามโควตาของ Android และลบผ่าน Wut ไม่ได้$launchInfo") to {
            task(t("Creation unconfirmed. Check Android users before retrying.",
                "ยังยืนยันไม่ได้ ตรวจผู้ใช้ Android ก่อนลองอีกครั้ง")) {
                try {
                    val service = if (root) null else connection.get()
                    var createdUser = 0
                    val result = createProfiles(plan, allocate = { kind, slot ->
                        withContext(Dispatchers.IO) {
                            check(inventory(activity).apps.contains(app))
                            val id = if (root) OwnerAccess.provision(app.pkg, true, kind, slot)
                                else requireNotNull(service).createProfile(app.pkg, app.updated, kind.name, slot)
                            // Commit each completed registration before allocating another permanent user.
                            if (id > 0) {
                                check(prefs.edit().putString("slot/$id", "$slot/${app.pkg}").commit())
                                createdUser = id
                            }
                            id
                        }
                    }) { completed ->
                        message = t("Created $completed of $count", "สร้างแล้ว $completed จาก $count ชุด")
                        refresh++
                    }
                    message = when {
                        result.incomplete != null -> t("Created ${result.completed}/$count. User ${result.incomplete} was kept. Finish setup in Android.",
                            "สร้างแล้ว ${result.completed}/$count ชุด เก็บผู้ใช้ ${result.incomplete} ไว้ ให้ตั้งค่าต่อใน Android")
                        result.completed < count -> t("Created ${result.completed}/$count. Check profile quota, permissions and Android users before retrying. Existing copies were kept.",
                            "สร้างได้ ${result.completed}/$count ชุด ตรวจโควตาโปรไฟล์ สิทธิ์และผู้ใช้ Android ก่อนลองอีกครั้ง เก็บชุดเดิมไว้แล้ว")
                        root -> t("Created $count. Use Android users & profiles to switch. To see all copies here, allow Shizuku in ADB mode under Access.",
                            "สร้าง $count ชุดแล้ว สลับได้ที่ผู้ใช้และโปรไฟล์ Android หากต้องการเห็นทุกชุดที่นี่ ให้ไปที่สิทธิ์แล้วอนุญาต Shizuku โหมด ADB")
                        else -> t("Created $count. Unlock them in Android if needed, then choose Open all.",
                            "สร้าง $count ชุดแล้ว ปลดล็อกใน Android หากจำเป็น แล้วกดเปิดทุกชุด")
                    }
                    search = app.pkg
                    group = ""
                    section = Section.APPS
                    if (quick && service != null && result.completed == 1 && foreground) {
                        // Re-read the allocation. Never create another profile if launch fails.
                        message = t("Copy saved. Unlock it in Android and refresh Apps if it cannot open.",
                            "เก็บชุดใหม่ไว้แล้ว ถ้าเปิดไม่ได้ให้ปลดล็อกโปรไฟล์ใน Android แล้วโหลดรายชื่อแอปใหม่")
                        try {
                            val fresh = withContext(Dispatchers.IO) { inventory(activity).withSlots(activity, service) }
                            catalog = fresh
                            val copies = copiesFor(app.pkg)
                            val original = copies.single { it.uid == app.uid && it.updated == app.updated }
                            val added = copies.single { it.uid / 100000 == createdUser }
                            if (foreground) {
                                showCopies(listOf(original, added), receiver)
                                message = ""
                            }
                        } catch (e: CancellationException) { throw e }
                        catch (_: Exception) { /* Saved above. The owner can retry opening without creating another user. */ }
                    }
                } finally { refresh++ }
            }
        }
    }
    fun addScreen(pkg: String, receiver: String? = null) {
        focusManager.clearFocus(force = true)
        val copies = copiesFor(pkg)
        val original = copies.firstOrNull { it.uid < 100000 }
        val next = copies.firstOrNull { candidate ->
            candidate.uid >= 100000 && panes.none { it.app.key == candidate.key && it.state != PaneState.LOST }
        }
        when {
            original == null -> {
                group = ""
                search = pkg
                section = Section.APPS
                message = t("Enable and unlock the original app and refresh.", "เปิดใช้และปลดล็อกแอปต้นฉบับ แล้วโหลดใหม่")
            }
            shell != ShellState.READY -> section = Section.ACCESS
            next != null -> openCopies(listOf(original, next), receiver)
            else -> create(original, listOf(ProfileKind.AUTO), quick = true, receiver = receiver)
        }
    }
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) {
        foreground = false
        panes.forEach { it.adjust(false, false, false) }
    }
    LifecycleEventEffect(Lifecycle.Event.ON_START) { foreground = true; refresh++ }
    DisposableEffect(activity) {
        val listener = Shizuku.OnRequestPermissionResultListener { code, result ->
            if (code == 701) { denied = result != PackageManager.PERMISSION_GRANTED; refresh++ }
        }
        Shizuku.addRequestPermissionResultListener(listener)
        onDispose {
            Shizuku.removeRequestPermissionResultListener(listener)
            panes.forEach { it.close() }
            activity.sendBroadcast(Intent(dev.wut.browser.host.CloudHostService.QUERY).setPackage(activity.packageName)
                .putExtra("op", "stopNative"))
            connection.close()
        }
    }
    LaunchedEffect(Unit) { su = SuCheck(withContext(Dispatchers.IO) { rootHint(activity) }) }
    LaunchedEffect(refresh, foreground, shell) {
        if (!foreground) return@LaunchedEffect
        val service = if (shell == ShellState.READY) runCatching { connection.get() }.getOrNull() else null
        catalog = withContext(Dispatchers.IO) { runCatching {
            val list = inventory(activity)
            if (service == null) list else list.withSlots(activity, service)
        }.getOrNull() }
        if (catalog == null) message = t("Can't list apps. Unlock Android and refresh.", "อ่านแอปไม่ได้ ปลดล็อก Android แล้วโหลดใหม่")
    }
    LaunchedEffect(foreground) {
        if (!foreground) return@LaunchedEffect
        val sampler = LoadSampler()
        while (isActive) {
            val state = withContext(Dispatchers.IO) { shellState() }
            shell = if (denied && state == ShellState.NEEDS_PERMISSION) ShellState.DENIED else state
            if (shell != ShellState.READY && panes.any { it.state != PaneState.LOST }) {
                panes.forEach { it.close() }
                connection.close()
            }
            load = withContext(Dispatchers.IO) { runCatching { sampler.read(activity) }.getOrNull() }
            delay(2000)
        }
    }
    panes.forEach { pane ->
        key(pane) {
            val selected = focused === pane
            LaunchedEffect(pane.state, pane.paused, selected, foreground, pressure, section) {
                pane.adjust(foreground, selected && section == Section.SCREENS, pressure)
            }
        }
    }

    Column(Modifier.fillMaxSize()) {
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            listOf(Section.APPS to t("Apps", "แอป"), Section.SCREENS to t("Screens", "จอ") + " · " + panes.size,
                Section.ACCESS to t("Access", "สิทธิ์"), Section.DEVICES to t("Devices", "อุปกรณ์")).forEach { (item, name) ->
                FilterChip(section == item, { offerTo = null; section = item }, { Text(name) })
            }
        }
        requests.firstOrNull()?.let { (handle, pkg) ->
            val copies = copiesFor(pkg)
            val name = copies.firstOrNull()?.label ?: pkg
            val live = panes.count { it.app.pkg == pkg && it.state != PaneState.LOST }
            Row(Modifier.horizontalScroll(rememberScrollState()), verticalAlignment = Alignment.CenterVertically) {
                Text(handle.take(10) + t(" requests ", " ขอเพิ่มจอ ") + name, style = MaterialTheme.typography.bodySmall)
                if (live >= 2) Button({ offerTo = handle; section = Section.DEVICES }) { Text(t("Share screens", "แชร์จอเกม")) }
                TextButton({ addScreen(pkg, handle) }, enabled = !busy && catalog != null) {
                    Text(when {
                        shell != ShellState.READY -> t("Set up access", "ตั้งค่าสิทธิ์")
                        copies.size > maxOf(1, live) -> t("Open copy", "เปิดชุดเพิ่ม")
                        else -> t("Add game screen", "เพิ่มจอเกม")
                    })
                }
                TextButton({ declineScreenRequest(activity, handle) }) { Text(t("Decline", "ปฏิเสธ")) }
            }
        }
        if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
        if (message.isNotEmpty()) TextButton({ message = "" }) { Text("$message  ×") }
        when (section) {
            Section.APPS -> {
                if (requested != null) {
                    Text(t("Work copy · $requested", "ชุดในโปรไฟล์งาน · $requested"))
                    Row(Modifier.horizontalScroll(rememberScrollState())) {
                        FilledTonalButton({
                            task(t("Cannot enable this app here. Use the work store.", "เปิดใช้ไม่ได้ ให้ใช้ร้านค้าในโปรไฟล์งาน")) {
                                if (withContext(Dispatchers.IO) { WorkCopy.install(activity, requested) }) {
                                    WorkCopy.dismiss(activity)
                                    search = requested
                                    refresh++
                                    val installed = withContext(Dispatchers.IO) {
                                        inventory(activity).apps.firstOrNull { it.user == Process.myUserHandle() && it.pkg == requested }
                                    }
                                    if (installed != null && foreground) system(installed)
                                } else {
                                    message = t("Android requires installation in this profile. Use the work store.",
                                        "Android ต้องการให้ติดตั้งในโปรไฟล์นี้ กดเปิดร้านค้าในโปรไฟล์งาน")
                                }
                            }
                        }, enabled = !busy) { Text(t("Enable and open", "เปิดใช้แล้วเล่น")) }
                        TextButton({ launch(Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$requested"))
                            .setPackage("com.android.vending")) }) { Text(t("Work store", "ร้านค้าในโปรไฟล์งาน")) }
                        TextButton({ WorkCopy.dismiss(activity); refresh++ }) { Text(t("Dismiss", "ปิด")) }
                    }
                }
                Text(if (shell == ShellState.READY) t("Native · ADB for eligible apps", "Native · ADB สำหรับแอปที่รองรับ")
                    else t("Local · Open via Android. See Access for Native screens.", "Local · เปิดผ่าน Android ดูวิธีเปิดจอ Native ที่สิทธิ์"),
                    style = MaterialTheme.typography.bodySmall)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    WutTextField(th, search, { search = it.take(100) }, modifier = Modifier.weight(1f),
                        enabled = settings == null && clone == null && confirm == null,
                        label = { Text(t("Find game or app", "ค้นหาเกมหรือแอป")) }, singleLine = true)
                    TextButton({ refresh++ }) { Text(t("Refresh", "โหลดใหม่")) }
                }
                val groups = catalog?.apps.orEmpty().map(::groupOf).filter { it.isNotBlank() }.distinct()
                if (groups.isNotEmpty()) Row(Modifier.horizontalScroll(rememberScrollState())) {
                    for (name in listOf("") + groups) FilterChip(group == name, { group = name },
                        { Text(name.ifBlank { t("All", "ทั้งหมด") }) })
                }
                val rows = catalog?.apps.orEmpty().filter {
                    (group.isEmpty() || groupOf(it) == group) && (it.label.contains(search, true) || it.pkg.contains(search, true))
                }
                LazyColumn {
                    item {
                        if (catalog?.restricted == true) Text(t("Some profiles are hidden or paused. Enable them in Android.",
                            "บางโปรไฟล์ถูกซ่อนหรือพักอยู่ ให้เปิดใน Android"))
                        if (catalog != null && rows.isEmpty()) Text(t("No visible matches", "ไม่พบแอปที่ตรงกัน"))
                    }
                    items(rows, key = { it.key }) { app ->
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f).clickable { showOptions(app) }.padding(vertical = 10.dp)) {
                                Text(app.label, style = MaterialTheme.typography.titleSmall)
                                Text("#${app.serial} · " + groupOf(app).ifBlank { app.pkg },
                                    style = MaterialTheme.typography.bodySmall, maxLines = 2)
                            }
                            TextButton({ showOptions(app) }) { Text(t("Manage", "จัดการ")) }
                            FilledTonalButton({ open(app) }, enabled = !busy && app.unlocked) {
                                Text(if (app.unlocked) t("Open", "เปิด") else t("Locked", "ล็อก"))
                            }
                        }
                        if (app.nativeEligible && app.uid < 100000) {
                            val copies = copiesFor(app.pkg)
                            if (copies.size > 1) Row(Modifier.horizontalScroll(rememberScrollState())) {
                                for ((index, copy) in copies.withIndex()) {
                                    FilterChip(selected = panes.any { it.app.key == copy.key && it.state != PaneState.LOST },
                                        onClick = { open(copy) }, enabled = !busy,
                                        label = { Text((if (index == 0) t("Original", "ต้นฉบับ") else t("Copy $index", "ชุด $index")) + " · #" + copy.serial) })
                                }
                            }
                            Row(Modifier.horizontalScroll(rememberScrollState())) {
                                if (shell == ShellState.READY) FilledTonalButton({
                                    addScreen(app.pkg)
                                }, enabled = !busy && app.unlocked) {
                                    Text(if (copies.size == 1) t("Clone & open", "โคลนแล้วเปิด") else t("+ Add game screen", "+ เพิ่มจอเกม"))
                                } else if (canProvision && copies.size == 1) {
                                    FilledTonalButton({ workProfile(app) }, enabled = !busy && app.unlocked) {
                                        Text(t("Clone · work profile", "โคลนในโปรไฟล์งาน"))
                                    }
                                }
                                TextButton({ showOptions(app, copying = true) }, enabled = !busy) { Text(t("Create another copy", "สร้างชุดเพิ่ม")) }
                                if (copies.size > 1) TextButton({
                                    if (shell == ShellState.READY) openCopies(copies) else section = Section.ACCESS
                                }, enabled = !busy) { Text(t("Open all", "เปิดทุกชุด") + " · " + copies.size) }
                            }
                        }
                        HorizontalDivider()
                    }
                }
            }
            Section.SCREENS -> {
                DeviceStats(load, su, th)
                if (panes.isEmpty()) Text(t("Open an app with Shizuku access to add a screen.", "ให้สิทธิ์ Shizuku แล้วเปิดแอปเพื่อเพิ่มจอ"))
                else {
                    Row(Modifier.horizontalScroll(rememberScrollState())) {
                        FilledTonalButton({ focused?.let { addScreen(it.app.pkg) } }, enabled = !busy && catalog != null) {
                            Text(t("+ Add game screen", "+ เพิ่มจอเกม"))
                        }
                        for (n in 1..3) FilterChip(columns == n, { columns = n }, { Text("$n ×") })
                        Text(t("  Tap to focus · Closing the manager releases displays",
                            "  แตะเพื่อเลือกจอ · ปิดตัวจัดการเพื่อคืนจอ"), style = MaterialTheme.typography.bodySmall)
                    }
                    LazyVerticalGrid(GridCells.Fixed(minOf(columns, panes.size)),
                        horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(panes, key = { it.app.key }) { pane ->
                            GameDisplay(pane, pane === focused, th, busy, { focus = pane.app.key },
                                { remove(pane) }, { stop(pane, it) }, { showOptions(pane.app) })
                        }
                    }
                }
            }
            Section.ACCESS -> Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                DeviceStats(load, su, th)
                Text("Android ${Build.VERSION.RELEASE} · " + t("Profiles", "โปรไฟล์") + " " +
                    catalog?.profiles.orEmpty().joinToString { "#$it" })
                OutlinedButton({ launch(Intent("android.settings.USER_SETTINGS")) }) {
                    Text(t("Android users & profiles", "ผู้ใช้และโปรไฟล์ Android"))
                }
                Text(t("For another account use a separate Android user or work profile. Enable and unlock it, install the game there, then refresh Apps. A second display alone shares the same data.",
                    "ใช้ผู้ใช้หรือโปรไฟล์งานแยกสำหรับบัญชีใหม่ เปิดและปลดล็อกโปรไฟล์ ติดตั้งเกมแล้วโหลดรายชื่อแอปใหม่ การเพิ่มจออย่างเดียวใช้ข้อมูลเดิม"))
                HorizontalDivider()
                Text("Shizuku · ADB", style = MaterialTheme.typography.titleMedium)
                Text(when (shell) {
                    ShellState.OFFLINE -> t("Start Shizuku 13+ with Wireless debugging. In Developer options pair using the system code, start Shizuku, then return. Without wireless pairing use Android or an existing trusted host.",
                        "เปิด Shizuku 13+ ด้วยการแก้ไขข้อบกพร่องแบบไร้สาย จับคู่ด้วยรหัสจากตัวเลือกนักพัฒนา กดเริ่มใน Shizuku แล้วกลับมา ถ้าจับคู่ไร้สายไม่ได้ให้ใช้ Android หรือโฮสต์ที่ไว้ใจ")
                    ShellState.WRONG_UID -> t("Requires the owner account and ADB mode (UID 2000). Root cannot stream.", "ต้องใช้บัญชีเจ้าของและโหมด ADB (UID 2000) ไม่ส่งภาพผ่าน Root")
                    ShellState.NEEDS_PERMISSION -> t("Allow Wut to use shell privileges for profiles and private displays.", "อนุญาตให้ Wut ใช้สิทธิ์ shell สำหรับโปรไฟล์และจอส่วนตัว")
                    ShellState.DENIED -> t("Denied. Review authorized apps in Shizuku.", "ถูกปฏิเสธ ตรวจรายการแอปที่อนุญาตใน Shizuku")
                    ShellState.READY -> t("Granted · shell UID 2000. Android must also allow task checks and display launch. Without targeted input games are view only.",
                        "ได้รับสิทธิ์ shell UID 2000 แล้ว Android ต้องอนุญาตให้ตรวจงานและเปิดจอด้วย หากระบุ UID ปลายทางไม่ได้ เกมจะดูได้อย่างเดียว")
                })
                if (shell == ShellState.NEEDS_PERMISSION || shell == ShellState.DENIED) Button({
                    runCatching { Shizuku.requestPermission(701) }.onFailure { message = t("Restart Shizuku", "เปิด Shizuku ใหม่") }
                }) { Text(t("Request Shizuku access", "ขอสิทธิ์ Shizuku")) }
                OutlinedButton({
                    launch(activity.packageManager.getLaunchIntentForPackage("moe.shizuku.privileged.api")
                        ?: Intent(Intent.ACTION_VIEW, Uri.parse("https://shizuku.rikka.app/")))
                }) { Text(t("Open Shizuku or its guide", "เปิด Shizuku หรือคู่มือ")) }
                HorizontalDivider()
                Text("Root · SU", style = MaterialTheme.typography.titleMedium)
                Text(when (su.state) {
                    SuState.NOT_FOUND -> t("No visible SU. A hidden manager may still be present.", "ไม่พบ SU ที่มองเห็นได้ ตัวจัดการอาจถูกซ่อน")
                    SuState.UNREQUESTED -> t("Not requested", "ยังไม่ได้ขอสิทธิ์")
                    SuState.DENIED -> t("Denied. Review Wut in your SU manager.", "ถูกปฏิเสธ ตรวจสิทธิ์ Wut ในตัวจัดการ SU")
                    SuState.GRANTED -> t("Last check granted · UID 0", "ตรวจครั้งล่าสุดได้รับสิทธิ์ · UID 0")
                    SuState.UNVERIFIED -> t("No verified reply. Check the SU manager and try again.", "ยืนยันไม่ได้ ตรวจตัวจัดการ SU แล้วลองใหม่")
                })
                Text(t("Optional · Magisk, KernelSU or APatch with compatible su. Approve only on your own device.",
                    "ไม่บังคับ · ใช้ได้เมื่อ Magisk, KernelSU หรือ APatch รองรับ su อนุมัติเฉพาะเครื่องของคุณ"))
                OutlinedButton({
                    confirm = t("Ask your SU manager for root to verify UID and read GPU and zRAM once?",
                        "ขอ Root จากตัวจัดการ SU เพื่อตรวจ UID และอ่าน GPU กับ zRAM หนึ่งครั้งหรือไม่") to {
                        task(t("SU unavailable", "ใช้ SU ไม่ได้")) { su = withContext(Dispatchers.IO) { OwnerAccess.request() } }
                    }
                }, enabled = !busy) { Text(t("Check & request SU", "ตรวจและขอสิทธิ์ SU")) }
            }
            Section.DEVICES -> Column(Modifier.verticalScroll(rememberScrollState())) {
                Text(t("Play on another host", "เล่นบนโฮสต์อื่น"), style = MaterialTheme.typography.titleMedium)
                OutlinedButton({ address = true }, enabled = engine?.multiProfileSupported == true) { Text(t("Native host · HTTPS", "โฮสต์ Native · HTTPS")) }
                if (engine?.multiProfileSupported != true) Text(t("Update Android System WebView for separate Local tabs.",
                    "อัปเดต Android System WebView เพื่อใช้แท็บ Local แยกโปรไฟล์"))
                if (hosts != null) OutlinedButton(hosts) { Text(t("Play host apps", "เล่นแอปบนโฮสต์")) }
                OutlinedButton(cloud) { Text("Cloud Play") }
                HorizontalDivider()
                Text(t("Share this device", "แชร์เครื่องนี้"), style = MaterialTheme.typography.titleMedium)
                Text(t("Open each copy, then share the original and the other screens with the same paired device.",
                    "เปิดเกมแต่ละชุด แล้วเลือกแชร์จอต้นฉบับพร้อมจอชุดอื่นให้เครื่องที่จับคู่ไว้เครื่องเดียวกัน"))
                focused?.let { Text(it.app.label + " · #" + it.app.serial) }
                CloudHostSwitch(activity, th, textOnly = textOnly, native = panes.sortedBy { it !== focused },
                    requestedDevice = offerTo, onOfferShown = { offerTo = null })
            }
        }
    }
    if (address && engine != null) NativeAddress(engine, th, { address = false }, close)
    settings?.let { app ->
        val canCreate = app.nativeEligible && app.user == Process.myUserHandle() && Process.myUid() < 100000 &&
            (shell == ShellState.READY || su.state == SuState.GRANTED)
        GameOptions(app, groupOf(app), quality(app), th, canCreate, { settings = null },
            { settings = null; system(app) },
            { settings = null; clone = app },
            { launch(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${app.pkg}"))) }
        ) { name, q ->
            prefs.edit().putString("group/${app.key}", name.trim()).putInt("height/${app.key}", q.height)
                .putInt("fps/${app.key}", q.fps).apply()
            settings = null
            group = ""
            refresh++
        }
    }
    clone?.let { app ->
        val ready = shell == ShellState.READY || su.state == SuState.GRANTED
        var count by remember(app) { mutableIntStateOf(1) }
        var advanced by remember(app) { mutableStateOf(false) }
        AlertDialog(onDismissRequest = { clone = null }, title = { Text(t("Create another copy", "สร้างชุดเพิ่ม") + " · " + app.label) },
            text = { Column(Modifier.verticalScroll(rememberScrollState())) {
                Text(t("Each copy uses the original APK with separate Android data. Availability and concurrent use depend on your device.",
                    "แต่ละชุดใช้ APK เดิม แยกข้อมูลด้วย Android จำนวนชุดและการเปิดพร้อมกันขึ้นกับเครื่อง"))
                if (canProvision) {
                    Button({
                        workProfile(app)
                    }, Modifier.fillMaxWidth()) { Text(t("Create work copy · no root or ADB", "สร้างชุดในโปรไฟล์งาน · ไม่ใช้ Root หรือ ADB")) }
                }
                if (ready) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(t("New copies", "เพิ่มชุดใหม่"), Modifier.weight(1f))
                        OutlinedButton({ count-- }, enabled = count > 1) { Text("−") }
                        Text("  $count  ")
                        OutlinedButton({ count++ }, enabled = count < 16) { Text("+") }
                    }
                    Button({ clone = null; create(app, List(count) { ProfileKind.AUTO }) }, Modifier.fillMaxWidth()) {
                        Text(t("Clone × $count", "โคลน $count ชุด"))
                    }
                    Text(t("Uses Clone Profile first. If refused, tries a new Android user. Some phones require user switching.",
                        "ใช้โปรไฟล์โคลนก่อน หากระบบไม่รองรับจะลองผู้ใช้ใหม่ บางเครื่องต้องสลับผู้ใช้"))
                    if (count == 2) {
                        OutlinedButton({
                            clone = null
                            create(app, listOf(ProfileKind.CLONE, ProfileKind.WORK))
                        }, Modifier.fillMaxWidth()) { Text(t("One clone + one work profile", "โปรไฟล์โคลน 1 + โปรไฟล์งาน 1")) }
                        Text(t("Both stay in your profile group where supported. Check existing profiles first.",
                            "ทั้งคู่จะอยู่ในกลุ่มของผู้ใช้หลักบนเครื่องที่รองรับ ตรวจโปรไฟล์เดิมก่อนสร้าง"),
                            style = MaterialTheme.typography.bodySmall)
                    }
                    TextButton({ advanced = !advanced }) { Text(t("Choose method", "เลือกวิธีเอง")) }
                    if (advanced) for ((kind, label) in listOf(
                        ProfileKind.CLONE to t("Clone profile · supported ROMs", "โปรไฟล์โคลน · เฉพาะ ROM ที่รองรับ"),
                        ProfileKind.WORK to t("Work profile", "โปรไฟล์งาน"),
                        ProfileKind.USER to t("Secondary user · may need switching", "ผู้ใช้แยก · อาจต้องสลับผู้ใช้")
                    )) OutlinedButton({ clone = null; create(app, List(if (kind == ProfileKind.WORK) 1 else count) { kind }) }, Modifier.fillMaxWidth()) { Text(label) }
                    if (shell != ShellState.READY) Text(t("For private displays, connect Shizuku in ADB mode.",
                        "หากต้องการจอแยก ให้เชื่อม Shizuku โหมด ADB"))
                } else {
                    if (!canProvision) Text(t("Android does not offer a new work profile. Check if one exists or is restricted by the device administrator.",
                        "Android ไม่เปิดให้สร้างโปรไฟล์งานใหม่ ตรวจว่ามีอยู่แล้วหรือผู้ดูแลอุปกรณ์จำกัดไว้"))
                    Text(t("For more copies, allow Shizuku or SU, or add a user in Android Settings and install the same game there.",
                        "หากต้องการเพิ่มหลายชุด ให้อนุญาต Shizuku หรือ SU หรือเพิ่มผู้ใช้ในการตั้งค่า Android แล้วติดตั้งเกมเดิมในผู้ใช้นั้น"))
                    Button({ clone = null; section = Section.ACCESS }) { Text(t("Set up access", "ตั้งค่าสิทธิ์")) }
                }
            } }, confirmButton = { TextButton({ clone = null }) { Text(t("Cancel", "ยกเลิก")) } })
    }
    confirm?.let { (text, action) ->
        AlertDialog(onDismissRequest = { confirm = null }, text = { Text(text) },
            confirmButton = { Button({ confirm = null; action() }) { Text(t("Confirm", "ยืนยัน")) } },
            dismissButton = { TextButton({ confirm = null }) { Text(t("Cancel", "ยกเลิก")) } })
    }
}

@Composable
private fun DeviceStats(load: DeviceLoad?, su: SuCheck, th: Boolean) {
    fun t(en: String, thai: String) = if (th) thai else en
    val gpu = load?.usage?.gpuPercent ?: su.usage?.gpuPercent
    val zram = load?.usage?.zramBytes ?: su.usage?.zramBytes
    Text("CPU Wut ${load?.cpu ?: "—"}% · GPU ${gpu ?: "—"}% · zRAM ${zram?.div(1048576) ?: "—"} MiB\n" +
        t("Free RAM", "RAM ว่าง") + " ${load?.free ?: "—"}/${load?.total ?: "—"} MiB · " +
        t("Battery", "แบตเตอรี่") + " ${load?.temperature ?: "—"} °C", style = MaterialTheme.typography.bodySmall)
    if (su.usage != null) Text(t("Restricted GPU/zRAM values use the last SU check.",
        "ค่า GPU/zRAM ที่จำกัดสิทธิ์ใช้ผลตรวจ SU ล่าสุด"), style = MaterialTheme.typography.bodySmall)
    if (load?.pressure == true) Text(t("High load or temperature · reducing picture rate", "โหลดหรือความร้อนสูง · ลดอัตราภาพ"))
}

@Composable
private fun GameOptions(app: GameApp, group: String, quality: ScreenQuality, th: Boolean, canCreate: Boolean,
                        dismiss: () -> Unit, system: () -> Unit, create: () -> Unit, details: () -> Unit,
                        save: (String, ScreenQuality) -> Unit) {
    fun t(en: String, thai: String) = if (th) thai else en
    var name by remember(app) { mutableStateOf(group) }
    var editGroup by remember(app) { mutableStateOf(false) }
    var q by remember(app) { mutableStateOf(quality) }
    AlertDialog(onDismissRequest = dismiss, title = { Text("${app.label} · #${app.serial}") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                Text(app.pkg)
                // Some Android 8 dialogs focus their first editor on creation.
                // Only create the group editor after the owner selects it.
                if (editGroup) {
                    WutTextField(th, name, { name = it.take(40) }, label = { Text(t("Group", "กลุ่ม")) }, singleLine = true)
                } else TextButton({ editGroup = true }) {
                    Text(if (name.isBlank()) t("Set group", "กำหนดกลุ่ม") else t("Edit group · $name", "แก้ไขกลุ่ม · $name"))
                }
                if (app.nativeEligible) {
                    Text(t("Next Native display", "จอ Native ครั้งถัดไป") + " · ${q.width} × ${q.height}")
                    Row(Modifier.horizontalScroll(rememberScrollState())) {
                        for (n in listOf(360, 480, 720, 1080)) FilterChip(q.height == n, { q = q.copy(height = n) }, { Text("${n}p") })
                    }
                    Row(Modifier.horizontalScroll(rememberScrollState())) {
                        for (n in listOf(1, 5, 10, 15)) FilterChip(q.fps == n, { q = q.copy(fps = n) }, { Text("$n FPS") })
                    }
                    Text(t("Picture limits only. Other screens use up to 240p and 5 FPS.",
                        "จำกัดเฉพาะภาพรับชม จอที่ไม่ได้เลือกใช้สูงสุด 240p และ 5 FPS"), style = MaterialTheme.typography.bodySmall)
                }
                if (app.slot.isEmpty()) OutlinedButton(system, enabled = app.unlocked) { Text(t("Open via Android", "เปิดผ่าน Android")) }
                if (app.user == Process.myUserHandle()) {
                    TextButton(details) { Text(t("App info · permissions and stop", "ข้อมูลแอป · สิทธิ์และการหยุด")) }
                    if (app.nativeEligible) TextButton(create) {
                        Text(if (canCreate) t("Create another copy", "สร้างชุดเพิ่ม")
                            else t("Profile permissions", "สิทธิ์สร้างโปรไฟล์"))
                    }
                }
            }
        }, confirmButton = { Button({ save(name, q) }) { Text(t("Save", "บันทึก")) } },
        dismissButton = { TextButton(dismiss) { Text(t("Cancel", "ยกเลิก")) } })
}

@Composable
private fun GameDisplay(pane: NativePane, focused: Boolean, th: Boolean, busy: Boolean,
                        select: () -> Unit, remove: () -> Unit, stop: (Boolean) -> Unit, options: () -> Unit) {
    fun t(en: String, thai: String) = if (th) thai else en
    var menu by remember { mutableStateOf(false) }
    val border = if (focused) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline
    Column(Modifier.border(2.dp, border, MaterialTheme.shapes.medium).padding(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("${pane.app.label} · #${pane.app.serial}", Modifier.weight(1f).clickable(onClick = select),
                style = MaterialTheme.typography.labelLarge, maxLines = 2)
            Box {
                TextButton({ menu = true }) { Text("•••") }
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                    DropdownMenuItem({ Text(t("Settings", "ตั้งค่า")) }, { menu = false; options() })
                    DropdownMenuItem({ Text(if (pane.paused) t("Resume", "รับภาพต่อ") else t("Pause view", "พักภาพ")) },
                        { menu = false; pane.paused = !pane.paused })
                    DropdownMenuItem({ Text(t("Release screen", "คืนจอ")) }, { menu = false; remove() }, enabled = !busy)
                    DropdownMenuItem({ Text(t("Stop game", "หยุดเกม")) }, { menu = false; stop(false) }, enabled = !busy)
                    DropdownMenuItem({ Text(t("Restart game", "เริ่มเกมใหม่")) }, { menu = false; stop(true) }, enabled = !busy)
                }
            }
        }
        val frame = pane.bitmap
        val ratio = pane.quality.width.toFloat() / pane.quality.height
        Box(Modifier.fillMaxWidth().aspectRatio(ratio).background(Color.Black), contentAlignment = Alignment.Center) {
            if (frame == null || pane.paused) {
                Text(when {
                    pane.paused -> t("Paused", "พักภาพ")
                    pane.state == PaneState.LOST && pane.app.slot.isNotEmpty() -> t(
                        "Check Shizuku in ADB mode and unlock this user in Android. If private displays are unavailable, switch users in Android.",
                        "ตรวจ Shizuku โหมด ADB แล้วปลดล็อกผู้ใช้นี้ใน Android หากใช้จอส่วนตัวไม่ได้ให้สลับผู้ใช้ใน Android")
                    pane.state == PaneState.LOST -> t("Display unavailable. Check ADB access, profile lock and display support. Use Settings → Open via Android.",
                        "เปิดจอไม่ได้ ตรวจสิทธิ์ ADB การล็อกโปรไฟล์และการรองรับจอ หรือเลือกตั้งค่า → เปิดผ่าน Android")
                    pane.state == PaneState.ANR -> t("Not responding", "เกมไม่ตอบสนอง")
                    pane.state == PaneState.CRASH -> t("Game crashed", "เกมขัดข้อง")
                    pane.state == PaneState.HIDDEN && pane.app.slot.isNotEmpty() -> t(
                        "Unlock this profile. Android may require switching users to show this game.",
                        "ปลดล็อกโปรไฟล์นี้ บางเครื่องต้องสลับผู้ใช้ใน Android จึงจะแสดงเกมได้")
                    pane.state == PaneState.HIDDEN -> t("Unlock and keep only the selected app on this screen.", "ปลดล็อกและให้จอนี้แสดงเฉพาะแอปที่เลือก")
                    else -> t("Waiting for picture…", "กำลังรอภาพ…")
                }, Modifier.padding(8.dp), color = Color.White, style = MaterialTheme.typography.bodySmall)
            } else {
                val input = if (!focused || !pane.interactive) Modifier.clickable(onClick = select)
                    else Modifier.pointerInput(pane, pane.generation) {
                        val fingers = mutableMapOf<PointerId, Int>()
                        try {
                            awaitPointerEventScope {
                                while (true) {
                                    for (change in awaitPointerEvent().changes) {
                                        if (change.changedToDown()) {
                                            fingers[change.id] = (0..8).firstOrNull { it !in fingers.values } ?: continue
                                        }
                                        val id = fingers[change.id] ?: continue
                                        val kind = if (!change.pressed) "up" else if (!change.previousPressed) "down" else "move"
                                        pane.touch(kind, id, (change.position.x / size.width).coerceIn(0f, 1f),
                                            (change.position.y / size.height).coerceIn(0f, 1f))
                                        if (!change.pressed) fingers.remove(change.id)
                                        change.consume()
                                    }
                                }
                            }
                        } finally { pane.release() }
                    }
                Image(frame.asImageBitmap(), pane.app.label, Modifier.fillMaxSize().then(input))
            }
        }
        Text("${pane.fps} FPS · " + if (pane.interactive) t("Touch", "แตะได้") else t("View only", "ดูอย่างเดียว"),
            style = MaterialTheme.typography.labelSmall)
    }
}
