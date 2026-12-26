package com.ayan.flowos.flownative.exactalarm

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Reschedules persistent FlowOS exact triggers after reboot or app self-update.
 */
class FlowBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context?, intent: Intent?) {
    if (context == null || intent == null) return
    val action = intent.action ?: return
    if (
      action == Intent.ACTION_BOOT_COMPLETED ||
      action == Intent.ACTION_MY_PACKAGE_REPLACED ||
      action == "android.intent.action.QUICKBOOT_POWERON"
    ) {
      try {
        FlowTriggerStore.rescheduleAll(context)
      } catch (_: Throwable) {
        // Safe ignore on restricted boot contexts
      }
    }
  }
}
