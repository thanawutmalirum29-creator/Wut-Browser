package dev.wut.browser.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.border
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.wut.browser.core.*
import dev.wut.browser.engine.BrowserEngine
import dev.wut.browser.engine.RoomDispatch
import dev.wut.browser.engine.RoomInspection
import kotlin.math.roundToInt

@Composable
internal fun AddressBar(engine: BrowserEngine, th: Boolean, settings: () -> Unit) {
    fun t(en: String, thai: String) = if (th) thai else en
    val tab = engine.tab(engine.selectedId)
    val focus = LocalFocusManager.current
    val url = tab?.url?.takeUnless { it == BLANK_PAGE }.orEmpty()
    var address by remember(tab?.id, url) { mutableStateOf(url) }
    var editing by remember(tab?.id, url) { mutableStateOf(false) }
    val requester = remember { FocusRequester() }
    val compact = remember(url) { UrlPolicy.origin(url)?.removePrefix("https://") }
    Row(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface).padding(horizontal = 4.dp),
        verticalAlignment = Alignment.CenterVertically) {
        if (!editing) {
            IconButton({ tab?.let { engine.back(it.id) } }, enabled = tab != null, modifier = Modifier.size(44.dp)) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, t("Back","ย้อนกลับ"), Modifier.size(21.dp))
            }
            IconButton({ tab?.let { engine.forward(it.id) } }, enabled = tab != null, modifier = Modifier.size(44.dp)) {
                Icon(Icons.AutoMirrored.Filled.ArrowForward, t("Forward","ถัดไป"), Modifier.size(21.dp))
            }
        }
        val colors = MaterialTheme.colorScheme
        Row(Modifier.weight(1f).padding(vertical = 3.dp).clip(RoundedCornerShape(12.dp))
            .background(colors.background).border(1.dp, if (editing) colors.primary else colors.outlineVariant, RoundedCornerShape(12.dp))
            .padding(start = 9.dp), verticalAlignment = Alignment.CenterVertically) {
            val secure = tab?.cloud == null && compact != null && tab?.error == null && tab?.progress == 100
            Icon(if (secure) Icons.Default.Lock else Icons.Default.Public,
                if (secure) "HTTPS" else t("Website status","สถานะเว็บไซต์"), Modifier.size(15.dp),
                tint = if (secure) MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.onSurfaceVariant)
            if (!editing && compact != null) {
                Box(Modifier.weight(1f).height(42.dp).clickable(onClickLabel = t("Edit full URL", "แก้ไขลิงก์เต็ม")) {
                    address = url
                    editing = true
                }.padding(horizontal = 9.dp), contentAlignment = Alignment.CenterStart) {
                    Text(compact, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            } else key(tab?.id, url) {
                var hadFocus by remember { mutableStateOf(false) }
                WutTextField(th, address, { address = it }, modifier = Modifier.weight(1f).heightIn(min = 48.dp)
                    .focusRequester(requester).onFocusChanged {
                        if (it.hasFocus) hadFocus = true
                        else if (hadFocus) editing = false
                    }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go),
                    onGo = {
                        if (tab == null) engine.addTab(address) else engine.navigate(tab.id, address)
                        focus.clearFocus()
                        editing = false
                    })
                LaunchedEffect(editing) { if (editing) requester.requestFocus() }
            }
        }
        if (editing) {
            IconButton({ focus.clearFocus(); editing = false }, Modifier.size(44.dp)) {
                Icon(Icons.Default.Close, t("Cancel", "ยกเลิก"), Modifier.size(20.dp))
            }
        } else {
            if (tab?.cloud != null) IconButton({ engine.cloudKeyboard(tab.id) }, Modifier.size(40.dp)) {
                Icon(Icons.Default.Keyboard, t("Wut keyboard", "แป้นพิมพ์ Wut"), Modifier.size(20.dp))
            }
            IconButton({ tab?.let { engine.reload(it.id) } }, enabled = tab != null, modifier = Modifier.size(44.dp)) {
                Icon(Icons.Default.Refresh, t("Reload","โหลดใหม่"), Modifier.size(20.dp))
            }
            IconButton(settings, Modifier.size(44.dp)) {
                Icon(Icons.Default.Settings, t("Settings & updates","ตั้งค่าและอัปเดต"),
                    Modifier.size(22.dp), tint = MaterialTheme.colorScheme.primary)
            }
        }
    }
}

@Composable
internal fun PaneFocusBar(ids: List<String>, current: String, th: Boolean,
                          move: (String) -> Unit, close: () -> Unit) {
    val index = ids.indexOf(current)
    if (index < 0) return
    Row(Modifier.fillMaxWidth().height(52.dp).background(MaterialTheme.colorScheme.surface),
        horizontalArrangement = Arrangement.SpaceEvenly, verticalAlignment = Alignment.CenterVertically) {
        IconButton({ move(ids[index - 1]) }, enabled = index > 0) {
            Icon(Icons.AutoMirrored.Filled.ArrowBack, if (th) "จอก่อนหน้า" else "Previous pane")
        }
        Icon(Icons.Default.Shield, if (th) "แตะยืนยันด้วยตนเอง" else "Manual verification",
            tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(19.dp))
        Text("${index + 1} / ${ids.size}", fontWeight = FontWeight.SemiBold)
        IconButton({ move(ids[index + 1]) }, enabled = index < ids.lastIndex) {
            Icon(Icons.AutoMirrored.Filled.ArrowForward, if (th) "จอถัดไป" else "Next pane")
        }
        IconButton(close) {
            Icon(Icons.Default.Close, if (th) "กลับสู่ชุดจอเดิม" else "Restore layout")
        }
    }
}

internal fun RoomCommand.label(th: Boolean): String = when (this) {
    RoomCommand.INVITE -> if (th) "รับคำเชิญ" else "Accept invitation"
    RoomCommand.START -> if (th) "เริ่มเกม" else "Start game"
    RoomCommand.CONTINUE -> if (th) "ดำเนินการต่อ" else "Continue"
    RoomCommand.REPLAY -> if (th) "เล่นกับเพื่อนอีกครั้ง" else "Play with friends again"
}

internal fun RoomDispatch.summary(command: RoomCommand, th: Boolean): String {
    fun t(en: String, thai: String) = if (th) thai else en
    val checked = total - unavailable
    val invite = command == RoomCommand.INVITE
    val button = if (invite) t("Join", "เข้าร่วม") else command.label(th)
    return listOfNotNull(
        t("Checked $checked/$total game tabs", "ตรวจแล้ว $checked/$total แท็บเกม"),
        when {
            sent > 0 -> t("Tapped “$button” in $sent", "แตะ “$button” $sent จอ")
            awaitingJoin > 0 || checked == 0 -> null
            invite -> t("Couldn’t confirm the invitation. Open the pink envelope and retry.",
                "ยังยืนยันคำเชิญไม่ได้ ลองเปิดซองชมพูแล้วกด “รับคำเชิญ” อีกครั้ง")
            else -> t("No “$button” button found", "ไม่พบปุ่ม “$button”")
        },
        if (awaitingJoin > 0) t("Envelope only in $awaitingJoin", "แตะได้เฉพาะซอง $awaitingJoin จอ") else null,
        if (unavailable > 0) t("$unavailable unavailable", "ยังไม่พร้อม $unavailable จอ") else null,
    ).joinToString(" · ")
}

@Composable
internal fun RoomBall(th: Boolean, deckHeight: Int, headers: Collection<Rect> = emptyList(), open: () -> Unit) {
    val context = LocalContext.current
    // Keep the older fullscreen tab switcher's position independent.
    val prefs = remember(context) { context.getSharedPreferences("wut-overlay", 0) }
    var x by remember { mutableFloatStateOf(prefs.getFloat("room-x", .97f)) }
    var y by remember { mutableFloatStateOf(prefs.getFloat("room-y", .28f)) }
    val density = LocalDensity.current
    val size = 50.dp
    var top by remember { mutableFloatStateOf(0f) }
    BoxWithConstraints(Modifier.fillMaxSize().safeDrawingPadding().padding(6.dp)
        .onGloballyPositioned { top = it.boundsInRoot().top }) {
        val width = with(density) { (maxWidth - size).toPx() }.coerceAtLeast(0f)
        val height = (with(density) { (maxHeight - size).toPx() } - deckHeight).coerceAtLeast(0f)
        Surface(
            modifier = Modifier.absoluteOffset {
                // Avoid covering swap/expand controls, without overwriting the saved drag position.
                val preferred = y * height
                val button = size.toPx()
                val gap = 4.dp.toPx()
                val options = listOf(preferred) + headers.flatMap { listOf(it.top - top - button - gap, it.bottom - top + gap) }
                val safe = options.filter { pos -> pos in 0f..height && headers.none {
                    top + pos < it.bottom && top + pos + button > it.top
                } }.minByOrNull { kotlin.math.abs(it - preferred) } ?: preferred
                IntOffset((x * width).roundToInt(), safe.roundToInt())
            }
                .size(size).pointerInput(width, height) {
                    detectDragGestures(onDragEnd = {
                        prefs.edit().putFloat("room-x", x).putFloat("room-y", y).apply()
                    }) { change, delta ->
                        change.consume()
                        if (width > 0) x = (x + delta.x / width).coerceIn(0f, 1f)
                        if (height > 0) y = (y + delta.y / height).coerceIn(0f, 1f)
                    }
                },
            shape = RoundedCornerShape(16.dp), color = MaterialTheme.colorScheme.primary,
            border = BorderStroke(2.dp, MaterialTheme.colorScheme.onPrimary), shadowElevation = 5.dp
        ) {
            Box(Modifier.fillMaxSize().clickable(role = Role.Button, onClick = open),
                contentAlignment = Alignment.Center) {
                Icon(Icons.Default.GridView, if (th) "คำสั่งด่วน ลากเพื่อย้าย" else "Quick actions, drag to move")
            }
        }
    }
}

/** One overlay in the existing window. Opening it never remeasures the game or steals window focus. */
@Composable
internal fun RoomPanel(th: Boolean, panes: Int, gameTabs: Int, full: Boolean,
                       dismiss: () -> Unit, command: (RoomCommand) -> Unit, focusPanes: () -> Unit,
                       split: () -> Unit, fullscreen: () -> Unit, menu: () -> Unit, settings: () -> Unit,
                       challenge: Boolean?, changeChallenge: (Boolean) -> Unit,
                       screenSize: (() -> Unit)? = null, hostApps: (() -> Unit)? = null,
                       checkScreens: () -> Unit = {}, lastResults: (() -> Unit)? = null) {
    fun t(en: String, thai: String) = if (th) thai else en
    val colors = MaterialTheme.colorScheme
    val close = t("Close quick actions", "ปิดคำสั่งด่วน")
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = .42f))
            .clickable(onClickLabel = close, onClick = dismiss))
        Surface(Modifier.safeDrawingPadding().padding(12.dp).widthIn(max = 580.dp).fillMaxWidth(),
            shape = RoundedCornerShape(20.dp), border = BorderStroke(1.dp, colors.outlineVariant), shadowElevation = 8.dp) {
            Column(Modifier.padding(12.dp).verticalScroll(rememberScrollState())) {
                Row(Modifier.fillMaxWidth().padding(start = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(t("Quick actions", "คำสั่งด่วน"), style = MaterialTheme.typography.titleLarge,
                            fontWeight = FontWeight.Bold)
                    }
                    Text("$panes " + t("screens","จอ"), color = colors.primary, fontWeight = FontWeight.Bold)
                    IconButton(dismiss) { Icon(Icons.Default.Close, close) }
                }
                Spacer(Modifier.height(8.dp))
                @Composable fun action(icon: ImageVector, title: String, enabled: Boolean = true,
                                      closeOnClick: Boolean = true, run: () -> Unit) {
                    Row(Modifier.fillMaxWidth().heightIn(min = 50.dp).clip(RoundedCornerShape(14.dp))
                        .clickable(enabled = enabled, role = Role.Button) { if (closeOnClick) dismiss(); run() }
                        .padding(horizontal = 10.dp, vertical = 5.dp), verticalAlignment = Alignment.CenterVertically) {
                        val alpha = if (enabled) 1f else .38f
                        val tint = colors.primary
                        Box(Modifier.size(36.dp).background(tint.copy(alpha = .12f * alpha), RoundedCornerShape(11.dp)),
                            contentAlignment = Alignment.Center) {
                            Icon(icon, null, Modifier.size(22.dp), tint = tint.copy(alpha = alpha))
                        }
                        Spacer(Modifier.width(14.dp))
                        Text(title, style = MaterialTheme.typography.bodyLarge, color = colors.onSurface.copy(alpha = alpha))
                    }
                }
                Surface(shape = RoundedCornerShape(14.dp), color = colors.background, border = BorderStroke(1.dp, colors.outlineVariant)) {
                    Column(Modifier.padding(start = 14.dp, end = 14.dp, bottom = 12.dp)) {
                        AdBlocking(th, compact = true)
                    }
                }
                Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    val button = Modifier.weight(1f).heightIn(min = 48.dp)
                    FilledTonalButton({ dismiss(); settings() }, button, contentPadding = PaddingValues(8.dp)) {
                        Icon(Icons.Default.Settings, null, Modifier.size(20.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(t("Settings", "ตั้งค่า"))
                    }
                    FilledTonalButton({ dismiss(); menu() }, button, contentPadding = PaddingValues(8.dp)) {
                        Icon(Icons.Default.Menu, null, Modifier.size(20.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(t("Menu", "เมนู"))
                    }
                }
                @Composable fun heading(label: String) {
                    Text(label, Modifier.padding(start = 10.dp, top = 16.dp, bottom = 4.dp),
                        style = MaterialTheme.typography.labelLarge, color = colors.primary)
                }
                if (challenge != null) {
                    var confirming by remember(challenge) { mutableStateOf(false) }
                    val label = if (challenge) t("Allow Cloudflare again", "อนุญาต Cloudflare อีกครั้ง")
                        else t("Try blocking Cloudflare", "ลองบล็อก Cloudflare")
                    action(Icons.Default.Block, label, closeOnClick = false) { confirming = true }
                    if (confirming) AlertDialog(onDismissRequest = { confirming = false },
                        title = { Text(label) },
                        text = { Text(t("Reload this tab? Blocking the verification widget can prevent sign-in. It cannot verify you. Allow it again here to undo.",
                            "จะโหลดแท็บนี้ใหม่ การบล็อกตัวตรวจสอบอาจทำให้ล็อกอินไม่ได้และไม่ช่วยให้ผ่านการยืนยัน ปิดกลับได้ที่ปุ่มเดิม")) },
                        confirmButton = { TextButton({ dismiss(); changeChallenge(!challenge) }) { Text(t("Reload this tab", "โหลดแท็บนี้ใหม่")) } },
                        dismissButton = { TextButton({ confirming = false }) { Text(t("Cancel", "ยกเลิก")) } })
                }
                heading(t("Game buttons · All game tabs ($gameTabs)", "ปุ่มเกม · ทุกแท็บเกม ($gameTabs)"))
                RoomCommand.entries.chunked(2).forEach { pair ->
                    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        pair.forEach { item ->
                            val icon = when (item) {
                                RoomCommand.INVITE -> Icons.Default.MarkEmailUnread
                                RoomCommand.START -> Icons.Default.PlayArrow
                                RoomCommand.CONTINUE -> Icons.Default.SkipNext
                                RoomCommand.REPLAY -> Icons.Default.Replay
                            }
                            val strong = item == RoomCommand.START
                            Button(onClick = { dismiss(); command(item) }, enabled = gameTabs > 0,
                                modifier = Modifier.weight(1f).heightIn(min = 60.dp), shape = RoundedCornerShape(12.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = if (strong) colors.primary else colors.surfaceVariant,
                                    contentColor = if (strong) colors.onPrimary else colors.onSurface),
                                contentPadding = PaddingValues(8.dp)) {
                                Icon(icon, null, Modifier.size(20.dp))
                                Spacer(Modifier.width(6.dp))
                                Text(item.label(th), fontSize = 14.sp)
                            }
                        }
                    }
                }
                if (lastResults != null) action(Icons.AutoMirrored.Filled.List,
                    t("Last command results", "ผลคำสั่งล่าสุด"), run = lastResults)
                heading(t("Screens & display", "จัดการหน้าจอ"))
                action(Icons.Default.VerticalSplit, t("Split view", "แบ่งหน้าจอ"), run = split)
                action(if (full) Icons.Default.CloseFullscreen else Icons.Default.Fullscreen,
                    if (full) t("Exit full screen", "ออกจากเต็มจอ") else t("Gaming mode", "โหมดเกม"), run = fullscreen)
                action(Icons.Default.Shield, t("Cloudflare · Enlarge to tap", "Cloudflare · ขยายเพื่อแตะเอง"),
                    panes > 0, run = focusPanes)
                action(Icons.Default.MonitorHeart, t("Check game screens", "ตรวจสุขภาพจอเกม"),
                    gameTabs > 0, run = checkScreens)
                if (screenSize != null) action(Icons.Default.AspectRatio, t("Change screen size", "เปลี่ยนขนาดจอ"), panes > 0, run = screenSize)
                if (hostApps != null) action(Icons.Default.SportsEsports, t("Play host apps", "เล่นแอปบนโฮสต์"), run = hostApps)
            }
        }
    }
}

internal fun RoomInspection.description(th: Boolean): String {
    fun t(en: String, thai: String) = if (th) thai else en
    val press = when {
        !inspected -> t("Not ready", "ยังไม่พร้อม")
        tapped == RoomTarget.ENVELOPE -> t("Opened envelope only", "แตะได้เฉพาะซอง")
        tapped != null -> t("Tap sent", "ส่งการแตะแล้ว")
        manual -> return t("Verify manually", "ต้องยืนยันด้วยตัวเอง")
        else -> t("Button not found", "ไม่พบปุ่ม")
    }
    return when {
        manual -> press + t(" · Verify manually", " · ต้องยืนยันด้วยตัวเอง")
        next == RoomTarget.REPLAY -> press + t(" · Replay button visible", " · พบปุ่มเล่นอีกครั้ง")
        next == RoomTarget.START -> press + t(" · Start button visible", " · พบปุ่มเริ่มเกม")
        else -> press
    }
}

@Composable
internal fun RoomResults(engine: BrowserEngine, th: Boolean, command: RoomCommand,
                         result: RoomDispatch, close: () -> Unit) {
    AlertDialog(onDismissRequest = close, title = { Text(command.label(th)) }, text = {
        LazyColumn(Modifier.fillMaxWidth().heightIn(max = 420.dp)) {
            item { Text(result.summary(command, th), modifier = Modifier.padding(bottom = 12.dp)) }
            items(result.details.keys.toList(), key = { it }) { id ->
                val tab = engine.tab(id)
                val name = engine.profiles.firstOrNull { it.id == tab?.profileId }?.name
                    ?: tab?.displayTitle ?: if (th) "ปิดแท็บแล้ว" else "Closed tab"
                Text(name, style = MaterialTheme.typography.titleSmall)
                Text(result.details.getValue(id).description(th))
                HorizontalDivider(Modifier.padding(vertical = 8.dp))
            }
        }
    }, confirmButton = { TextButton(close) { Text(if (th) "ปิด" else "Close") } })
}
