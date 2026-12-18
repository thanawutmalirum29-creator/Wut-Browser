package dev.wut.browser.games

import android.os.Process
import java.util.UUID

/** Included only in the disposable emulator workflow. Production allocation
 * under shell UID, restricted to the test package and one new work profile. */
object CloneProbe {
    @JvmStatic fun main(args: Array<String>) {
        check(Process.myUid() == 2000 && args.contentEquals(arrayOf("disposable-avd")))
        val marker = "Wut" + UUID.randomUUID().toString().replace("-", "").take(24)
        System.err.println("Counter probe started under shell UID")
        val id = OwnerAccess.provision("dev.wut.fixture", false, ProfileKind.WORK, marker)
        check(id > 0 && OwnerAccess.matchesSlot(id, marker))
        println("WUT_PROFILE=$id")
    }
}
