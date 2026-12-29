package expo.modules.nearbylink

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.Callable
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** The goodbyes a stop says before the radios go (docs/nearby-sync-plan.md 5.12). `LinkRegistryTests.swift` holds the iPhone to the same. */
class LinkRegistryTest {
  @get:Rule val tmp = TemporaryFolder()
  private val pool = Executors.newCachedThreadPool()
  private val others = ArrayList<LinkSession>()
  private val outOfRange = CountDownLatch(1)

  @After fun tearDown() {
    outOfRange.countDown()
    others.forEach { it.close() }
    pool.shutdownNow()
  }

  private object Unheard : RadioEvents {
    override fun found(seen: Map<String, Any?>) {}
    override fun advert(heard: Map<String, Any?>) {}
    override fun formSalt(salt: String, rssi: Int) {}
    override fun salt(salt: String) {}
    override fun pipe(linkId: String, salt: String) {}
    override fun refused(hostId: String) {}
    override fun linkDown(linkId: String, code: NearbyCode) {}
    override fun findError(code: NearbyCode) {}
  }

  /** Once `stuck`, a write waits as one on a Bluetooth pipe does when the other phone went out of range. */
  private inner class OutOfRange(private val inner: Transport) : Transport by inner {
    @Volatile var stuck = false
    val writing = CountDownLatch(1)
    override val output: OutputStream = object : OutputStream() {
      override fun write(b: Int) = write(byteArrayOf(b.toByte()), 0, 1)
      override fun write(b: ByteArray, off: Int, len: Int) {
        if (stuck) {
          writing.countDown()
          outOfRange.await()
        }
        inner.output.write(b, off, len)
      }
      override fun flush() = inner.output.flush()
    }
  }

  /** Once `slow`, each write takes a while, as on a busy Bluetooth pipe. */
  private class Slow(private val inner: Transport, private val eachMs: Long) : Transport by inner {
    @Volatile var slow = false
    override val output: OutputStream = object : OutputStream() {
      override fun write(b: Int) = write(byteArrayOf(b.toByte()), 0, 1)
      override fun write(b: ByteArray, off: Int, len: Int) {
        if (slow) Thread.sleep(eachMs)
        inner.output.write(b, off, len)
      }
      override fun flush() = inner.output.flush()
    }
  }

  /** A link the registry holds, proven, and the other phone's end of it. */
  private fun link(registry: LinkRegistry, wrap: (Transport) -> Transport = { it }): LinkSession {
    val server = ServerSocket(0, 1, InetAddress.getLoopbackAddress())
    val accepted = pool.submit(Callable { server.accept() })
    val client = Socket(InetAddress.getLoopbackAddress(), server.localPort)
    val other = LinkSession("other", "test", SocketTransport(accepted.get(5, TimeUnit.SECONDS)), LinkTunables(), listOf(tmp.root), { Long.MAX_VALUE })
    server.close()
    val here = registry.adopt(wrap(SocketTransport(client)), "test")
    here.secure(ByteArray(32) { 1 }, ByteArray(32) { 2 })
    other.secure(ByteArray(32) { 2 }, ByteArray(32) { 1 })
    other.send(Bytes.utf8("ready"))
    here.receive()
    others.add(other)
    return other
  }

  /**
   * Why: a phone that was called cannot end a Bluetooth connection, so a phone whose LangQuest left
   * the screen without a goodbye left the other waiting a minute. And no link may stay up for one
   * phone that no longer answers, nor may it cost the others their goodbye.
   */
  @Test fun everyOtherPhoneHearsAGoodbyeAndOneOutOfRangeHoldsNothingUp() {
    val registry = LinkRegistry({ listOf(tmp.root) }, { LinkTunables() }, Unheard)
    lateinit var gone: OutOfRange
    val silent = link(registry) { OutOfRange(it).also { o -> gone = o } }
    val near = List(3) { link(registry) }
    gone.stuck = true

    val began = System.nanoTime()
    registry.sayGoodbyes(1_500)
    val tookMs = (System.nanoTime() - began) / 1_000_000

    for (other in near) assertNull(pool.submit(Callable { other.receive() }).get(5, TimeUnit.SECONDS))
    try {
      pool.submit(Callable { silent.receive() }).get(5, TimeUnit.SECONDS)
      fail("a phone out of range heard a goodbye")
    } catch (e: ExecutionException) {
      assertEquals(NearbyCode.LINK_DROPPED, (e.cause as NearbyException).code)
    }
    assertTrue("$tookMs ms", tookMs in 1_400..4_000)
  }

  /** Why: LangQuest can leave the screen as it already closes a link, and that goodbye is still on its way: cut, the other phone hears none. */
  @Test fun aStopLetsAGoodbyeAlreadyBeingSaidFinish() {
    val registry = LinkRegistry({ listOf(tmp.root) }, { LinkTunables() }, Unheard)
    lateinit var slow: OutOfRange
    val other = link(registry) { OutOfRange(it).also { o -> slow = o } }
    slow.stuck = true
    pool.submit { registry.get("link-1").close() }
    assertTrue(slow.writing.await(5, TimeUnit.SECONDS))
    val stop = pool.submit { registry.sayGoodbyes(10_000) }
    Thread.sleep(300)
    outOfRange.countDown()
    assertNull(pool.submit(Callable { other.receive() }).get(5, TimeUnit.SECONDS))
    stop.get(5, TimeUnit.SECONDS)
  }

  /** Why: seen on two emulators: the goodbye stood behind six messages, gave up after `byeWaitMs`, and the other phone heard nothing. */
  @Test fun theGoodbyeGoesNextNotBehindEveryMessageQueued() {
    val registry = LinkRegistry({ listOf(tmp.root) }, { LinkTunables(byeWaitMs = 100) }, Unheard)
    lateinit var busy: Slow
    val other = link(registry) { Slow(it, 300).also { s -> busy = s } }
    busy.slow = true
    val here = registry.get("link-1")
    val queued = List(10) { pool.submit { here.send(Bytes.utf8("page")) } }
    Thread.sleep(50)

    registry.sayGoodbyes(2_000)
    var came = 0
    while (pool.submit(Callable { other.receive() }).get(5, TimeUnit.SECONDS) != null) came += 1
    assertTrue("$came of 10 pages", came in 1..3)
    for (q in queued) try { q.get(5, TimeUnit.SECONDS) } catch (e: ExecutionException) { assertEquals(NearbyCode.LINK_CLOSED, (e.cause as NearbyException).code) }
  }

  /** Why: most stops find links whose other phones answer at once, and the radios go off then, not at the limit. */
  @Test fun aStopWaitsNoLongerThanTheGoodbyesTake() {
    val registry = LinkRegistry({ listOf(tmp.root) }, { LinkTunables() }, Unheard)
    val near = List(3) { link(registry) }
    val closing = near.map { other -> pool.submit(Callable { val end = other.receive(); other.close(); end }) }

    val began = System.nanoTime()
    registry.sayGoodbyes(20_000)
    assertTrue((System.nanoTime() - began) / 1_000_000 < 10_000)
    for (c in closing) assertNull(c.get(5, TimeUnit.SECONDS))
  }

  /**
   * Why: in Carl's test of three phones (2026-12-29) one called another that was sharing with the third. The answer,
   * `busy`, and the end of the link came before JavaScript asked for the next message, and the link was forgotten with
   * the answer in it: the phone read a broken connection, and waited longer to call again.
   */
  @Test fun whatTheOtherPhoneSaidLastIsReadAfterTheLinkEndedUntilItIsClosedHere() {
    val registry = LinkRegistry({ listOf(tmp.root) }, { LinkTunables() }, Unheard)
    val other = link(registry)
    val held = registry.get("link-1")
    greet(held, other)
    other.send(Bytes.utf8("busy"))
    other.close()
    held.awaitEnd(5_000)

    assertEquals("busy", String(registry.get("link-1").receive()!!))
    assertNull(registry.get("link-1").receive())
    registry.close("link-1")
    assertUnknown(registry, "link-1")
  }

  /** Why: a link nobody closes must not be kept for ever, nor one this phone ended, which has nothing more to read. */
  @Test fun onlyAFewLinksTheOtherPhoneEndedAreKept() {
    val registry = LinkRegistry({ listOf(tmp.root) }, { LinkTunables() }, Unheard)
    val ended = List(LinkRegistry.ENDED_KEPT + 1) { i ->
      val other = link(registry)
      val held = registry.get("link-${i + 1}")
      greet(held, other)
      other.close()
      held.awaitEnd(5_000)
      held.id
    }
    // Told of each end just before it is kept.
    Thread.sleep(100)
    assertUnknown(registry, ended.first())
    for (id in ended.drop(1)) assertNull(registry.get(id).receive())

    link(registry)
    val here = "link-${ended.size + 1}"
    registry.close(here)
    assertUnknown(registry, here)
  }

  /** The other phone hears this one, so it says a goodbye as it closes. */
  private fun greet(here: LinkSession, other: LinkSession) {
    here.send(Bytes.utf8("hello"))
    other.receive()
  }

  private fun assertUnknown(registry: LinkRegistry, id: String) {
    try {
      registry.get(id)
      fail("$id is still held")
    } catch (e: NearbyException) {
      assertEquals(NearbyCode.LINK_UNKNOWN, e.code)
    }
  }
}
