package com.ayan.flowos.flownative.comms

import android.Manifest
import android.content.ContentProviderOperation
import android.content.Intent
import android.content.pm.PackageManager
import android.provider.ContactsContract
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Contact lookup, direct batch insert, and zero-permission Insert intent fallback.
 */
class FlowContactsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FlowContacts")

    AsyncFunction("searchContacts") { query: String, limit: Int? ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "contacts" to emptyList<Map<String, String>>(), "reason" to "no_context")
      val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED
      if (!granted) {
        return@AsyncFunction mapOf("ok" to false, "contacts" to emptyList<Map<String, String>>(), "needsPermission" to "READ_CONTACTS")
      }
      val cleanQ = query.trim().lowercase()
      val safeLimit = (limit ?: 10).coerceIn(1, 25)
      if (cleanQ.isEmpty()) {
        return@AsyncFunction mapOf("ok" to true, "contacts" to emptyList<Map<String, String>>())
      }
      return@AsyncFunction try {
        val contacts = mutableListOf<Map<String, String>>()
        val cursor = context.contentResolver.query(
          ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
          arrayOf(
            ContactsContract.CommonDataKinds.Phone.CONTACT_ID,
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
            ContactsContract.CommonDataKinds.Phone.NUMBER
          ),
          "LOWER(${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME}) LIKE ? OR ${ContactsContract.CommonDataKinds.Phone.NUMBER} LIKE ?",
          arrayOf("%$cleanQ%", "%$cleanQ%"),
          "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} ASC"
        )
        cursor?.use { c ->
          val idIdx = c.getColumnIndex(ContactsContract.CommonDataKinds.Phone.CONTACT_ID)
          val nameIdx = c.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME)
          val numIdx = c.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER)
          while (c.moveToNext() && contacts.size < safeLimit) {
            contacts.add(
              mapOf(
                "id" to (if (idIdx >= 0) c.getString(idIdx).orEmpty() else ""),
                "name" to (if (nameIdx >= 0) c.getString(nameIdx).orEmpty() else ""),
                "phone" to (if (numIdx >= 0) c.getString(numIdx).orEmpty() else "")
              )
            )
          }
        }
        mapOf("ok" to true, "contacts" to contacts)
      } catch (err: Throwable) {
        mapOf("ok" to false, "contacts" to emptyList<Map<String, String>>(), "reason" to (err.message ?: "search_contacts_error"))
      }
    }

    AsyncFunction("addContact") { name: String, phoneNumber: String, email: String? ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.WRITE_CONTACTS) == PackageManager.PERMISSION_GRANTED
      if (!granted) {
        return@AsyncFunction mapOf("ok" to false, "needsPermission" to "WRITE_CONTACTS")
      }
      val cleanName = name.trim()
      val cleanPhone = phoneNumber.trim()
      if (cleanName.isEmpty() || cleanPhone.isEmpty()) {
        return@AsyncFunction mapOf("ok" to false, "reason" to "invalid_input")
      }
      return@AsyncFunction try {
        val ops = ArrayList<ContentProviderOperation>()
        ops.add(
          ContentProviderOperation.newInsert(ContactsContract.RawContacts.CONTENT_URI)
            .withValue(ContactsContract.RawContacts.ACCOUNT_TYPE, null)
            .withValue(ContactsContract.RawContacts.ACCOUNT_NAME, null)
            .build()
        )
        ops.add(
          ContentProviderOperation.newInsert(ContactsContract.Data.CONTENT_URI)
            .withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, 0)
            .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.StructuredName.CONTENT_ITEM_TYPE)
            .withValue(ContactsContract.CommonDataKinds.StructuredName.DISPLAY_NAME, cleanName)
            .build()
        )
        ops.add(
          ContentProviderOperation.newInsert(ContactsContract.Data.CONTENT_URI)
            .withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, 0)
            .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.Phone.CONTENT_ITEM_TYPE)
            .withValue(ContactsContract.CommonDataKinds.Phone.NUMBER, cleanPhone)
            .withValue(ContactsContract.CommonDataKinds.Phone.TYPE, ContactsContract.CommonDataKinds.Phone.TYPE_MOBILE)
            .build()
        )
        val cleanEmail = email?.trim().orEmpty()
        if (cleanEmail.isNotEmpty()) {
          ops.add(
            ContentProviderOperation.newInsert(ContactsContract.Data.CONTENT_URI)
              .withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, 0)
              .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.Email.CONTENT_ITEM_TYPE)
              .withValue(ContactsContract.CommonDataKinds.Email.ADDRESS, cleanEmail)
              .withValue(ContactsContract.CommonDataKinds.Email.TYPE, ContactsContract.CommonDataKinds.Email.TYPE_HOME)
              .build()
          )
        }
        context.contentResolver.applyBatch(ContactsContract.AUTHORITY, ops)
        mapOf("ok" to true, "name" to cleanName, "phoneNumber" to cleanPhone)
      } catch (err: Throwable) {
        mapOf("ok" to false, "reason" to (err.message ?: "add_contact_error"))
      }
    }

    AsyncFunction("openAddContactIntent") { name: String?, phoneNumber: String? ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      return@AsyncFunction try {
        val intent = Intent(ContactsContract.Intents.Insert.ACTION).apply {
          type = ContactsContract.RawContacts.CONTENT_TYPE
          if (!name.isNullOrBlank()) putExtra(ContactsContract.Intents.Insert.NAME, name.trim())
          if (!phoneNumber.isNullOrBlank()) putExtra(ContactsContract.Intents.Insert.PHONE, phoneNumber.trim())
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        mapOf("ok" to true)
      } catch (err: Throwable) {
        mapOf("ok" to false, "reason" to (err.message ?: "intent_error"))
      }
    }
  }
}
