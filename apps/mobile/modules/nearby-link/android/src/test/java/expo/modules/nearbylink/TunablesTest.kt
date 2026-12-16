package expo.modules.nearbylink

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.fail
import org.junit.Test

class TunablesTest {
  private val base = mapOf<String, Any?>(
    "rotateMinMs" to 240000.0, "rotateMaxMs" to 360000.0, "scanStartGapMs" to 6000.0, "scanRestartMs" to 1500000.0, "connectRetries" to 3.0, "connectable" to "always",
  )

  @Test fun readsWhatJavaScriptSends() {
    val t = FindTunables.of(base)
    assertEquals(240000L, t.rotateMinMs)
    assertNull(t.afterHearing)
    assertEquals(240000L, t.rotationMs(0.0))
    assertEquals(300000L, t.rotationMs(0.5))
    val after = FindTunables.of(base + ("connectable" to mapOf("mode" to "after-hearing", "listenMs" to 1000.0, "connectableMs" to 20000.0)))
    assertEquals(FindTunables.AfterHearing(1000, 20000), after.afterHearing)
  }

  @Test fun refusesBrokenBounds() {
    for (bad in listOf(base + ("rotateMaxMs" to 1.0), base - "scanStartGapMs", base + ("connectable" to "sometimes"))) {
      try {
        FindTunables.of(bad)
        fail("refused")
      } catch (e: NearbyException) {
        assertEquals(NearbyCode.BAD_ARGUMENT, e.code)
      }
    }
  }

  @Test fun linkTunablesKeepTheirBounds() {
    val t = FindTunables.links(mapOf("queueMessages" to 0.0, "fileChunk" to 10.0))
    assertEquals(1, t.queueMessages)
    assertEquals(1024, t.fileChunk)
    assertEquals(1_000L, t.byeDrainMs)
    assertEquals(10_000L, FindTunables.links(mapOf("byeDrainMs" to 60_000.0)).byeDrainMs)
  }

  /** Why: a build that hears nothing of them writes as every build before it did, acknowledged and at the phone's own pace. */
  @Test fun aPipeGoesFasterOnlyWhenToldTo() {
    val silent = FindTunables.links(emptyMap())
    assertEquals(0, silent.pipeAckBytes)
    assertEquals(false, silent.pipeLowLatency)
    val told = FindTunables.links(mapOf("pipeAckBytes" to 16384.0, "pipeLowLatency" to true))
    assertEquals(16384, told.pipeAckBytes)
    assertEquals(true, told.pipeLowLatency)
    // Never so far ahead that it could pass the room a server keeps.
    assertEquals(LinkTunables().pipeBytes / 4, FindTunables.links(mapOf("pipeAckBytes" to 1e9)).pipeAckBytes)
    assertEquals(16 * 1024, FindTunables.links(mapOf("pipeAckBytes" to 1e9, "pipeBytes" to 1.0)).pipeAckBytes)
    assertEquals(0, FindTunables.links(mapOf("pipeAckBytes" to -5.0)).pipeAckBytes)
  }

  /** Why: a build that hears neither keeps the system's own times on a link and asks the disk at every write, as every build before it. */
  @Test fun aLinkDropsADeadPhoneSoonerAndAsksTheDiskLessOnlyWhenToldTo() {
    val silent = FindTunables.links(emptyMap())
    assertEquals(0L, silent.deadAfterMs)
    assertEquals(0L, silent.freeCheckBytes)
    val told = FindTunables.links(mapOf("deadAfterMs" to 30_000.0, "freeCheckBytes" to 4_194_304.0))
    assertEquals(30_000L, told.deadAfterMs)
    assertEquals(4L * 1024 * 1024, told.freeCheckBytes)
    assertEquals(600_000L, FindTunables.links(mapOf("deadAfterMs" to 1e12)).deadAfterMs)
    assertEquals(64L * 1024 * 1024, FindTunables.links(mapOf("freeCheckBytes" to 1e12)).freeCheckBytes)
    assertEquals(0L, FindTunables.links(mapOf("deadAfterMs" to -1.0)).deadAfterMs)
  }
}
