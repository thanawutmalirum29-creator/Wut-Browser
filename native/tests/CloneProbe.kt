package dev.wut.browser.games

import android.os.Process
import kotlinx.coroutines.runBlocking

/** Included only in the disposable emulator workflow. Production allocation
 * under shell UID, restricted to the test package and at most two new profiles. */
object CloneProbe {
    @JvmStatic fun main(args: Array<String>) {
        check(Process.myUid() == 2000 && args.size == 1)
        val count = when (args.single()) {
            "disposable-avd" -> 1
            "disposable-batch" -> 2
            else -> error("Not a disposable test")
        }
        val ids = mutableListOf<Int>()
        System.err.println("Counter probe started under shell UID")
        val result = runBlocking {
            createCopies(count, { marker ->
                // Exercise the two explicitly selectable profile types that
                // can share the foreground owner's profile group.
                val kind = if (count == 2 && ids.isEmpty()) ProfileKind.CLONE else ProfileKind.WORK
                val user = OwnerAccess.provision("dev.wut.fixture", false, kind, marker)
                check(user > 0 && OwnerAccess.matchesSlot(user, marker))
                ids.add(user)
                user
            }) { System.err.println("Prepared $it Counter copies") }
        }
        System.err.println("Counter batch complete=${result.completed} incomplete=${result.incomplete != null}")
        check(result.completed == count && ids.size == count) { "Incomplete Counter batch: $result" }
        println("WUT_PROFILE=" + ids.joinToString(","))
    }
}
