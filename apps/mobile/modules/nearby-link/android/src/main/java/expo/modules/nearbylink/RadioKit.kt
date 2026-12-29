package expo.modules.nearbylink

import android.content.Context
import android.net.wifi.p2p.WifiP2pConfig
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.ParcelFileDescriptor
import android.system.Os
import android.system.OsConstants
import androidx.annotation.RequiresApi
import java.io.File
import java.io.IOException
import java.net.BindException
import java.net.InetAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.security.SecureRandom
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import kotlin.concurrent.thread

/** Linux's numbers for keepalive's own times (`tcp(7)`), which `OsConstants` does not name. */
private const val TCP_KEEPIDLE = 4
private const val TCP_KEEPINTVL = 5
private const val TCP_KEEPCNT = 6

/**
 * Keepalive's own times on a link's socket (`LinkTunables.deadAfterMs`): a phone that went (out of
 * range, switched off) ends a quiet link within about that long, where the system's times wait two
 * hours. Keepalive asks only while nothing is on its way, so a reader that is slow ends nothing, and
 * a sender whose bytes go unanswered still waits on the system. At 0, or on a phone that will not
 * take the options, the system's times stay.
 */
@RequiresApi(Build.VERSION_CODES.O)
internal fun keepAliveWithin(socket: Socket, deadAfterMs: Long) {
  if (deadAfterMs <= 0) return
  val seconds = (deadAfterMs / 1000).coerceIn(3, 3_600).toInt()
  try {
    val held = ParcelFileDescriptor.fromSocket(socket) ?: return
    try {
      Os.setsockoptInt(held.fileDescriptor, OsConstants.IPPROTO_TCP, TCP_KEEPIDLE, (seconds / 3).coerceAtLeast(1))
      Os.setsockoptInt(held.fileDescriptor, OsConstants.IPPROTO_TCP, TCP_KEEPINTVL, (seconds / 6).coerceAtLeast(1))
      Os.setsockoptInt(held.fileDescriptor, OsConstants.IPPROTO_TCP, TCP_KEEPCNT, 4)
    } finally {
      held.close()
    }
  } catch (_: Exception) {
    // The system's own times stay.
  }
}

/** What the radios tell JavaScript, through the module's events. */
interface RadioEvents {
  fun found(seen: Map<String, Any?>)
  fun advert(heard: Map<String, Any?>)
  fun formSalt(salt: String, rssi: Int)
  fun salt(salt: String)
  fun pipe(linkId: String, salt: String)
  fun refused(hostId: String)
  fun linkDown(linkId: String, code: NearbyCode)
  fun findError(code: NearbyCode)
}

/**
 * Every link this module holds, by id (docs/nearby-sync-plan.md 5.12). JavaScript names a link by
 * the id it was given and nothing else. A link that ends is reported once, and forgotten once
 * JavaScript closes it.
 */
class LinkRegistry(
  private val roots: () -> List<File>,
  private val tune: () -> LinkTunables,
  private val events: RadioEvents,
) {
  private val links = ConcurrentHashMap<String, LinkSession>()

  /**
   * The last links the other phone ended, until JavaScript closes each: what it said last, such as `busy`, is still
   * read (`LinkSession.receive`), however soon the end followed. A few at most, for one that is never closed.
   */
  private val endedByOther = object : LinkedHashMap<String, LinkSession>() {
    override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, LinkSession>) = size > ENDED_KEPT
  }
  private val ids = AtomicLong()

  fun adopt(transport: Transport, kind: String, onGone: (LinkSession) -> Unit = {}): LinkSession {
    val id = "link-${ids.incrementAndGet()}"
    val session = LinkSession(id, kind, transport, if (kind == "bluetooth") tune().overPipe() else tune(), roots(), onEnded = { s, code ->
      // Kept before it is forgotten, so a read between the two finds it.
      synchronized(endedByOther) { if (!s.isClosedHere) endedByOther[s.id] = s }
      links.remove(s.id)
      try { onGone(s) } catch (_: Exception) {}
      events.linkDown(s.id, code)
    })
    links[id] = session
    return session
  }

  fun get(id: String): LinkSession = links[id] ?: synchronized(endedByOther) { endedByOther[id] } ?: throw NearbyException(NearbyCode.LINK_UNKNOWN, "no such link")

  /** JavaScript is done with a link: its goodbye if it still stands, and nothing of it is kept. */
  fun close(id: String) {
    links[id]?.close()
    synchronized(endedByOther) { endedByOther.remove(id) }
  }

  /**
   * Every link says its goodbye, all at the same time, and ends. This waits no longer than `withinMs`
   * for them together, and cuts whichever is not done then, as one whose other phone went out of range.
   */
  fun sayGoodbyes(withinMs: Long) {
    val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(withinMs)
    val going = links.values.map { link ->
      thread(isDaemon = true, name = "nearby-goodbye") {
        link.close(withinMs)
        link.awaitEnd(withinMs)
      }
    }
    for (t in going) {
      val left = TimeUnit.NANOSECONDS.toMillis(deadline - System.nanoTime())
      if (left > 0) t.join(left)
    }
    for (link in links.values) link.cut()
  }

  fun closeAll() {
    // Straight over the map, never `toList()`, which can throw when a link ends between its size and its first element.
    for (link in links.values) link.close()
  }

  companion object {
    /** Links the other phone ended that are kept for a last read. */
    const val ENDED_KEPT = 8
  }
}

/**
 * The radios, made only on Android 10 and later and only when JavaScript first asks: the module
 * does nothing at construction and names none of these classes in its fields. Find and the GATT
 * server run on one handler thread; connecting, hosting and joining block a background thread.
 *
 * A phone holds one Wi-Fi Direct group at a time, so Give the app (docs/nearby-sync-plan.md 14.5)
 * and nearby's groups, hosted or joined, never run at once: whichever comes second is refused
 * with GROUP_BUSY, counted from the moment it starts forming until its group is down.
 */
@RequiresApi(Build.VERSION_CODES.Q)
class RadioKit(
  private val context: Context,
  private val registry: LinkRegistry,
  private val tune: () -> LinkTunables,
  private val events: RadioEvents,
) {
  private val thread = HandlerThread("nearby-radio").apply { start() }
  private val handler = Handler(thread.looper)
  private val hosts = ConcurrentHashMap<String, Hosted>()
  private val hostIds = AtomicLong()
  /** Joins of the hotspot under way: its system dialog takes the app to the background, which must not stop it. */
  @Volatile var joiningHotspot = 0
    private set
  @Volatile private var findTune: FindTunables? = null

  private val pipes = GattServerPipes(context, tune) { transport, salt ->
    val link = registry.adopt(transport, "bluetooth")
    events.pipe(link.id, Bytes.b64url(salt))
  }

  private val find = BleFind(context, handler, pipes, object : BleFind.Events {
    override fun found(seen: Map<String, Any?>) = events.found(seen)
    override fun advert(heard: Map<String, Any?>) = events.advert(heard)
    override fun formSalt(salt: String, rssi: Int) = events.formSalt(salt, rssi)
    override fun salt(salt: String) = events.salt(salt)
    override fun failed(code: NearbyCode) = events.findError(code)
  })

  private val wifiDirect = WifiDirect(context, handler)
  private val hotspot = Hotspot(context, handler)
  private val random = SecureRandom()
  /** Held for the whole of a stop: a second stop, or a Find started during it, waits for its end. */
  private val stopping = Any()

  /** Guards the ones below: nearby's groups and Give the app's never at once. */
  private val groups = Any()
  /** Nearby's groups hosted or joined, and those forming. Hosts on Give the app's group are not among them. */
  private var nearbyGroups = 0
  /** Give the app's session, once it serves; it holds the group until it is closed. */
  private var giving: GiveApp? = null
  /**
   * Give the app's group, from when its session serves until the last hold on it lets go: the
   * session's, or a host or link Let someone in made on it (`hostOnGiveGroup`), which may outlive
   * the page. While it is up, no nearby group and no new Give the app can start.
   */
  private var giveGroup: GiveGroup? = null
  /** Give the app's group is forming. */
  private var giveForming = false
  /** Moves on at each stop, so a session that finishes forming after one is taken down at once. */
  private var giveStops = 0L
  /** The hosts in `hosts` made on Give the app's group: they hold that group, not a nearby one. */
  private val onGiveGroup = ConcurrentHashMap.newKeySet<String>()

  /** Whether Give the app's group is still up; forgets it once it has gone. Under `groups`. */
  private fun giveGroupUp(): Boolean {
    val g = giveGroup ?: return false
    if (g.isDown) giveGroup = null
    return !g.isDown
  }

  /** A nearby group may start forming: none while Give the app runs or its group is still up. */
  private fun claimNearby() = synchronized(groups) {
    if (giving?.isClosed == false || giveForming) throw NearbyException(NearbyCode.GROUP_BUSY, "Give the app holds the Wi-Fi Direct group")
    if (giveGroupUp()) throw NearbyException(NearbyCode.GROUP_BUSY, "Give the app's group still carries a link")
    nearbyGroups += 1
  }

  private fun releaseNearby() = synchronized(groups) { nearbyGroups -= 1 }

  /** Runs on the radio thread and waits for it. */
  private fun <T> onRadio(block: (CompletableFuture<T>) -> Unit): T {
    val f = CompletableFuture<T>()
    handler.post {
      try { block(f) } catch (e: Exception) { f.completeExceptionally(e) }
    }
    return await(f, 30_000, NearbyCode.INTERNAL)
  }

  fun startFind(kFind: ByteArray, scanKeys: List<ByteArray>, payload: ByteArray, r: ByteArray, tunables: FindTunables) {
    Radios.require(context)
    // A stop still saying goodbye would end this Find with the rest, so it finishes first.
    synchronized(stopping) {}
    findTune = tunables
    onRadio<Unit> { f -> find.start(kFind, scanKeys, payload, r, tunables) { e -> if (e == null) f.complete(Unit) else f.completeExceptionally(e) } }
  }

  fun updateFind(payload: ByteArray, r: ByteArray) = onRadio<Unit> { f -> find.update(payload, r); f.complete(Unit) }

  fun stopFind() = onRadio<Unit> { f -> find.stop(); f.complete(Unit) }

  fun holdScan(held: Boolean) = onRadio<Unit> { f -> find.holdScan(held); f.complete(Unit) }

  fun holdSalt(held: Boolean) = onRadio<Unit> { f -> find.holdSalt(held); f.complete(Unit) }

  /** A pipe to a phone heard under `scanKeys[scan]`, to the GATT service its salt names. */
  fun openPipe(peer: String, salt: String, scan: Int): LinkSession {
    Radios.require(context)
    val t = findTune ?: throw NearbyException(NearbyCode.FIND_NOT_RUNNING, "Find is not running")
    val key = onRadio<ByteArray?> { f -> f.complete(find.keyAt(scan)) } ?: throw NearbyException(NearbyCode.FIND_NOT_RUNNING, "no such key")
    val saltBytes = Bytes.unb64url(salt)?.takeIf { it.size == FindCodec.SALT_BYTES } ?: throw NearbyException(NearbyCode.BAD_ARGUMENT, "a salt is 6 bytes")
    try {
      val client = GattClientPipe(context, peer, key, saltBytes, tune())
      val transport = client.open(t.connectRetries, t.connectTimeoutMs)
      return registry.adopt(transport, "bluetooth")
    } finally {
      key.fill(0)
    }
  }

  fun host(kind: String, opts: Map<String, Any?>, deadlineMs: Long): Hosted {
    Radios.require(context, wifi = true, bluetooth = false)
    claimNearby()
    try {
      return hostClaimed(kind, opts, deadlineMs)
    } catch (e: Exception) {
      releaseNearby()
      throw e
    }
  }

  /** `host` once its group is counted; the group is released when it is taken down. */
  private fun hostClaimed(kind: String, opts: Map<String, Any?>, deadlineMs: Long): Hosted {
    val id = "host-${hostIds.incrementAndGet()}"
    // The link's end takes its group down; a hotspot candidate that never proved the keys does not.
    val adopt = { socket: Socket, hosted: Hosted ->
      keepAliveWithin(socket, tune().deadAfterMs)
      registry.adopt(SocketTransport(socket), kind) { s -> if (hosted.endTakesDown(s)) takeDown(hosted.id) }
    }
    val refused = { hosted: Hosted -> events.refused(hosted.id) }
    val hosted = when (kind) {
      "wifi-direct" -> {
        val ssid = opts["ssid"] as? String ?: throw NearbyException(NearbyCode.BAD_ARGUMENT, "a group needs a name")
        val passphrase = opts["passphrase"] as? String ?: throw NearbyException(NearbyCode.BAD_ARGUMENT, "a group needs a passphrase")
        wifiDirect.host(id, ssid, passphrase, opts["band5"] == true, deadlineMs, adopt, refused)
      }
      "hotspot" -> hotspot.host(id, deadlineMs, adopt, refused)
      else -> throw NearbyException(NearbyCode.BAD_ARGUMENT, "wifi-direct or hotspot")
    }
    hosts[id] = hosted
    return hosted
  }

  /** The group's next link: its only one on Wi-Fi Direct, each candidate in turn on a hotspot (Hosted). */
  fun hostLink(hostId: String): LinkSession = (hosts[hostId] ?: throw NearbyException(NearbyCode.HOST_TAKEN_DOWN, "no such group")).nextLink()

  /**
   * Takes down a group hosted for an attempt that was abandoned; a link it already gave keeps
   * running. A host on Give the app's group closes only its own listener and lets go of its hold
   * on that group (`GiveGroup.host`).
   */
  fun takeDown(hostId: String) {
    val hosted = hosts.remove(hostId) ?: return
    val onGive = onGiveGroup.remove(hostId)
    try { hosted.takeDown() } finally { if (!onGive) releaseNearby() }
  }

  fun join(kind: String, details: Map<String, Any?>, deadlineMs: Long): LinkSession {
    Radios.require(context, wifi = true, bluetooth = false)
    val ssid = details["ssid"] as? String ?: throw NearbyException(NearbyCode.BAD_ARGUMENT, "no network name")
    val port = (details["port"] as? Number)?.toInt()?.takeIf { it in 1..65535 } ?: throw NearbyException(NearbyCode.BAD_ARGUMENT, "no port")
    val passphrase = details["passphrase"] as? String
    claimNearby()
    val (socket, down) = try {
      joinGroup(kind, ssid, passphrase, details, port, deadlineMs)
    } catch (e: Exception) {
      releaseNearby()
      throw e
    }
    val gone = AtomicBoolean()
    val end = {
      if (gone.compareAndSet(false, true)) {
        try { down() } finally { releaseNearby() }
      }
    }
    keepAliveWithin(socket, tune().deadAfterMs)
    try {
      return registry.adopt(SocketTransport(socket), kind) { end() }
    } catch (e: Exception) {
      // Joined, but no link was made of it: leave the network and let the group go.
      try { socket.close() } catch (_: IOException) {}
      end()
      throw e
    }
  }

  private fun joinGroup(kind: String, ssid: String, passphrase: String?, details: Map<String, Any?>, port: Int, deadlineMs: Long): Pair<Socket, () -> Unit> =
    when (kind) {
      "wifi-direct" -> wifiDirect.join(ssid, passphrase ?: throw NearbyException(NearbyCode.BAD_ARGUMENT, "no passphrase"), port, deadlineMs)
      "hotspot" -> {
        joiningHotspot += 1
        try {
          hotspot.join(ssid, passphrase, details["security"] as? String, port, deadlineMs)
        } finally {
          joiningHotspot -= 1
        }
      }
      else -> throw NearbyException(NearbyCode.BAD_ARGUMENT, "wifi-direct or hotspot")
    }

  /**
   * Give the app (docs/nearby-sync-plan.md 14.5): forms a Wi-Fi Direct group under a fresh name
   * and passphrase, and serves `page` and the kept file on the group's own address. GROUP_BUSY
   * while nearby holds a group, a session already runs, or the last session's group still carries
   * a host or link of Let someone in's; STOPPED when a stop came while the group formed.
   */
  fun startGiveApp(page: ByteArray, kept: KeptFile, deadlineMs: Long): Map<String, Any?> {
    // Only Wi-Fi Direct's own permission: Give the app uses no Bluetooth (docs/nearby-sync-plan.md 14.5).
    Radios.requireWifiDirect(context)
    val stopsBefore = synchronized(groups) {
      if (giving?.isClosed == false || giveForming) throw NearbyException(NearbyCode.GROUP_BUSY, "Give the app is already running")
      if (giveGroupUp()) throw NearbyException(NearbyCode.GROUP_BUSY, "the last Give the app group still carries a link")
      if (nearbyGroups > 0) throw NearbyException(NearbyCode.GROUP_BUSY, "a nearby group holds Wi-Fi Direct")
      giveForming = true
      giveStops
    }
    val (session, group) = try {
      giveOnNewGroup(page, kept, deadlineMs)
    } catch (e: Exception) {
      synchronized(groups) { giveForming = false }
      throw e
    }
    val stillWanted = synchronized(groups) {
      giveForming = false
      (giveStops == stopsBefore).also {
        if (it) {
          giving = session
          giveGroup = group
        }
      }
    }
    if (stillWanted) watchGiveGroup(group)
    if (!stillWanted) {
      // Nothing else holds the group yet, so letting go of the session's hold takes it down.
      session.close()
      throw NearbyException(NearbyCode.STOPPED, "stopped while the group formed")
    }
    return session.details
  }

  /** A session serving on a new group, and the group, which the session holds until it closes. */
  private fun giveOnNewGroup(page: ByteArray, kept: KeptFile, deadlineMs: Long): Pair<GiveApp, GiveGroup> {
    val ssid = GiveNames.ssid(random)
    val passphrase = GiveNames.passphrase(random)
    // 2.4 GHz, which every phone that joins as plain Wi-Fi can see; some cannot see 5 GHz.
    val group = wifiDirect.form(ssid, passphrase, WifiP2pConfig.GROUP_OWNER_BAND_2GHZ, deadlineMs)
    // What takes the group down if serving on it fails: `GiveGroup`'s, once there is one, so its hosts go too.
    var downOnFailure: () -> Unit = group.down
    try {
      val peers = Subnet(group.address, groupPrefix(group.address))
      val shared = GiveGroup(ssid, passphrase, group.address, peers, group.down)
      downOnFailure = shared::takeDown
      val sessionHold = shared.hold() ?: throw NearbyException(NearbyCode.GROUP_FAILED, "the group went as it formed")
      val socket = giveSocket(group.address)
      var session: GiveApp? = null
      val server = try {
        InstallFileServer(
          socket, page, kept.name, kept.file, peers,
          // The group's interface goes when the group does; serving then stops, and so does the session.
          stillThere = { NetworkInterface.getByInetAddress(group.address) != null },
          onStopped = { session?.close() },
        )
      } catch (e: Exception) {
        try { socket.close() } catch (_: IOException) {}
        throw e
      }
      val details = mapOf("ssid" to ssid, "passphrase" to passphrase, "address" to group.address.hostAddress, "port" to socket.localPort)
      // Closing the session lets go of its hold: the group goes then unless Let someone in still holds it.
      val made = GiveApp(details, server, sessionHold) { group.joined(JOINED_WAIT_MS) }
      session = made
      server.start()
      return made to shared
    } catch (e: Exception) {
      try { downOnFailure() } catch (_: Exception) {}
      throw e as? NearbyException ?: NearbyException(NearbyCode.GROUP_FAILED, "could not serve on the group", e)
    }
  }

  /**
   * Looks every `GIVE_WATCH_MS`, on the radio thread, while Give the app's group is up: once its
   * interface has gone, the group is taken down with every host on it (`GiveGroup.watch`). The
   * page's server stops by itself then, but a let-in host would otherwise wait on a dead address,
   * holding Wi-Fi Direct busy, for as long as its code lasts.
   */
  private fun watchGiveGroup(group: GiveGroup) {
    val look = object : Runnable {
      override fun run() {
        if (group.watch { NetworkInterface.getByInetAddress(group.address) != null }) handler.postDelayed(this, GIVE_WATCH_MS)
      }
    }
    handler.postDelayed(look, GIVE_WATCH_MS)
  }

  /** The group's network prefix, from its own interface: only phones on that network are answered. */
  private fun groupPrefix(address: InetAddress): Int {
    val prefix = try {
      NetworkInterface.getByInetAddress(address)?.interfaceAddresses?.firstOrNull { it.address == address }?.networkPrefixLength?.toInt()
    } catch (e: IOException) {
      null
    }
    return prefix?.takeIf { it in 1..32 } ?: throw NearbyException(NearbyCode.GROUP_FAILED, "the group's network is not known")
  }

  /** Only on the group's own address, so nobody on another network this phone is on reaches the page. */
  private fun giveSocket(address: InetAddress): ServerSocket = try {
    ServerSocket(GIVE_PORT, GIVE_BACKLOG, address)
  } catch (e: BindException) {
    try {
      ServerSocket(0, GIVE_BACKLOG, address)
    } catch (e: IOException) {
      throw NearbyException(NearbyCode.GROUP_FAILED, "no port for the page", e)
    }
  }

  /** The session's status, or `GiveApp.IDLE`; outside the lock, since counting the group's phones may wait `JOINED_WAIT_MS`. */
  fun giveAppStatus(): Map<String, Any?> = synchronized(groups) { giving }?.status() ?: GiveApp.IDLE

  /**
   * Ends Give the app's session, or one still forming; nothing when there is none. The page stops
   * at once; the group stays while a host or link Let someone in made on it lives.
   */
  fun stopGiveApp() {
    val session = synchronized(groups) {
      giveStops += 1
      giving.also { giving = null }
    }
    session?.close()
  }

  /**
   * Let someone in on Give the app's group (docs/nearby-sync-plan.md 14.5): a host whose listener
   * is on the group's own address and a free port, under the group's name and passphrase, taken
   * with `hostLink` and ended with `takeDown` like any host (`GiveGroup.host`). Nothing forms, so
   * nothing waits for a deadline. HOST_TAKEN_DOWN with no session serving.
   */
  fun hostOnGiveGroup(): Hosted {
    val group = synchronized(groups) { giveGroup.takeIf { giving?.isClosed == false } }
      ?: throw NearbyException(NearbyCode.HOST_TAKEN_DOWN, "Give the app is not serving")
    val server = try {
      ServerSocket(0, 2, group.address)
    } catch (e: IOException) {
      throw NearbyException(NearbyCode.GROUP_FAILED, "no port on Give the app's group", e)
    }
    val id = "host-${hostIds.incrementAndGet()}"
    val hosted = group.host(
      id, server,
      adopt = { socket, gone ->
        keepAliveWithin(socket, tune().deadAfterMs)
        registry.adopt(SocketTransport(socket), "wifi-direct") { s -> gone(s) }
      },
      // The link's end takes its host down, as for any Wi-Fi Direct link; the group goes once nothing holds it.
      linkEnded = { h, s -> if (h.endTakesDown(s)) takeDown(h.id) },
      refused = { h -> events.refused(h.id) },
    ) ?: run {
      try { server.close() } catch (_: IOException) {}
      throw NearbyException(NearbyCode.HOST_TAKEN_DOWN, "Give the app's group went")
    }
    onGiveGroup.add(id)
    hosts[id] = hosted
    hosted.acceptLoop()
    // A stop of everything between the two lines above found no such host: this one goes now.
    if (group.isDown) {
      takeDown(id)
      throw NearbyException(NearbyCode.HOST_TAKEN_DOWN, "Give the app's group went")
    }
    return hosted
  }

  /** What Give the app's server answers at `/join`; nothing with no session. `link` is checked by the caller (`GiveJoin.ok`). */
  fun setGiveJoin(link: String?) {
    synchronized(groups) { giving }?.setJoin(link)
  }

  /**
   * Everything stops. Nobody finds this phone from the first moment. Then its links say goodbye,
   * for `GOODBYE_MS` at most, and only after that do their connections and groups go: a phone that
   * was called cannot end a Bluetooth connection (Android leaves that to the phone that called), so
   * without the goodbye the other phone would wait on a silent link until it gave up.
   */
  fun stopAll(): Unit = synchronized(stopping) {
    handler.post { try { find.quiet() } catch (_: Exception) {} }
    stopGiveApp()
    registry.sayGoodbyes(GOODBYE_MS)
    for (id in hosts.keys) takeDown(id)
    // Whatever still holds Give the app's group ends with it: a link Let someone in made on it closes below and in the module.
    synchronized(groups) { giveGroup.also { giveGroup = null } }?.takeDown()
    val stopped = CompletableFuture<Unit>()
    handler.post {
      try { find.stop() } catch (_: Exception) {}
      try { pipes.close() } catch (_: Exception) {}
      stopped.complete(Unit)
    }
    try { await(stopped, 5_000, NearbyCode.INTERNAL) } catch (_: Exception) {}
    findTune = null
  }

  fun quit() {
    stopAll()
    thread.quitSafely()
  }

  private companion object {
    /** The page's usual port, so its address reads the same each time, and where a new phone asks for the join link; any free one if it is taken. */
    const val GIVE_PORT = GiveJoin.PORT
    const val GIVE_BACKLOG = 8
    /**
     * How long a status waits for the framework's list of the group's phones before saying 0:
     * JavaScript asks about once a second, and the list usually comes in a few milliseconds.
     */
    const val JOINED_WAIT_MS = 500L
    /** How often a look checks that Give the app's group is still there, as the page's server does. */
    const val GIVE_WATCH_MS = 1_000L
    /** The longest a stop waits for the links' goodbyes, each behind one message on its way: JavaScript's own goodbye has as long. */
    const val GOODBYE_MS = 2_000L
  }
}
