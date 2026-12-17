package dev.wut.browser.engine

import dev.wut.browser.host.HostRejection
import java.io.IOException

internal enum class DirectIssue(val en: String, val th: String) {
    INVALID("Cannot read QR. Use a clear WUT1 or WUT2 image or paste the code.", "อ่าน QR ไม่สำเร็จ ใช้ภาพ WUT1 หรือ WUT2 ที่ชัดเจน หรือวางรหัส"),
    CAMERA("Camera unavailable. Choose an image or paste the code.", "เปิดกล้องไม่ได้ เลือกรูปหรือวางรหัสแทน"),
    EXPIRED("QR expired. Check automatic time and request a new code.", "QR หมดอายุ ตรวจเวลาอัตโนมัติแล้วขอรหัสใหม่"),
    CLOCK("Clocks differ. Enable automatic time on both devices.", "เวลาสองเครื่องไม่ตรงกัน เปิดเวลาอัตโนมัติทั้งสองเครื่อง"),
    UNVERIFIED("No authenticated reply. QR may be used or replaced, or the reply was lost. Check saved hosts first.",
        "ไม่ได้รับคำตอบที่ยืนยันได้ QR อาจถูกใช้แล้ว ถูกสร้างใหม่ หรือคำตอบสูญหาย ตรวจเครื่องที่บันทึกไว้ก่อน"),
    DENIED("Authentication failed. Check device access on the host.", "ยืนยันสิทธิ์ไม่สำเร็จ ตรวจสิทธิ์อุปกรณ์ที่โฮสต์"),
    WSS("Check WebSocket (WSS) access.", "ตรวจว่าเครือข่ายอนุญาต WebSocket (WSS)"),
    GUEST_FULL("Both isolated tabs have been used. Return to an existing tab. A new QR cannot add another.",
        "ใช้ครบ 2 แท็บในรอบนี้แล้ว ให้กลับไปแท็บเดิม สแกน QR ใหม่จะไม่เพิ่มแท็บ"),
    RATE("Host busy. Try again later.", "โฮสต์ไม่ว่าง โปรดลองอีกครั้งภายหลัง"),
    STORAGE("Cannot read or save pairing data.", "อ่านหรือบันทึกข้อมูลจับคู่ไม่ได้"),
    OFFLINE("Cannot contact host. Check its connection.", "ติดต่อโฮสต์ไม่ได้ ตรวจเครือข่ายของโฮสต์"),
    NO_ROUTE("Cannot reach host IP. No relay available. Check Wi-Fi or hotspot isolation. NAT/CGNAT may block incoming traffic.",
        "ติดต่อ IP โฮสต์ไม่ได้ ไม่มี Relay ที่พร้อมใช้งาน ตรวจว่า Wi-Fi หรือฮอตสปอตปิดกั้นการเชื่อมต่อระหว่างเครื่องหรือไม่ ข้ามเครือข่ายอาจติด NAT/CGNAT"),
    NO_RELAY("Direct route unavailable. Approve the same relay as the host.", "เส้นทางตรงใช้ไม่ได้ ยังไม่มี Relay ที่อนุญาต ให้ตั้งค่าเดียวกับโฮสต์"),
    MISMATCH("Relay differs from host. Verify the approved address separately.", "Relay ไม่ตรงกับโฮสต์ ตรวจที่อยู่กับผู้ดูแลแยกต่างหาก"),
    RELAY("Relay unavailable. Check host registration and network.", "Relay ไม่พร้อมใช้งาน ตรวจการลงทะเบียนของโฮสต์และเครือข่าย"),
    RELAY_DENIED("Relay rejected this route. Check the host allowlist.", "Relay ปฏิเสธเส้นทาง ตรวจรายชื่อโฮสต์ที่อนุญาต"),
    OPEN("Paired, but cannot open the tab. Check HTTPS and host mode.", "จับคู่สำเร็จแต่เปิดแท็บไม่ได้ ตรวจ HTTPS และโหมดโฮสต์"),
    SENDER("Host could not capture a frame. Check the host display.", "ตัวส่งภาพจับภาพไม่ได้ ตรวจจอที่โฮสต์"),
    RECEIVER("Cannot decode the received picture.", "ตัวรับภาพถอดรหัสภาพไม่ได้"),
    VIDEO("Video unavailable. Switching to JPEG.", "วิดีโอไม่พร้อม เปลี่ยนไปรับภาพ JPEG"),
    CONTROL("Control not confirmed. Check the tab before sending again.", "ยังไม่ได้รับการยืนยันคำสั่ง ตรวจแท็บก่อนกดอีกครั้ง"),
    GONE("Session ended. Open a new tab.", "เซสชันสิ้นสุดแล้ว กรุณาเปิดแท็บใหม่"),
    RECOVERING("Host restoring. Retry the same tab.", "โฮสต์กำลังกู้คืน ลองแท็บเดิมอีกครั้ง"),
    HOST("Cannot start Cloud Host. Check notifications, renderer and network.", "เปิด Cloud Host ไม่ได้ ตรวจการแจ้งเตือน ตัวแสดงผล และเครือข่าย"),
    LISTEN("Cannot listen on TCP 49637.", "เปิดพอร์ตรับการเชื่อมต่อ TCP 49637 ไม่ได้"),
    EMPTY("No saved hosts. Pair a device first.", "ไม่มีเครื่องที่บันทึกไว้ โปรดจับคู่ก่อน"),
    READY("Authenticated host online", "ยืนยันสิทธิ์แล้ว โฮสต์ออนไลน์");

    fun message(thai: Boolean) = if (thai) th else en
}

internal class DirectFailure(val issue: DirectIssue) : IOException(issue.name)

internal fun Throwable.directIssue(fallback: DirectIssue = DirectIssue.OFFLINE): DirectIssue = when (this) {
    is DirectFailure -> issue
    is HostRejection -> when (code) {
        "clock" -> DirectIssue.CLOCK
        "recovering" -> DirectIssue.RECOVERING
        "storage" -> DirectIssue.STORAGE
        "denied" -> DirectIssue.DENIED
        "guestFull" -> DirectIssue.GUEST_FULL
        "busy", "single", "occupied" -> DirectIssue.RATE
        "gone" -> DirectIssue.GONE
        "open" -> DirectIssue.OPEN
        "capture" -> DirectIssue.SENDER
        else -> fallback
    }
    else -> fallback
}

// Only enum values cross the export boundary. No exception text, endpoints or machine data.
internal object CloudDiagnostics {
    private val recent = ArrayDeque<Pair<Long, DirectIssue>>()
    @Synchronized fun record(issue: DirectIssue): DirectIssue {
        if (recent.lastOrNull()?.second != issue) {
            if (recent.size == 48) recent.removeFirst()
            recent.addLast(System.currentTimeMillis() to issue)
        }
        return issue
    }
    @Synchronized fun report() = recent.joinToString("\n", "Wut Cloud · UTC ms\n") { (time, issue) ->
        "$time ${issue.name} ${issue.th}"
    }
}
