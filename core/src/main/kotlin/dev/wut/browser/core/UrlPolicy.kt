package dev.wut.browser.core

import java.net.URI
import java.util.Locale

/** App navigation never accepts executable, local-file, credential-bearing or cleartext URLs. */
object UrlPolicy {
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
