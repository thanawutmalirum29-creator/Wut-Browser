@file:OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
package dev.wut.browser.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.wut.browser.core.*
import dev.wut.browser.engine.BrowserEngine

@Composable
internal fun AddressBar(engine: BrowserEngine, th: Boolean, busy: Boolean,
                        onCommand: (RoomCommand, Boolean) -> Unit, onFocusPanes: () -> Unit,
                        onMenu: () -> Unit, onGaming: () -> Unit, onSplit: () -> Unit) {
    fun t(en: String, thai: String) = if (th) thai else en
    val tab = engine.tab(engine.selectedId)
    val visible = engine.visibleIds
    val multi = visible.size > 1
    fun game(id: String?) = RoomControls.allowed(engine.tab(id)?.url) && id != null && !engine.isPopup(id)
    val local = game(tab?.id)
    val any = visible.any { game(it) }
    val focus = LocalFocusManager.current
    val url = tab?.url?.takeUnless { it == BLANK_PAGE }.orEmpty()
    var address by remember(tab?.id, url) { mutableStateOf(url) }
    var editing by remember(tab?.id, url) { mutableStateOf(false) }
    val requester = remember { FocusRequester() }
    val compact = remember(url) { UrlPolicy.origin(url)?.removePrefix("https://") }
    fun send(command: RoomCommand, all: Boolean) {
        focus.clearFocus()
        onCommand(command, all)
    }
    Column(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface)) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            if (!editing) {
                IconButton({ tab?.let { engine.back(it.id) } }, enabled = tab != null, modifier = Modifier.size(44.dp)) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, t("Back","ย้อนกลับ"), Modifier.size(21.dp))
                }
                IconButton({ tab?.let { engine.forward(it.id) } }, enabled = tab != null, modifier = Modifier.size(44.dp)) {
                    Icon(Icons.AutoMirrored.Filled.ArrowForward, t("Forward","ถัดไป"), Modifier.size(21.dp))
                }
            }
            val secure = tab?.cloud == null && compact != null && tab?.error == null && tab?.progress == 100
            Icon(if (secure) Icons.Default.Lock else Icons.Default.Public,
                if (secure) "HTTPS" else t("Website status","สถานะเว็บไซต์"), Modifier.size(15.dp),
                tint = if (secure) MaterialTheme.colorScheme.secondary else MaterialTheme.colorScheme.onSurfaceVariant)
            if (!editing && compact != null) {
                Box(Modifier.weight(1f).height(46.dp).clickable(onClickLabel = t("Edit full URL", "แก้ไขลิงก์เต็ม")) {
                    address = url
                    editing = true
                }.padding(horizontal = 9.dp), contentAlignment = Alignment.CenterStart) {
                    Text(compact, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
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
            }
        }
        Row(Modifier.fillMaxWidth().height(48.dp).padding(horizontal = 2.dp), verticalAlignment = Alignment.CenterVertically) {
            @Composable fun icon(symbol: ImageVector, title: String, enabled: Boolean = true,
                                 hold: (() -> Unit)? = null, primary: Boolean = false, click: () -> Unit) {
                val selected = primary && enabled
                Box(Modifier.weight(1f).fillMaxHeight().clip(RoundedCornerShape(14.dp))
                    .combinedClickable(enabled = enabled, role = Role.Button, onClick = click, onLongClick = hold,
                        onLongClickLabel = if (hold == null) null else t("Join all visible invitations","รับคำเชิญทุกจอที่แสดง")),
                    contentAlignment = Alignment.Center) {
                    val color = MaterialTheme.colorScheme
                    val shape = Modifier.size(38.dp,34.dp).clip(RoundedCornerShape(12.dp))
                    Box(if (selected) shape.background(color.primary) else shape, contentAlignment = Alignment.Center) {
                        Icon(symbol, title, Modifier.size(22.dp), tint = when {
                            selected -> color.onPrimary
                            enabled -> color.onSurface
                            else -> color.onSurface.copy(alpha = .36f)
                        })
                    }
                }
            }
            icon(Icons.Default.MarkEmailUnread, t("Join invitation","รับคำเชิญ"), !busy && any,
                hold = if (multi) ({ send(RoomCommand.INVITE, true) }) else null) { send(RoomCommand.INVITE, false) }
            icon(Icons.Default.PlayArrow, t("Start game","เริ่มเกม"), !busy && local, primary = true) {
                send(RoomCommand.START, false)
            }
            if (multi) icon(Icons.Default.FastForward, t("Start games on visible panes","เริ่มเกมทุกจอที่พร้อม"),
                !busy && any) { send(RoomCommand.START, true) }
            icon(Icons.Default.Shield, t("Enlarge panes for manual taps","ขยายทีละจอเพื่อแตะด้วยตัวเอง"),
                !busy && tab != null) { focus.clearFocus(); onFocusPanes() }
            icon(Icons.Default.VerticalSplit, t("Split","แบ่งจอ"), click = onSplit)
            icon(Icons.Default.Fullscreen, t("Gaming mode","โหมดเกม"), click = onGaming)
            icon(Icons.Default.Menu, t("Menu","เมนู"), click = onMenu)
        }
        // Keep the viewport fixed while a request is reading the page.
        Box(Modifier.fillMaxWidth().height(2.dp)) {
            if (busy) LinearProgressIndicator(Modifier.fillMaxSize())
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
