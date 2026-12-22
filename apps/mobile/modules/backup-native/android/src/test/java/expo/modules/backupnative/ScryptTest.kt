package expo.modules.backupnative

import java.io.File
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class ScryptTest {
  private fun bytes(hex: String) = ByteArray(hex.length / 2) { i -> hex.substring(2 * i, 2 * i + 2).toInt(16).toByte() }

  @Test
  fun mixesAsTheVectorsSay() {
    // Gradle runs a module's tests in its own folder, android/.
    val mix = JSONObject(File("../test-vectors.json").readText()).getJSONArray("mix")
    assertTrue(mix.length() > 2)
    for (i in 0 until mix.length()) {
      val v = mix.getJSONObject(i)
      assertArrayEquals("vector $i", bytes(v.getString("mixed")), Scrypt.mix(bytes(v.getString("block")), v.getInt("n"), v.getInt("r")))
    }
  }

  @Test
  fun refusesACostThatIsNone() {
    assertThrows(IllegalArgumentException::class.java) { Scrypt.mix(ByteArray(128), 15, 1) }
    assertThrows(IllegalArgumentException::class.java) { Scrypt.mix(ByteArray(128), 16, 2) }
  }
}
