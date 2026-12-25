package com.ayan.flowos.flownative.notifications
import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONArray
import org.json.JSONObject
import java.util.ArrayDeque

/**
 * Captures incoming non-ongoing notifications into a small bounded in-memory ring buffer
 * (last 30 items) so FlowOS can read recent WhatsApp/SMS notifications safely on demand.
 */
class FlowNotificationService : NotificationListenerService() {
  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    if (sbn == null || sbn.isOngoing) return
    val pkg = sbn.packageName?.trim().orEmpty()
    if (pkg.isEmpty() || pkg == packageName) return

    val extras = sbn.notification?.extras ?: return
    val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
    val text = (
      extras.getCharSequence(Notification.EXTRA_BIG_TEXT)
        ?: extras.getCharSequence(Notification.EXTRA_TEXT)
      )?.toString()?.trim().orEmpty()
    if (title.isEmpty() && text.isEmpty()) return

    val appLabel = try {
      val info = packageManager.getApplicationInfo(pkg, 0)
      packageManager.getApplicationLabel(info)?.toString().orEmpty()
    } catch (_: Throwable) {
      pkg
    }

    val entry = mapOf(
      "packageName" to pkg,
      "appLabel" to appLabel,
      "title" to title,
      "text" to text,
      "timestamp" to sbn.postTime
    )

    synchronized(bufferLock) {
      recentBuffer.addFirst(entry)
      while (recentBuffer.size > MAX_BUFFER_SIZE) {
        recentBuffer.removeLast()
      }
    }

    try {
      eventCallback?.invoke("onNotificationReceived", entry)
    } catch (_: Throwable) {
      // Safe ignore if JS bridge is detached
    }
  }

  companion object {
    private const val MAX_BUFFER_SIZE = 30
    private val bufferLock = Any()
    private val recentBuffer = ArrayDeque<Map<String, Any>>()

    @Volatile
    var eventCallback: ((String, Map<String, Any>) -> Unit)? = null

    fun getRecentJson(packageName: String? = null, limit: Int = 20): String {
      val filterPkg = packageName?.trim().orEmpty().lowercase()
      val safeLimit = limit.coerceIn(1, MAX_BUFFER_SIZE)
      val arr = JSONArray()
      synchronized(bufferLock) {
        for (item in recentBuffer) {
          if (arr.length() >= safeLimit) break
          val pkg = (item["packageName"] as? String).orEmpty()
          if (filterPkg.isNotEmpty() && !pkg.lowercase().contains(filterPkg)) continue
          val obj = JSONObject()
            .put("packageName", pkg)
            .put("appLabel", item["appLabel"] ?: pkg)
            .put("title", item["title"] ?: "")
            .put("text", item["text"] ?: "")
            .put("timestamp", item["timestamp"] ?: 0L)
          arr.put(obj)
        }
      }
      return arr.toString()
    }

    fun clearBuffer() {
      synchronized(bufferLock) {
        recentBuffer.clear()
      }
    }
  }
}
