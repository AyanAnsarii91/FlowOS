package com.ayan.flowos.flownative.browser

import android.app.DownloadManager
import android.app.SearchManager
import android.content.Intent
import android.net.Uri
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Direct URL opener, web search intent, and Chrome shortcut helper.
 */
class FlowBrowserModule : Module() {
  private fun normalizeUrl(raw: String): String {
    val clean = raw.trim()
    return if (clean.startsWith("http://", true) || clean.startsWith("https://", true) || clean.contains("://")) {
      clean
    } else {
      "https://$clean"
    }
  }

  private fun openUrlInternal(rawUrl: String, preferredPkg: String?): Map<String, Any?> {
    val context = appContext.reactContext
      ?: return mapOf("ok" to false, "reason" to "no_context")
    val url = normalizeUrl(rawUrl)
    val uri = Uri.parse(url)
    val pkg = preferredPkg?.trim().takeUnless { it.isNullOrEmpty() } ?: "com.android.chrome"

    try {
      val targeted = Intent(Intent.ACTION_VIEW, uri).apply {
        setPackage(pkg)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      context.startActivity(targeted)
      return mapOf("ok" to true, "url" to url, "usedPackage" to pkg)
    } catch (_: Throwable) {
      return try {
        val fallback = Intent(Intent.ACTION_VIEW, uri).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(fallback)
        mapOf("ok" to true, "url" to url, "usedPackage" to "default")
      } catch (err: Throwable) {
        mapOf("ok" to false, "reason" to (err.message ?: "open_url_failed"))
      }
    }
  }

  override fun definition() = ModuleDefinition {
    Name("FlowBrowser")

    AsyncFunction("openUrl") { url: String, packageName: String? ->
      if (url.isBlank()) return@AsyncFunction mapOf("ok" to false, "reason" to "empty_url")
      return@AsyncFunction openUrlInternal(url, packageName)
    }

    AsyncFunction("searchWeb") { query: String ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      val clean = query.trim()
      if (clean.isEmpty()) return@AsyncFunction mapOf("ok" to false, "reason" to "empty_query")
      return@AsyncFunction try {
        val intent = Intent(Intent.ACTION_WEB_SEARCH).apply {
          putExtra(SearchManager.QUERY, clean)
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        mapOf("ok" to true, "query" to clean)
      } catch (_: Throwable) {
        val res = openUrlInternal("https://www.google.com/search?q=${Uri.encode(clean)}", null)
        if (res["ok"] == true) mapOf("ok" to true, "query" to clean) else res
      }
    }

    AsyncFunction("openChromeShortcut") { target: String ->
      val context = appContext.reactContext
        ?: return@AsyncFunction mapOf("ok" to false, "reason" to "no_context")
      val key = target.trim().lowercase()
      return@AsyncFunction try {
        when (key) {
          "downloads" -> {
            val intent = Intent(DownloadManager.ACTION_VIEW_DOWNLOADS).apply {
              addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            mapOf("ok" to true, "target" to key)
          }
          "new_tab" -> {
            val launch = context.packageManager.getLaunchIntentForPackage("com.android.chrome")
            if (launch != null) {
              launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
              context.startActivity(launch)
              mapOf("ok" to true, "target" to key)
            } else {
              val res = openUrlInternal("https://www.google.com", null)
              if (res["ok"] == true) mapOf("ok" to true, "target" to key) else res
            }
          }
          else -> mapOf("ok" to false, "reason" to "unknown_shortcut")
        }
      } catch (err: Throwable) {
        mapOf("ok" to false, "reason" to (err.message ?: "shortcut_failed"))
      }
    }
  }
}
