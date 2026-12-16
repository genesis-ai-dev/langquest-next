package expo.modules.disguiselauncher

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Android tells the app it was updated (MY_PACKAGE_REPLACED, sent to this app alone) and starts
 * it to say so, without anyone opening it, so a phone disguised under version 8 does not wait for
 * its owner to open the app before LangQuest's icon leaves the home screen. Starting the app runs
 * DisguiseLauncherPackage's repair already; this runs it again, which then does nothing.
 */
class AppUpdatedReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) repair(context)
  }
}
