package dev.wut.browser.games

import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

internal enum class SuState { NOT_FOUND, UNREQUESTED, DENIED, GRANTED, UNVERIFIED }
internal enum class ShellState { OFFLINE, NEEDS_PERMISSION, DENIED, WRONG_UID, READY }
internal enum class ProfileKind { AUTO, CLONE, WORK, USER }
internal enum class GameRoute { SYSTEM, NATIVE, LOCKED }

internal fun gameRoute(shell: ShellState, unlocked: Boolean, eligible: Boolean) = when {
    !unlocked -> GameRoute.LOCKED
    shell == ShellState.READY && eligible -> GameRoute.NATIVE
    else -> GameRoute.SYSTEM
}

internal data class Usage(val zramBytes: Long?, val gpuPercent: Int?)
internal data class SuCheck(val state: SuState, val usage: Usage? = null)
internal data class CommandResult(val exit: Int, val output: String)

internal fun suCheck(result: CommandResult): SuCheck {
    val lines = result.output.trim().lines()
    if (result.exit == 0 && lines.first() == "0") {
        val zram = lines.getOrNull(1)?.toLongOrNull()?.takeIf { it >= 0 }
        val gpu = lines.getOrNull(2)?.removeSuffix("%")?.toIntOrNull()?.takeIf { it in 0..100 }
        return SuCheck(SuState.GRANTED, Usage(zram, gpu))
    }
    return SuCheck(if (result.exit > 0 && (result.exit == 1 ||
        Regex("denied|not allowed|rejected|not permitted", RegexOption.IGNORE_CASE)
            .containsMatchIn(result.output))) SuState.DENIED else SuState.UNVERIFIED)
}

// Never open an interactive root session. Only the local owner UI calls these
// operations. No package names, user IDs or file paths come from a web page.
internal object OwnerAccess {
    private const val BROWSER = "dev.wut.browser"
    private val packageName = Regex("[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z][A-Za-z0-9_]*)+")
    fun eligible(pkg: String) = pkg.length <= 255 && pkg != BROWSER && packageName.matches(pkg)

    private val probe = """
        /system/bin/id -u
        [ "$(/system/bin/id -u)" = 0 ] || exit 1
        z=-
        g=-
        if [ -r /sys/block/zram0/mm_stat ]; then read orig comp z rest < /sys/block/zram0/mm_stat; fi
        if [ -r /sys/class/kgsl/kgsl-3d0/gpu_busy_percentage ]; then read g rest < /sys/class/kgsl/kgsl-3d0/gpu_busy_percentage; fi
        echo "${'$'}z"
        echo "${'$'}g"
    """.trimIndent()

    fun request(): SuCheck = try {
        suCheck(run(listOf("su", "-c", probe)))
    } catch (e: IOException) {
        SuCheck(if (e.message?.contains("error=2") == true) SuState.NOT_FOUND else SuState.UNVERIFIED)
    } catch (_: Exception) { SuCheck(SuState.UNVERIFIED) }

    private fun run(args: List<String>): CommandResult {
        val process = ProcessBuilder(args).redirectErrorStream(true).start()
        try {
            process.outputStream.close()
            val output = StringBuilder()
            val reader = thread(isDaemon = true) {
                runCatching {
                    process.inputStream.bufferedReader().use {
                        val buf = CharArray(1024)
                        while (output.length < 65536) {
                            val n = it.read(buf)
                            if (n < 0) break
                            output.append(buf, 0, n)
                        }
                    }
                }
            }
            if (!process.waitFor(45, TimeUnit.SECONDS)) return CommandResult(-1, "")
            reader.join(1000)
            if (reader.isAlive || output.length >= 65536) return CommandResult(-1, "")
            return CommandResult(process.exitValue(), output.toString().trim())
        } finally {
            process.destroyForcibly()
            process.inputStream.close()
        }
    }

    // The only mutating SU operation allocates a fresh profile. Never reuse
    // an existing user, remove a profile, or copy app data, even after failure.
    private val slotName = Regex("Wut[0-9a-f]{24}")
    fun matchesSlot(user: Int, name: String): Boolean {
        if (user !in 1..21473 || !slotName.matches(name)) return false
        val list = run(listOf("/system/bin/pm", "list", "users"))
        return list.exit == 0 && "UserInfo{$user:$name:" in list.output
    }
    fun resumeSlot(user: Int, name: String) {
        require(matchesSlot(user, name))
        check(run(listOf("/system/bin/am", "start-user", "-w", user.toString())).exit == 0)
    }
    internal fun unsupportedClone(result: CommandResult): Boolean {
        if (result.exit <= 0 || result.output.contains("Success:", ignoreCase = true)) return false
        val line = result.output.lowercase()
        if (listOf("denied", "permission", "securityexception", "restricted", "not allowed", "not permitted",
                "policy", "forbidden", "disallowed", "maximum user limit")
                .any { it in line }) return false
        // AOSP reports a per-type quota as ServiceSpecificException, followed
        // by "couldn't create User". Only AUTO may try a *different* user
        // type, after confirming that the user inventory did not change.
        val clone = "android.os.usertype.profile.clone"
        val typeFull = line.startsWith("error: android.os.servicespecificexception: ") &&
            ("cannot add more profiles of type $clone for user 0 " in line ||
             "cannot add more users of type $clone. maximum number of that type already exists." in line)
        return typeFull || line.startsWith("error: couldn't create user") ||
            line.startsWith("error: cannot create user") ||
            ("unknown option" in line && "--user-type" in line) ||
            ("android.os.usertype.profile.clone" in line &&
                ("unsupported" in line || "invalid user type" in line || "not supported" in line))
    }

    fun provision(pkg: String, root: Boolean, kind: ProfileKind, name: String): Int =
        provisionWith(pkg, kind, name) { args ->
            val command = if (root) listOf("su", "-c",
                """[ "$(/system/bin/id -u)" = 0 ] && exec """ + args.joinToString(" "))
            else args
            val result = run(command)
            if (args.getOrNull(1) == "create-user" && "--user-type" in args && unsupportedClone(result))
                return@provisionWith "Rejected"
            check(result.exit == 0)
            result.output
        }

    internal fun provisionWith(pkg: String, kind: ProfileKind, name: String, execute: (List<String>) -> String): Int {
        require(eligible(pkg) && slotName.matches(name))
        fun command(vararg args: String) = execute(args.toList())
        fun inventory() = Regex("UserInfo\\{(\\d+):").findAll(command("/system/bin/pm", "list", "users"))
            .map { it.groupValues[1].toInt() }.toSet().also { check(0 in it) }
        fun installed(user: Int) = "package:$pkg" in command("/system/bin/pm", "list", "packages",
            "-3", "--user", user.toString(), pkg).lines()
        check(command("/system/bin/am", "get-current-user") == "0" && installed(0))
        val before = inventory()
        fun cloneProfile() = command("/system/bin/pm", "create-user", "--profileOf", "0",
            "--user-type", "android.os.usertype.profile.CLONE", name)
        val response = when (kind) {
            ProfileKind.AUTO -> {
                val reply = cloneProfile()
                if (reply == "Rejected" && before == inventory())
                    command("/system/bin/pm", "create-user", name)
                else reply
            }
            ProfileKind.CLONE -> cloneProfile()
            ProfileKind.WORK -> command("/system/bin/pm", "create-user", "--profileOf", "0", "--managed", name)
            ProfileKind.USER -> command("/system/bin/pm", "create-user", name)
        }
        val user = Regex("Success:.*\\s([0-9]+)").matchEntire(response)?.groupValues?.get(1)?.toInt()
            ?: error("Unconfirmed profile")
        check(user in 1..21473 && user !in before && user in inventory())
        check("UserInfo{$user:$name:" in command("/system/bin/pm", "list", "users"))
        val done = runCatching {
            command("/system/bin/am", "start-user", "-w", user.toString())
            command("/system/bin/cmd", "package", "install-existing", "--user", user.toString(), pkg)
            installed(user)
        }.getOrDefault(false)
        return if (done) user else -user
    }
}

internal data class ScreenQuality(val height: Int = 720, val fps: Int = 10) {
    init {
        require(height in listOf(360, 480, 720, 1080) && fps in listOf(1, 5, 10, 15))
    }
    val width get() = (height * 9 / 32) * 2
    fun target(focused: Boolean, pressure: Boolean) =
        if (!focused || pressure) 240 to minOf(5, fps) else height to fps
}
