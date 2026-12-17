package expo.modules.httppings

import com.facebook.react.modules.network.OkHttpClientProvider
import com.facebook.react.modules.network.ReactCookieJarContainer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class HttpPingsTest {
  @Test
  fun reactNativesClientPingsEveryFifteenSeconds() {
    val client = withPings(OkHttpClientProvider.createClientBuilder()).build()
    assertEquals(15_000, client.pingIntervalMillis)
  }

  @Test
  fun everythingElseStaysAsReactNativeBuildsIt() {
    val client = withPings(OkHttpClientProvider.createClientBuilder()).build()
    // The networking module sets cookies through this container; another jar would lose them.
    assertTrue(client.cookieJar is ReactCookieJarContainer)
    // The time limits stay the app's own (limitedFetch), not OkHttp's.
    assertEquals(0, client.connectTimeoutMillis)
    assertEquals(0, client.readTimeoutMillis)
    assertEquals(0, client.writeTimeoutMillis)
  }
}
