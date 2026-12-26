package com.ayan.flowos.flownative.notifications
import android.app.Notification
import android.app.RemoteInput
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONArray
import org.json.JSONObject
import java.util.ArrayDeque

/**
 * Captures incoming non-ongoing notifications into a bounded ring buffer + persistent
 * SharedPreferences queue for suspended JS recovery, plus active/dismiss/action/reply helpers.
 */
class FlowNotificationService : NotificationListenerService() {
  override fun onListenerConnected() {
    super.onListenerConnected()
    instance = this
  }

  override fun onListenerDisconnected() {
    if (instance === this) instance = null
    super.onListenerDisconnected()
  }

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
      "key" to sbn.key.orEmpty(),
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
    appendPersistedEvent(applicationContext, "posted", entry)

    try {
      eventCallback?.invoke("onNotificationReceived", entry)
    } catch (_: Throwable) {}
  }

  override fun onNotificationRemoved(sbn: StatusBarNotification?) {
    if (sbn == null) return
    val pkg = sbn.packageName?.trim().orEmpty()
    if (pkg.isEmpty() || pkg == packageName) return
    val payload = mapOf(
      "key" to sbn.key.orEmpty(),
      "packageName" to pkg,
      "timestamp" to System.currentTimeMillis()
    )
    try {
      eventCallback?.invoke("onNotificationRemoved", payload)
    } catch (_: Throwable) {}
  }

  companion object {
    private const val MAX_BUFFER_SIZE = 30
    private const val PREFS = "flowos_notif_queue"
    private const val KEY_QUEUE = "events_json"
    private val bufferLock = Any()
    private val recentBuffer = ArrayDeque<Map<String, Any>>()

    @Volatile var instance: FlowNotificationService? = null
    @Volatile var eventCallback: ((String, Map<String, Any>) -> Unit)? = null

    private fun appendPersistedEvent(ctx: Context, type: String, entry: Map<String, Any>) {
      try {
        val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val arr = try { JSONArray(prefs.getString(KEY_QUEUE, "[]") ?: "[]") } catch (_: Throwable) { JSONArray() }
        val obj = JSONObject().put("event", type)
        for ((k, v) in entry) obj.put(k, v)
        arr.put(obj)
        val trimmed = JSONArray()
        val start = (arr.length() - MAX_BUFFER_SIZE).coerceAtLeast(0)
        for (i in start until arr.length()) trimmed.put(arr.get(i))
        prefs.edit().putString(KEY_QUEUE, trimmed.toString()).apply()
      } catch (_: Throwable) {}
    }

    fun drainBufferedEvents(ctx: Context): String {
      return try {
        val prefs = ctx.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val raw = prefs.getString(KEY_QUEUE, "[]") ?: "[]"
        prefs.edit().remove(KEY_QUEUE).apply()
        raw
      } catch (_: Throwable) { "[]" }
    }

    fun getActiveNotificationsJson(limit: Int = 25): String {
      val svc = instance ?: return "[]"
      val list = try { svc.activeNotifications } catch (_: Throwable) { null } ?: return "[]"
      val arr = JSONArray()
      for (sbn in list) {
        if (arr.length() >= limit.coerceIn(1, 50)) break
        if (sbn == null || sbn.packageName == svc.packageName) continue
        val extras = sbn.notification?.extras ?: continue
        val actions = JSONArray()
        sbn.notification.actions?.forEachIndexed { idx, act ->
          actions.put(JSONObject().put("index", idx).put("title", act.title?.toString().orEmpty()).put("hasReply", (act.remoteInputs?.isNotEmpty() == true)))
        }
        arr.put(
          JSONObject()
            .put("key", sbn.key.orEmpty())
            .put("packageName", sbn.packageName.orEmpty())
            .put("title", extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty())
            .put("text", (extras.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: extras.getCharSequence(Notification.EXTRA_TEXT))?.toString().orEmpty())
            .put("timestamp", sbn.postTime)
            .put("ongoing", sbn.isOngoing)
            .put("actions", actions)
        )
      }
      return arr.toString()
    }

    fun dismissByKey(key: String): Boolean {
      val svc = instance ?: return false
      return try { svc.cancelNotification(key); true } catch (_: Throwable) { false }
    }

    fun triggerActionByKey(key: String, actionIndex: Int): Boolean {
      val svc = instance ?: return false
      val target = try { svc.activeNotifications?.firstOrNull { it.key == key } } catch (_: Throwable) { null } ?: return false
      val action = target.notification?.actions?.getOrNull(actionIndex) ?: return false
      return try { action.actionIntent?.send(); true } catch (_: Throwable) { false }
    }

    fun replyByKey(key: String, text: String): Boolean {
      val svc = instance ?: return false
      val target = try { svc.activeNotifications?.firstOrNull { it.key == key } } catch (_: Throwable) { null } ?: return false
      val action = target.notification?.actions?.firstOrNull { !it.remoteInputs.isNullOrEmpty() } ?: return false
      val inputs = action.remoteInputs ?: return false
      return try {
        val intent = Intent()
        val bundle = Bundle()
        for (ri in inputs) bundle.putCharSequence(ri.resultKey, text)
        RemoteInput.addResultsToIntent(inputs, intent, bundle)
        action.actionIntent?.send(svc, 0, intent) ?: return false
        true
      } catch (_: Throwable) { false }
    }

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
