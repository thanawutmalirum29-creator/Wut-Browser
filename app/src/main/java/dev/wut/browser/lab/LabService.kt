package dev.wut.browser.lab

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.annotation.RequiresApi
import dev.wut.browser.R
import java.lang.ref.WeakReference

/** No result Intent, output URI or projection token travels through service commands. */
class LabService : Service() {
    companion object {
        internal const val CHANNEL = "wut-lab-view"
        private const val STOP = "dev.wut.browser.lab.STOP"
        private var pending = WeakReference<GameLabActivity>(null)

        // POST_NOTIFICATIONS can be granted while the Wut Browser channel is muted entirely.
        internal fun canShowStop(context: Context): Boolean {
            val manager = context.getSystemService(NotificationManager::class.java)
            return manager.areNotificationsEnabled() &&
                manager.getNotificationChannel(CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE
        }

        @RequiresApi(35)
        internal fun arm(host: GameLabActivity, id: String) {
            pending = WeakReference(host)
            host.startForegroundService(Intent(host, LabService::class.java).putExtra("id", id))
        }
    }

    private var session: String? = null
    private var client = WeakReference<GameLabActivity>(null)
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (Build.VERSION.SDK_INT < 35) {
            stopSelf()
            return START_NOT_STICKY
        }
        val id = intent?.getStringExtra("id")
        if (intent?.action == STOP) {
            if (id != null && id == session) {
                client.get()?.finishRun(End.USER)
                stopSelf()
            } else if (session == null) stopSelf()
            return START_NOT_STICKY
        }
        val host = pending.get()
        if (host == null || id == null || host.sessionId != id) {
            if (session == null) stopSelf()
            return START_NOT_STICKY
        }
        client = WeakReference(host)
        session = id
        runCatching {
            val manager = getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(NotificationChannel(CHANNEL, "Wut Game Sharing", NotificationManager.IMPORTANCE_LOW))
            check(canShowStop(this))
            val stop = PendingIntent.getService(this, id.hashCode(), Intent(this, LabService::class.java)
                .setAction(STOP).putExtra("id", id), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_CANCEL_CURRENT)
            val back = PendingIntent.getActivity(this, 1, Intent(this, GameLabActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            val note = Notification.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_launcher)
                .setContentTitle("Wut Browser · Game sharing")
                .setContentText(host.t("แชร์แอปเดียว · แตะเพื่อกลับไปหยุด", "Single app · Tap to return and stop"))
                .setContentIntent(back).setOngoing(true)
                .addAction(Notification.Action.Builder(null, host.t("หยุดแชร์", "Stop sharing"), stop).build())
                .build()
            startForeground(4142, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
            host.serviceReady(id)
        }.onFailure {
            host.finishRun(End.FAILED)
            stopSelf()
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        val host = client.get()
        if (session != null && session == host?.sessionId) host?.finishRun(End.REVOKED)
        stopForeground(STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }
}
