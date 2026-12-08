package expo.modules.httppings

import android.app.Application
import android.content.Context
import com.facebook.react.modules.network.OkHttpClientProvider
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient

/**
 * How often each HTTP/2 connection of React Native's fetch asks the server whether it is still
 * there. A connection whose answer has not come by the next ping fails, with every request on it,
 * and OkHttp sends those requests again on a new connection: a dead connection is found within
 * 15 to 30 seconds. React Native's own client sets no ping and no time limit, so a connection
 * that went dead with no word held every request to its host until Android's TCP gave up, about
 * a quarter of an hour (Acts on 2026-12-02,
 * docs/decisions/2026-12-02-android-requests-ping-their-connection.md). 15 seconds is the realtime
 * channel's heartbeat (src/server/supabase.ts), which already wakes the radio that often.
 */
const val PING_SECONDS = 15L

/** React Native's client as it builds it (its cookie jar, its cache, no time limits), with the ping. */
fun withPings(builder: OkHttpClient.Builder): OkHttpClient.Builder = builder.pingInterval(PING_SECONDS, TimeUnit.SECONDS)

/**
 * Sets React Native's client factory when the app starts, before the networking module makes its
 * client. Autolinking finds it by its name (`…Package.kt`) and the import of Package.
 */
class HttpPingsPackage : Package {
  override fun createApplicationLifecycleListeners(context: Context): List<ApplicationLifecycleListener> =
    listOf(
      object : ApplicationLifecycleListener {
        override fun onCreate(application: Application) {
          OkHttpClientProvider.setOkHttpClientFactory {
            withPings(OkHttpClientProvider.createClientBuilder(application)).build()
          }
        }
      },
    )
}
