package dev.wut.browser.core

import java.net.URI
import java.util.Locale

/** App navigation never accepts executable, local-file, credential-bearing or cleartext URLs. */
object UrlPolicy {
    /** Receiver invitations are entered inside the owner's site, never in a tab URL. */
    fun nativeReceiver(input: String): String? {
        val candidate = input.trim()
        if (candidate.length > 2048 || !candidate.startsWith("https://", ignoreCase = true)) return null
        val origin = origin(candidate) ?: return null
        val uri = URI(candidate)
        if (uri.rawAuthority.endsWith(':') || uri.host.equals("appassets.androidplatform.net", true) ||
            uri.host.endsWith(".invalid", true) || uri.rawPath !in listOf("", "/") ||
            uri.rawQuery != null || uri.rawFragment != null) return null
        return "$origin/#wut-native"
    }

    /** External intents are untrusted. Never send a cleartext request or open a private asset origin. */
    fun externalLink(input: String): String? {
        if (input.length !in 1..8192 || input != input.trim()) return null
        val parsed = runCatching { URI(input) }.getOrNull() ?: return null
        val host = parsed.host?.lowercase(Locale.ROOT) ?: return null
        if (parsed.rawUserInfo != null || parsed.rawAuthority.endsWith(':')) return null
        if (host == "appassets.androidplatform.net" || host.endsWith(".invalid")) return null
        val secure = when (parsed.scheme?.lowercase(Locale.ROOT)) {
            "https" -> "https:" + input.substringAfter(':')
            "http" -> {
                // Upgrade default HTTP ports. Do not guess at nonstandard TLS ports.
                if (parsed.port != -1 && parsed.port != 80) return null
                // URI parses :080 as port 80. Drop the whole explicit port, retaining IPv6
                // brackets and the original escaped path, query and fragment.
                val authority = if (parsed.port == 80) parsed.rawAuthority.substringBeforeLast(':') else parsed.rawAuthority
                "https://" + authority + input.substring(parsed.scheme.length + 3 + parsed.rawAuthority.length)
            }
            else -> return null
        }
        return normalize(secure)
    }

    fun normalize(input: String): String? {
        if (input.any { it.code < 0x20 || it.code == 0x7f }) return null
        val candidate = input.trim()
        if (candidate.isEmpty()) return null
        val withScheme = if (candidate.contains("://")) candidate else "https://$candidate"
        val uri = runCatching { URI(withScheme) }.getOrNull() ?: return null
        if (!uri.scheme.equals("https", ignoreCase = true)) return null
        if (uri.rawUserInfo != null || uri.host.isNullOrBlank()) return null
        if (uri.port != -1 && uri.port !in 1..65535) return null
        if (uri.host.lowercase(Locale.ROOT).endsWith(".")) return null
        return uri.toASCIIString()
    }

    fun isAllowedNavigation(url: String): Boolean = normalize(url)?.let {
        runCatching { URI(url).scheme.equals("https", ignoreCase = true) }.getOrDefault(false)
    } ?: false

    fun origin(url: String): String? {
        if (!isAllowedNavigation(url)) return null
        val uri = URI(url)
        val host = uri.host.lowercase(Locale.ROOT)
        val port = if (uri.port == -1 || uri.port == 443) "" else ":${uri.port}"
        return "https://$host$port"
    }

    // Never forward an OAuth URL, redirect, room ID or fragment into another profile.
    fun browserSignInStart(pageUrl: String): String? = when (val site = origin(pageUrl)) {
        null, "https://accounts.google.com", "https://appassets.androidplatform.net" -> null
        "https://wolvesville.com", "https://www.wolvesville.com" -> WOLVESVILLE_URL
        else -> "$site/"
    }
}
