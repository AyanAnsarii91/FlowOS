package com.ayan.flowos.flownative.triggers

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat

/**
 * Posts a clean reminder notification when a scheduled AlarmManager trigger fires,
 * even if FlowOS is closed.
 */
class FlowReminderReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context?, intent: Intent?) {
    if (context == null || intent == null) return
    val id = intent.getIntExtra(EXTRA_ID, 7001)
    val title = intent.getStringExtra(EXTRA_TITLE)?.takeIf { it.isNotBlank() } ?: "FlowOS Reminder"
    val body = intent.getStringExtra(EXTRA_BODY).orEmpty()

    try {
      val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val channel = NotificationChannel(
          CHANNEL_ID,
          "FlowOS Reminders",
          NotificationManager.IMPORTANCE_HIGH
        )
        nm.createNotificationChannel(channel)
      }
      val notif = NotificationCompat.Builder(context, CHANNEL_ID)
        .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
        .setContentTitle(title)
        .setContentText(body)
        .setStyle(NotificationCompat.BigTextStyle().bigText(body))
        .setAutoCancel(true)
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .build()
      nm.notify(id, notif)
    } catch (_: Throwable) {
      // Safe ignore if notification permission is revoked
    }
  }

  companion object {
    const val CHANNEL_ID = "flowos_reminders_channel"
    const val EXTRA_ID = "flowos_reminder_id"
    const val EXTRA_TITLE = "flowos_reminder_title"
    const val EXTRA_BODY = "flowos_reminder_body"
  }
}
