package com.ayan.flowos.flownative.calendar

import android.Manifest
import android.content.ContentUris
import android.content.pm.PackageManager
import android.provider.CalendarContract
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Lightweight CalendarContract.Instances reader for upcoming events.
 */
class FlowCalendarModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FlowCalendar")

    AsyncFunction("getUpcomingEvents") { hoursAhead: Int? ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context", "events" to emptyList<Any>())
      val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CALENDAR) ==
        PackageManager.PERMISSION_GRANTED
      if (!granted) {
        return@AsyncFunction mapOf("ok" to false, "reason" to "permission_denied", "events" to emptyList<Any>())
      }

      val hours = (hoursAhead ?: 24).coerceIn(1, 720)
      val startMs = System.currentTimeMillis()
      val endMs = startMs + hours * 3600_000L
      val builder = CalendarContract.Instances.CONTENT_URI.buildUpon()
      ContentUris.appendId(builder, startMs)
      ContentUris.appendId(builder, endMs)

      val projection = arrayOf(
        CalendarContract.Instances.TITLE,
        CalendarContract.Instances.BEGIN,
        CalendarContract.Instances.END,
        CalendarContract.Instances.ALL_DAY
      )

      return@AsyncFunction try {
        val events = mutableListOf<Map<String, Any>>()
        context.contentResolver.query(
          builder.build(),
          projection,
          null,
          null,
          "${CalendarContract.Instances.BEGIN} ASC"
        )?.use { cursor ->
          val titleIdx = cursor.getColumnIndex(CalendarContract.Instances.TITLE)
          val beginIdx = cursor.getColumnIndex(CalendarContract.Instances.BEGIN)
          val endIdx = cursor.getColumnIndex(CalendarContract.Instances.END)
          val allDayIdx = cursor.getColumnIndex(CalendarContract.Instances.ALL_DAY)
          while (cursor.moveToNext() && events.size < 50) {
            events.add(
              mapOf(
                "title" to (if (titleIdx >= 0) cursor.getString(titleIdx).orEmpty() else ""),
                "startMs" to (if (beginIdx >= 0) cursor.getLong(beginIdx) else 0L),
                "endMs" to (if (endIdx >= 0) cursor.getLong(endIdx) else 0L),
                "allDay" to (if (allDayIdx >= 0) cursor.getInt(allDayIdx) == 1 else false)
              )
            )
          }
        }
        mapOf("ok" to true, "events" to events)
      } catch (err: Throwable) {
        mapOf(
          "ok" to false,
          "reason" to (err.message ?: "calendar_query_error"),
          "events" to emptyList<Any>()
        )
      }
    }
  }
}
