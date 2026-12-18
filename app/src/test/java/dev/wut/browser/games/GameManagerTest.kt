package dev.wut.browser.games

import org.junit.Assert.*
import org.junit.Test
import java.io.*

class GameManagerTest {
    @Test fun suNeedsActualUidAndAnExitStatus() {
        assertEquals(SuState.UNVERIFIED, suCheck(CommandResult(0, "2000")).state)
        assertEquals(SuState.UNVERIFIED, suCheck(CommandResult(-1, "0")).state)
        assertEquals(SuState.UNVERIFIED, suCheck(CommandResult(0, "uid=0")).state)
        assertEquals(SuState.DENIED, suCheck(CommandResult(1, "permission denied")).state)
        assertEquals(SuCheck(SuState.GRANTED, Usage(1048576, 23)), suCheck(CommandResult(0, "0\n1048576\n23%")))
        assertEquals(Usage(null, null), suCheck(CommandResult(0, "0\n-\n101")).usage)
    }

    @Test fun runtimeNeedsPermissionAndUnlockedProfile() {
        for (state in ShellState.entries) {
            assertEquals(GameRoute.LOCKED, gameRoute(state, false, true))
            assertEquals(GameRoute.SYSTEM, gameRoute(state, true, false))
            assertEquals(if (state == ShellState.READY) GameRoute.NATIVE else GameRoute.SYSTEM, gameRoute(state, true, true))
        }
        assertEquals(240 to 5, ScreenQuality(1080, 15).target(false, false))
        assertEquals(240 to 1, ScreenQuality(720, 1).target(true, true))
        assertEquals(720 to 10, ScreenQuality().target(true, false))
    }

    private val slot = "Wut" + "a".repeat(24)
    private val pkg = "dev.wut.fixture"

    @Test fun onlyFreshVerifiedProfilesReceiveTheSelectedPackage() {
        for (kind in ProfileKind.entries) {
            val commands = mutableListOf<List<String>>()
            var created = false
            val user = OwnerAccess.provisionWith(pkg, kind, slot) {
                commands.add(it)
                when {
                    "get-current-user" in it -> "0"
                    "packages" in it -> "package:$pkg"
                    "users" in it -> "UserInfo{0:Owner:1}" + if (created) "\nUserInfo{12:$slot:20}" else ""
                    "create-user" in it -> { created = true; "Success: created user id 12" }
                    else -> ""
                }
            }
            assertEquals(12, user)
            val create = commands.single { "create-user" in it }
            assertEquals(kind == ProfileKind.CLONE, "android.os.usertype.profile.CLONE" in create)
            assertEquals(kind == ProfileKind.WORK, "--managed" in create)
            assertEquals(kind != ProfileKind.USER, "--profileOf" in create)
            assertEquals(listOf("/system/bin/cmd","package","install-existing","--user","12",pkg),
                commands.single { "install-existing" in it })
            assertFalse(commands.flatten().any { it in setOf("clear","remove-user","uninstall") })
        }
    }

    @Test fun rejectsInjectionReusedIdsAndPartialReplies() {
        for (invalid in listOf("dev.wut.browser","bad.pkg;id","x.y\n","--user 0","a.b | sh")) {
            var called = false
            assertTrue(runCatching {
                OwnerAccess.provisionWith(invalid, ProfileKind.CLONE, slot) { called = true; "" }
            }.isFailure)
            assertFalse(called)
        }
        for (reply in listOf("Success: id 0", "Success: id 12", "Success: id 13", "Error", "Success: id 12;id")) {
            var touched = false
            assertTrue(runCatching {
                OwnerAccess.provisionWith(pkg, ProfileKind.WORK, slot) {
                    when {
                        "get-current-user" in it -> "0"
                        "packages" in it -> "package:$pkg"
                        "users" in it -> "UserInfo{0:Owner:1} UserInfo{12:$slot:20}"
                        "create-user" in it -> reply
                        else -> { touched = true; "" }
                    }
                }
            }.isFailure)
            assertFalse(touched)
        }
    }

    @Test fun boundedBridgeReads() {
        for (length in listOf(-1, 8193, Int.MAX_VALUE)) {
            val bytes = ByteArrayOutputStream()
            DataOutputStream(bytes).writeInt(length)
            assertTrue(runCatching { DataInputStream(bytes.toByteArray().inputStream()).packet() }.exceptionOrNull() is IllegalArgumentException)
        }
    }
}
