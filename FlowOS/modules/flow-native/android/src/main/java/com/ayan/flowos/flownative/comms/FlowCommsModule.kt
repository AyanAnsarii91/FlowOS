package com.ayan.flowos.flownative.comms

import android.Manifest
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.CallLog
import android.telephony.SmsManager
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Direct SMS sending, inbox/OTP reading, and missed call log queries.
 */
class FlowCommsModule : Module() {
  private fun resolveSmsManager(): SmsManager {
    val context = appContext.reactContext
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && context != null) {
      context.getSystemService(SmsManager::class.java)
    } else {
      @Suppress("DEPRECATION")
      SmsManager.getDefault()
    }
  }

  override fun definition() = ModuleDefinition {
    Name("FlowComms")

    AsyncFunction("sendSms") { phoneNumber: String, message: String ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED
      if (!granted) return@AsyncFunction mapOf("ok" to false, "needsPermission" to "SEND_SMS")
      val cleanNum = phoneNumber.trim()
      if (cleanNum.isEmpty() || message.isEmpty()) {
        return@AsyncFunction mapOf("ok" to false, "reason" to "invalid_input")
      }
      return@AsyncFunction try {
        val sms = resolveSmsManager()
        val parts = sms.divideMessage(message)
        if (parts.size > 1) {
          sms.sendMultipartTextMessage(cleanNum, null, parts, null, null)
        } else {
          sms.sendTextMessage(cleanNum, null, message, null, null)
        }
        mapOf("ok" to true)
      } catch (err: Throwable) {
        mapOf("ok" to false, "reason" to (err.message ?: "send_sms_error"))
      }
    }

    AsyncFunction("getRecentSms") { limit: Int? ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "messages" to emptyList<Map<String, Any>>(), "reason" to "no_context")
      val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED
      if (!granted) {
        return@AsyncFunction mapOf("ok" to false, "messages" to emptyList<Map<String, Any>>(), "needsPermission" to "READ_SMS")
      }
      val safeLimit = (limit ?: 15).coerceIn(1, 50)
      return@AsyncFunction try {
        val messages = mutableListOf<Map<String, Any>>()
        val cursor = context.contentResolver.query(
          Uri.parse("content://sms/inbox"),
          arrayOf("address", "body", "date", "read"),
          null,
          null,
          "date DESC"
        )
        cursor?.use { c ->
          val addrIdx = c.getColumnIndex("address")
          val bodyIdx = c.getColumnIndex("body")
          val dateIdx = c.getColumnIndex("date")
          val readIdx = c.getColumnIndex("read")
          while (c.moveToNext() && messages.size < safeLimit) {
            messages.add(
              mapOf(
                "address" to (if (addrIdx >= 0) c.getString(addrIdx).orEmpty() else ""),
                "body" to (if (bodyIdx >= 0) c.getString(bodyIdx).orEmpty() else ""),
                "date" to (if (dateIdx >= 0) c.getLong(dateIdx) else 0L),
                "read" to (readIdx >= 0 && c.getInt(readIdx) == 1)
              )
            )
          }
        }
        mapOf("ok" to true, "messages" to messages)
      } catch (err: Throwable) {
        mapOf("ok" to false, "messages" to emptyList<Map<String, Any>>(), "reason" to (err.message ?: "read_sms_error"))
      }
    }

    AsyncFunction("getMissedCalls") { limit: Int? ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "calls" to emptyList<Map<String, Any>>(), "reason" to "no_context")
      val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CALL_LOG) == PackageManager.PERMISSION_GRANTED
      if (!granted) {
        return@AsyncFunction mapOf("ok" to false, "calls" to emptyList<Map<String, Any>>(), "needsPermission" to "READ_CALL_LOG")
      }
      val safeLimit = (limit ?: 15).coerceIn(1, 50)
      return@AsyncFunction try {
        val calls = mutableListOf<Map<String, Any>>()
        val cursor = context.contentResolver.query(
          CallLog.Calls.CONTENT_URI,
          arrayOf(CallLog.Calls.NUMBER, CallLog.Calls.CACHED_NAME, CallLog.Calls.DATE),
          "${CallLog.Calls.TYPE} = ?",
          arrayOf(CallLog.Calls.MISSED_TYPE.toString()),
          "${CallLog.Calls.DATE} DESC"
        )
        cursor?.use { c ->
          val numIdx = c.getColumnIndex(CallLog.Calls.NUMBER)
          val nameIdx = c.getColumnIndex(CallLog.Calls.CACHED_NAME)
          val dateIdx = c.getColumnIndex(CallLog.Calls.DATE)
          while (c.moveToNext() && calls.size < safeLimit) {
            calls.add(
              mapOf(
                "number" to (if (numIdx >= 0) c.getString(numIdx).orEmpty() else ""),
                "name" to (if (nameIdx >= 0) c.getString(nameIdx).orEmpty() else ""),
                "date" to (if (dateIdx >= 0) c.getLong(dateIdx) else 0L)
              )
            )
          }
        }
        mapOf("ok" to true, "calls" to calls)
      } catch (err: Throwable) {
        mapOf("ok" to false, "calls" to emptyList<Map<String, Any>>(), "reason" to (err.message ?: "call_log_error"))
      }
    }
  }
}
