package com.ayan.flowos.flownative.exactalarm

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat

/**
 * Fires when an exact Doze-safe alarm triggers and posts a high-priority notification.
 */
class FlowExactAlarmReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context?, intent: Intent?) {
    if (context == null || intent == null) return
    val id = intent.getIntExtra(EXTRA_ID, 8101)
    val title = intent.getStringExtra(EXTRA_TITLE)?.takeIf { it.isNotBlank() } ?: "FlowOS Alarm"
    val message = intent.getStringExtra(EXTRA_MESSAGE).orEmpty()

    try {
      val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val ch = NotificationChannel(
          CHANNEL_ID,
          "FlowOS Exact Alarms",
          NotificationManager.IMPORTANCE_HIGH
        )
        nm.createNotificationChannel(ch)
      }
      val notif = NotificationCompat.Builder(context, CHANNEL_ID)
        .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
        .setContentTitle(title)
        .setContentText(message)
        .setStyle(NotificationCompat.BigTextStyle().bigText(message))
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .setAutoCancel(true)
        .build()
      nm.notify(id, notif)
    } catch (_: Throwable) {
      // Safe ignore if notification permission is missing
    }
  }

  companion object {
    const val CHANNEL_ID = "flowos_exact_alarms"
    const val EXTRA_ID = "triggerId"
    const val EXTRA_TITLE = "label"
    const val EXTRA_MESSAGE = "message"
  }
}
