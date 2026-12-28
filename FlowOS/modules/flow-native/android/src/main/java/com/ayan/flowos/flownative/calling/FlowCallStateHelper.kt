package com.ayan.flowos.flownative.calling

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.provider.ContactsContract
import android.telephony.PhoneStateListener
import android.telephony.TelephonyCallback
import android.telephony.TelephonyManager
import androidx.core.content.ContextCompat

/**
 * Contacts lookup, Android 12-14+ speakerphone control & TelephonyCallback listener
 * helpers for FlowCallAgentModule (API 26-35 safe, graceful permission checks).
 */
object FlowCallStateHelper {
  private var modernCallback: Any? = null
  @Suppress("DEPRECATION")
  private var legacyListener: PhoneStateListener? = null
  private var registeredTm: TelephonyManager? = null
  @Volatile private var lastNumber: String = ""

  fun hasPerm(context: Context, perm: String): Boolean =
    ContextCompat.checkSelfPermission(context, perm) == PackageManager.PERMISSION_GRANTED

  fun setSpeakerphone(context: Context, enabled: Boolean): Boolean {
    return try {
      val am = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return false
      if (enabled) am.mode = AudioManager.MODE_IN_COMMUNICATION
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        if (enabled) {
          val speaker = am.availableCommunicationDevices.firstOrNull {
            it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
          }
          if (speaker != null && am.setCommunicationDevice(speaker)) return true
        } else {
          am.clearCommunicationDevice()
        }
      }
      @Suppress("DEPRECATION")
      am.isSpeakerphoneOn = enabled
      true
    } catch (_: Throwable) {
      false
    }
  }

  fun lookupContactName(context: Context, phoneNumber: String): String {
    val clean = phoneNumber.trim()
    if (clean.isEmpty() || !hasPerm(context, Manifest.permission.READ_CONTACTS)) return ""
    return try {
      val uri = Uri.withAppendedPath(ContactsContract.PhoneLookup.CONTENT_FILTER_URI, Uri.encode(clean))
      context.contentResolver.query(uri, arrayOf(ContactsContract.PhoneLookup.DISPLAY_NAME), null, null, null)?.use { c ->
        if (c.moveToFirst()) c.getString(0).orEmpty() else ""
      } ?: ""
    } catch (_: Throwable) {
      ""
    }
  }

  fun findContactByName(context: Context, query: String): List<Map<String, String>> {
    val clean = query.trim().lowercase()
    if (clean.isEmpty() || !hasPerm(context, Manifest.permission.READ_CONTACTS)) return emptyList()
    val out = mutableListOf<Map<String, String>>()
    val seen = mutableSetOf<String>()
    return try {
      val uri = ContactsContract.CommonDataKinds.Phone.CONTENT_URI
      val proj = arrayOf(
        ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
        ContactsContract.CommonDataKinds.Phone.NUMBER
      )
      val sel = "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} LIKE ?"
      context.contentResolver.query(uri, proj, sel, arrayOf("%$clean%"), null)?.use { c ->
        while (c.moveToNext() && out.size < 8) {
          val name = c.getString(0).orEmpty().trim()
          val num = c.getString(1).orEmpty().replace(Regex("[^0-9+]"), "")
          if (name.isEmpty() || num.isEmpty()) continue
          val key = "${name.lowercase()}:$num"
          if (seen.add(key)) out.add(mapOf("name" to name, "number" to num))
        }
      }
      out
    } catch (_: Throwable) {
      emptyList()
    }
  }

  fun startMonitor(context: Context, onState: (Map<String, Any?>) -> Unit): Boolean {
    stopMonitor()
    if (!hasPerm(context, Manifest.permission.READ_PHONE_STATE)) return false
    val tm = context.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager ?: return false
    val emit: (Int, String) -> Unit = { state, number ->
      if (number.isNotBlank()) lastNumber = number
      val label = when (state) {
        TelephonyManager.CALL_STATE_RINGING -> "RINGING"
        TelephonyManager.CALL_STATE_OFFHOOK -> "OFFHOOK"
        else -> "IDLE"
      }
      val numOut = if (label == "IDLE") "" else lastNumber
      val contactName = if (numOut.isNotBlank()) lookupContactName(context, numOut) else ""
      onState(
        mapOf(
          "state" to label,
          "phoneNumber" to numOut,
          "contactName" to contactName,
          "timestamp" to System.currentTimeMillis()
        )
      )
      if (label == "IDLE") lastNumber = ""
    }

    return try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        val cb = object : TelephonyCallback(), TelephonyCallback.CallStateListener {
          override fun onCallStateChanged(state: Int) {
            emit(state, "")
          }
        }
        tm.registerTelephonyCallback(ContextCompat.getMainExecutor(context), cb)
        modernCallback = cb
      } else {
        @Suppress("DEPRECATION")
        val listener = object : PhoneStateListener() {
          @Deprecated("Deprecated in Java")
          override fun onCallStateChanged(state: Int, phoneNumber: String?) {
            emit(state, phoneNumber.orEmpty())
          }
        }
        @Suppress("DEPRECATION")
        tm.listen(listener, PhoneStateListener.LISTEN_CALL_STATE)
        legacyListener = listener
      }
      registeredTm = tm
      true
    } catch (_: Throwable) {
      false
    }
  }

  fun stopMonitor() {
    val tm = registeredTm ?: return
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        val cb = modernCallback as? TelephonyCallback
        if (cb != null) tm.unregisterTelephonyCallback(cb)
      } else {
        @Suppress("DEPRECATION")
        legacyListener?.let { tm.listen(it, PhoneStateListener.LISTEN_NONE) }
      }
    } catch (_: Throwable) {}
    modernCallback = null
    legacyListener = null
    registeredTm = null
    lastNumber = ""
  }
}
