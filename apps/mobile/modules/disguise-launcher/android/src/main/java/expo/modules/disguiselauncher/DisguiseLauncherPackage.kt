package expo.modules.disguiselauncher

import android.app.Application
import android.content.Context
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package

/**
 * Puts the launcher entries right each time the app starts, before anything of it shows, for a
 * phone where the update's broadcast did not (an app Android had stopped gets none). Autolinking
 * finds it by its name (`…Package.kt`) and the import of Package.
 */
class DisguiseLauncherPackage : Package {
  override fun createApplicationLifecycleListeners(context: Context): List<ApplicationLifecycleListener> =
    listOf(
      object : ApplicationLifecycleListener {
        override fun onCreate(application: Application) {
          repair(application)
        }
      },
    )
}
