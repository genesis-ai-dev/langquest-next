package expo.modules.disguiselauncher

import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log

/**
 * The app's launcher entries, as expo-alternate-app-icons 9 and later lay them out
 * (plugins/withAndroidAppIcons.js, decisions.md 171, amended 2026-12-09): `.MainActivity` holds
 * the app and every link and is never turned off; `.MainActivityDefault` is LangQuest's own icon;
 * `.MainActivity<Look>` is each disguise's icon, one entry on at a time.
 *
 * Version 8 turned `.MainActivity` itself off while a disguise was on. Android keeps whether a
 * component is on through an update, so a phone disguised under version 8 comes out of the update
 * with `.MainActivity` still off (no link opens the app) and `.MainActivityDefault`, new and on
 * from the manifest, showing LangQuest's name beside the disguise's icon. [repairs] says what puts
 * that right; [repair] does it, as the update lands (AppUpdatedReceiver) and as the app starts
 * (DisguiseLauncherPackage).
 */
const val MAIN = "MainActivity"
const val OWN_ICON = "MainActivityDefault"

private const val ON = PackageManager.COMPONENT_ENABLED_STATE_ENABLED
private const val OFF = PackageManager.COMPONENT_ENABLED_STATE_DISABLED

/**
 * What to turn on or off, by the entry's simple name, given each `MainActivity…` entry's state as
 * PackageManager answers it. Nothing unless `.MainActivity` is off, which only version 8's
 * disguise did. Then LangQuest's own icon goes off first, when a disguise's icon is on, and
 * `.MainActivity` comes back on: it has no launcher filter now, so it shows no icon of its own.
 */
fun repairs(states: Map<String, Int>): List<Pair<String, Int>> {
  if (states[MAIN] != OFF) return emptyList()
  val disguised = states.any { (name, state) -> name.startsWith(MAIN) && name != MAIN && name != OWN_ICON && state == ON }
  return listOfNotNull(if (disguised) OWN_ICON to OFF else null, MAIN to ON)
}

/** The simple name of an activity's class: `com.frontierrnd.langquestnext.MainActivity` is `MainActivity`. */
fun simpleName(className: String): String = className.substringAfterLast('.')

/** This app's activities and activity aliases, turned off ones too. */
private fun ownActivities(context: Context): PackageInfo {
  val flags = PackageManager.GET_ACTIVITIES or PackageManager.GET_DISABLED_COMPONENTS
  return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
    context.packageManager.getPackageInfo(context.packageName, PackageManager.PackageInfoFlags.of(flags.toLong()))
  } else {
    @Suppress("DEPRECATION")
    context.packageManager.getPackageInfo(context.packageName, flags)
  }
}

/**
 * Applies [repairs] to this app's entries. One question to PackageManager when there is nothing to
 * do, the usual case; it never throws, since the app must start whatever the answer.
 */
fun repair(context: Context) {
  try {
    val pm = context.packageManager
    val entries = (ownActivities(context).activities ?: return)
      .map { it.name }
      .filter { simpleName(it).startsWith(MAIN) }
      .associateBy(::simpleName)
    val main = ComponentName(context.packageName, entries[MAIN] ?: return)
    if (pm.getComponentEnabledSetting(main) != OFF) return
    val states = entries.mapValues { (_, className) -> pm.getComponentEnabledSetting(ComponentName(context.packageName, className)) }
    for ((name, state) in repairs(states)) {
      pm.setComponentEnabledSetting(ComponentName(context.packageName, entries.getValue(name)), state, PackageManager.DONT_KILL_APP)
    }
    Log.i("DisguiseLauncher", "launcher entries put right after an update from version 8")
  } catch (e: Exception) {
    Log.w("DisguiseLauncher", "could not read or set the launcher entries", e)
  }
}
