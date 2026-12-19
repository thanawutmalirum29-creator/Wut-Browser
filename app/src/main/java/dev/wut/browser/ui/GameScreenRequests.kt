package dev.wut.browser.ui

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import androidx.compose.runtime.*
import androidx.core.content.ContextCompat
import dev.wut.browser.MainActivity
import dev.wut.browser.host.CloudHostService
import org.json.JSONObject

internal fun declineScreenRequest(activity: MainActivity, handle: String) {
    activity.sendBroadcast(Intent(CloudHostService.QUERY).setPackage(activity.packageName)
        .putExtra("op", "declineScreen").putExtra("value", handle))
}

/** Private, local status only. Neither an external intent nor a web request
 * can launch a game, create users or select the owner's sharing permissions. */
@Composable
internal fun gameScreenRequests(activity: MainActivity, foreground: Boolean): List<Pair<String, String>> {
    var requests by remember(foreground) { mutableStateOf(emptyList<Pair<String, String>>()) }
    if (foreground) DisposableEffect(activity) {
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                val access = JSONObject(intent.getStringExtra("details") ?: "{}").optJSONObject("appAccess")
                requests = access?.keys()?.asSequence()?.mapNotNull { handle ->
                    val pkg = access.optJSONObject(handle)?.optString("screenRequest").orEmpty()
                    if (pkg.isNotBlank()) handle to pkg else null
                }?.toList().orEmpty()
            }
        }
        val registered = runCatching {
            ContextCompat.registerReceiver(activity, receiver, IntentFilter(CloudHostService.STATUS),
                ContextCompat.RECEIVER_NOT_EXPORTED)
        }.isSuccess
        if (registered) activity.sendBroadcast(Intent(CloudHostService.QUERY).setPackage(activity.packageName))
        onDispose { if (registered) activity.unregisterReceiver(receiver) }
    }
    return requests
}
