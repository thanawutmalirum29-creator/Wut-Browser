package dev.wut.browser.ui

import android.graphics.Bitmap
import androidx.compose.foundation.Image
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import dev.wut.browser.engine.CloudMachine
import dev.wut.browser.engine.DirectHosts
import dev.wut.browser.host.HostRejection
import dev.wut.browser.host.PeerWire
import dev.wut.browser.runtime.RemoteInput
import dev.wut.browser.runtime.decodeSnapshot
import kotlinx.coroutines.*
import org.json.JSONObject

internal data class SharedScreen(val id: String, val label: String)
internal fun sharedScreens(reply: JSONObject): List<SharedScreen> {
    val items = reply.getJSONArray("screens")
    return List(items.length()) { i ->
        val row = items.getJSONObject(i)
        val key = row.getString("id").also { require(PeerWire.hex.matches(it)) }
        SharedScreen(key,row.getString("label").take(192))
    }.distinctBy { it.id }
}

private data class Picture(val image: Bitmap, val ticket: String)

/** No BrowserTab, profile, game URL, open or close RPC on this route. */
@Composable
internal fun GameScreenReceiver(direct: DirectHosts, host: CloudMachine, th: Boolean) {
    fun t(en: String, thai: String) = if (th) thai else en
    var show by remember { mutableStateOf(false) }
    OutlinedButton({ show = true }, Modifier.fillMaxWidth()) {
        Text(t("Receive existing game screens", "รับจอเกมเดิมจากโฮสต์"))
    }
    if (!show) return
    var running by remember { mutableStateOf(true) }
    var retry by remember { mutableIntStateOf(0) }
    var screens by remember { mutableStateOf(emptyList<SharedScreen>()) }
    var control by remember { mutableStateOf(false) }
    var focus by remember { mutableStateOf<String?>(null) }
    val frames = remember { mutableStateMapOf<String,Picture>() }
    var problem by remember { mutableStateOf("") }
    var pressing by remember { mutableStateOf(false) }
    var ticket by remember { mutableStateOf("") }
    var addition by remember { mutableStateOf("") }
    var requesting by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { running = false; frames.clear() }
    LifecycleEventEffect(Lifecycle.Event.ON_START) { running = true }
    val unavailable = t("Check sharing on the host and retry.", "ตรวจสิทธิ์แชร์จอที่โฮสต์แล้วลองอีกครั้ง")
    LaunchedEffect(retry,running) {
        if (!running) return@LaunchedEffect
        problem = ""
        var backoff = 800L
        while (isActive) {
            try {
                val reply = direct.gameScreens(host,"list",JSONObject())
                val offered = sharedScreens(reply)
                check(offered.isNotEmpty())
                // The same host may append a screen after approving a request.
                // Never silently replace an existing offer, even on reconnect.
                if (screens.map { it.id } != offered.take(screens.size).map { it.id }) {
                    throw HostRejection("gone")
                }
                screens = offered
                control = reply.optBoolean("control")
                val change = reply.optJSONObject("addition")
                ticket = change?.optString("ticket").orEmpty()
                addition = change?.optString("status").orEmpty()
                problem = ""
                val started = android.os.SystemClock.elapsedRealtime()
                do {
                    for (item in offered) {
                        if (focus != null && item.id != focus) continue
                        val args = JSONObject().put("screen",item.id)
                            .put("edge", if (focus == null && offered.size > 1) 400 else 900)
                        try {
                            val result = direct.gameScreens(host,"frame",args)
                            val bitmap = withContext(Dispatchers.Default) { decodeSnapshot(result.getString("image")) }
                            frames[item.id] = Picture(bitmap, result.getString("frame"))
                            backoff = 800L
                        } catch (e: HostRejection) {
                            if (e.code != "gone") throw e
                            frames.remove(item.id)
                        }
                    }
                    delay(180)
                } while (isActive && android.os.SystemClock.elapsedRealtime() - started < 2000)
            } catch (cancelled: CancellationException) { throw cancelled }
            catch (_: HostRejection) {
                frames.clear()
                problem = unavailable
                break
            } catch (_: Exception) {
                frames.clear()
                problem = t("Reconnecting to the same host…","กำลังเชื่อมต่อโฮสต์เดิม…")
                delay(backoff)
                backoff = (backoff * 2).coerceAtMost(12000L)
            }
        }
    }
    Dialog(onDismissRequest = { if (focus == null) show = false else focus = null },
        properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(Modifier.fillMaxSize()) {
            Column(Modifier.safeDrawingPadding()) {
                Row(Modifier.fillMaxWidth(),verticalAlignment = Alignment.CenterVertically) {
                    Text(host.target.name + if (control) t(" · Tap"," · แตะได้") else t(" · View"," · ดูอย่างเดียว"),
                        Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (control && problem.isEmpty() && ticket.isNotEmpty()) {
                        TextButton({
                            val key = ticket
                            requesting = true
                            scope.launch {
                                try {
                                    val result = direct.gameScreens(host,"request",JSONObject().put("ticket",key))
                                    addition = result.getString("status")
                                    ticket = ""
                                } catch (e: CancellationException) { throw e }
                                catch (_: Exception) { addition = "uncertain" }
                                finally { requesting = false }
                            }
                        },enabled = !requesting) { Text(t("Request +1","ขอจอเพิ่ม")) }
                    }
                    if (focus != null) TextButton({ focus = null }) { Text(t("Grid","ผังจอ")) }
                    TextButton({ show = false }) { Text(t("Disconnect","ตัดการเชื่อมต่อ")) }
                }
                val notice = when (addition) {
                    "waiting" -> t("Waiting for host approval","ส่งคำขอแล้ว รอโฮสต์อนุมัติ")
                    "opening" -> t("Opening on the host…","โฮสต์กำลังเปิดจอเพิ่ม…")
                    "added" -> t("Host added a screen","โฮสต์เพิ่มจอแล้ว")
                    "declined" -> t("Declined or expired","โฮสต์ปฏิเสธหรือคำขอหมดเวลา")
                    "unavailable" -> t("Check the host before trying again","เพิ่มไม่ได้ ตรวจจอที่โฮสต์ก่อนลองอีกครั้ง")
                    "uncertain" -> t("Checking request status","กำลังตรวจสถานะคำขอ")
                    else -> ""
                }
                if (notice.isNotEmpty()) Text(notice)
                if (problem.isNotEmpty()) {
                    Text(problem)
                    TextButton({ screens = emptyList(); focus = null; frames.clear(); retry++ }) { Text(t("Retry","ลองใหม่")) }
                } else if (screens.isEmpty()) LinearProgressIndicator(Modifier.fillMaxWidth())
                if (screens.isNotEmpty()) {
                    var ratio by remember { mutableFloatStateOf(.5f) }
                    var rows by remember { mutableFloatStateOf(.5f) }
                    PaneGrid(screens.map { it.id },focus,ratio,rows,{ratio=it},{rows=it}) { id ->
                        val label = screens.first { it.id == id }.label
                        Column(Modifier.fillMaxSize()) {
                            TextButton({ focus = if (focus == id) null else id },
                                Modifier.fillMaxWidth().height(36.dp), contentPadding = PaddingValues(2.dp)) {
                                Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            val picture = frames[id]
                            if (picture == null) Text(t("Waiting for host…","รอภาพจากโฮสต์…"))
                            else {
                                val current by rememberUpdatedState(picture)
                                Image(picture.image.asImageBitmap(),label,Modifier.fillMaxSize()
                                    .pointerInput(id, control) {
                                        if (control) detectTapGestures { touch ->
                                            if (pressing) return@detectTapGestures
                                            val shown = current
                                            val point = RemoteInput.pointer("tap",touch.x,touch.y,
                                                size.width,size.height,shown.image.width,shown.image.height)
                                                ?: return@detectTapGestures
                                            val args = JSONObject().put("screen",id).put("frame",shown.ticket)
                                                .put("x",point.getDouble("x")).put("y",point.getDouble("y"))
                                            pressing = true
                                            scope.launch {
                                                try { direct.gameScreens(host,"tap",args) }
                                                catch (e: CancellationException) { throw e }
                                                catch (_: Exception) { frames.remove(id) }
                                                finally { pressing = false }
                                            }
                                        }
                                    })
                            }
                        }
                    }
                }
            }
        }
    }
}
