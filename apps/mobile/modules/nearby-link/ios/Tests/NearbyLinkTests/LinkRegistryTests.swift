import Foundation
import XCTest
@testable import NearbyLink

/** The goodbyes a stop says before the radios go (docs/nearby-sync-plan.md 5.12), as `LinkRegistryTest.kt` holds Android to them. */
final class LinkRegistryTests: XCTestCase {
  private var others: [LinkSession] = []
  private var letGo: [() -> Void] = []
  private let root = FileManager.default.temporaryDirectory

  override func tearDown() {
    letGo.forEach { $0() }
    others.forEach { $0.close() }
    letGo = []
    others = []
  }

  private final class Unheard: RadioEvents {
    func found(_ seen: [String: Any]) {}
    func advert(_ heard: [String: Any]) {}
    func formSalt(_ salt: String, _ rssi: Int) {}
    func salt(_ salt: String) {}
    func pipe(_ linkId: String, _ salt: String) {}
    func refused(_ hostId: String) {}
    func linkDown(_ linkId: String, _ code: NearbyCode) {}
    func findError(_ code: NearbyCode) {}
  }

  /** Once `stuck`, a write waits as one on a Bluetooth pipe does when the other phone went out of range. */
  private final class OutOfRange: Transport {
    private let inner: Transport
    let stuck = Locked(false)
    let back = Future<Void>()
    let writing = Future<Void>()
    init(_ inner: Transport) { self.inner = inner }
    func read(_ buffer: inout [UInt8], _ offset: Int, _ count: Int) throws -> Int { try inner.read(&buffer, offset, count) }
    func write(_ bytes: [UInt8]) throws {
      if stuck.get {
        writing.complete(())
        try back.get()
      }
      try inner.write(bytes)
    }
    func setReadTimeout(_ ms: Int) { inner.setReadTimeout(ms) }
    func shutdownOutput() { inner.shutdownOutput() }
    func close() { inner.close() }
  }

  /** Once `slow`, each write takes a while, as on a busy Bluetooth pipe. */
  private final class Slow: Transport {
    private let inner: Transport
    private let each: TimeInterval
    let slow = Locked(false)
    init(_ inner: Transport, each: TimeInterval) {
      self.inner = inner
      self.each = each
    }
    func read(_ buffer: inout [UInt8], _ offset: Int, _ count: Int) throws -> Int { try inner.read(&buffer, offset, count) }
    func write(_ bytes: [UInt8]) throws {
      if slow.get { Thread.sleep(forTimeInterval: each) }
      try inner.write(bytes)
    }
    func setReadTimeout(_ ms: Int) { inner.setReadTimeout(ms) }
    func shutdownOutput() { inner.shutdownOutput() }
    func close() { inner.close() }
  }

  private let events = Unheard()

  private func registry(_ tune: LinkTunables = LinkTunables()) -> LinkRegistry {
    LinkRegistry(roots: { [root] in [root] }, tune: { tune }, events: events, freeBytes: { _ in Int64.max })
  }

  /** A link the registry holds, proven, and the other phone's end of it. */
  private func link(_ registry: LinkRegistry, kind: String = "test", _ wrap: (Transport) -> Transport = { $0 }) throws -> LinkSession {
    let (here, there) = MemoryEnd.pair()
    let other = LinkSession(id: "other", kind: "test", transport: there, tune: kind == "bluetooth" ? LinkTunables().overPipe() : LinkTunables(), roots: [root], freeBytes: { _ in Int64.max })
    let held = registry.adopt(wrap(here), kind: kind)
    try held.secure([UInt8](repeating: 1, count: 32), [UInt8](repeating: 2, count: 32))
    try other.secure([UInt8](repeating: 2, count: 32), [UInt8](repeating: 1, count: 32))
    try other.send(Bytes.utf8("ready"))
    _ = try held.receive()
    others.append(other)
    return other
  }

  /** The other phone's next answer, read on a thread of its own so that a missing goodbye fails the test and does not hang it. */
  private func next(_ other: LinkSession, then close: Bool = false) -> Future<[UInt8]?> {
    let f = Future<[UInt8]?>()
    Thread.detachNewThread {
      do {
        let end = try other.receive()
        if close { other.close() }
        f.complete(end)
      } catch { f.fail(error) }
    }
    return f
  }

  /**
   * Why: an iPhone that was called cannot end a Bluetooth connection, so a phone whose LangQuest left
   * the screen without a goodbye left the other waiting a minute. And no link may stay up for one
   * phone that no longer answers, nor may it cost the others their goodbye.
   */
  func testEveryOtherPhoneHearsAGoodbyeAndOneOutOfRangeHoldsNothingUp() throws {
    let registry = registry()
    var gone: OutOfRange?
    let silent = try link(registry) { t in
      let o = OutOfRange(t)
      gone = o
      return o
    }
    letGo.append { gone?.back.complete(()) }
    let near = try (0..<3).map { _ in try link(registry) }
    gone?.stuck.set(true)

    let began = nowMs()
    registry.sayGoodbyes(withinMs: 1_500)
    let tookMs = nowMs() - began

    for other in near { XCTAssertNil(try next(other).get(ms: 5_000, timeout: NearbyCode.PIPE_TIMEOUT)) }
    XCTAssertThrowsError(try next(silent).get(ms: 5_000, timeout: NearbyCode.PIPE_TIMEOUT)) { XCTAssertEqual(($0 as? NearbyError)?.code, NearbyCode.LINK_DROPPED) }
    XCTAssertTrue((1_400...4_000).contains(tookMs), "\(tookMs) ms")
  }

  /** Why: LangQuest can leave the screen as it already closes a link, and that goodbye is still on its way: cut, the other phone hears none. */
  func testAStopLetsAGoodbyeAlreadyBeingSaidFinish() throws {
    let registry = registry()
    var slow: OutOfRange?
    let other = try link(registry) { t in
      let o = OutOfRange(t)
      slow = o
      return o
    }
    let o = try XCTUnwrap(slow)
    letGo.append { o.back.complete(()) }
    o.stuck.set(true)
    let held = try registry.get("link-1")
    Thread.detachNewThread { held.close() }
    try o.writing.get(ms: 5_000, timeout: NearbyCode.PIPE_TIMEOUT)
    let stopped = Future<Void>()
    Thread.detachNewThread {
      registry.sayGoodbyes(withinMs: 10_000)
      stopped.complete(())
    }
    Thread.sleep(forTimeInterval: 0.3)
    o.back.complete(())
    XCTAssertNil(try next(other).get(ms: 5_000, timeout: NearbyCode.PIPE_TIMEOUT))
    try stopped.get(ms: 5_000, timeout: NearbyCode.PIPE_TIMEOUT)
  }

  /** Why: seen on two emulators: the goodbye stood behind six messages, gave up after `byeWaitMs`, and the other phone heard nothing. */
  func testTheGoodbyeGoesNextNotBehindEveryMessageQueued() throws {
    var tune = LinkTunables()
    tune.byeWaitMs = 100
    let registry = registry(tune)
    var busy: Slow?
    let other = try link(registry) { t in
      let s = Slow(t, each: 0.3)
      busy = s
      return s
    }
    busy?.slow.set(true)
    let here = try registry.get("link-1")
    let queued = (0..<10).map { _ in
      let f = Future<Void>()
      Thread.detachNewThread { do { f.complete(try here.send(Bytes.utf8("page"))) } catch { f.fail(error) } }
      return f
    }
    Thread.sleep(forTimeInterval: 0.05)

    registry.sayGoodbyes(withinMs: 2_000)
    var came = 0
    while try next(other).get(ms: 5_000, timeout: NearbyCode.PIPE_TIMEOUT) != nil { came += 1 }
    XCTAssertTrue((1...3).contains(came), "\(came) of 10 pages")
    for f in queued {
      do { try f.get(ms: 5_000, timeout: NearbyCode.PIPE_TIMEOUT) } catch { XCTAssertEqual((error as? NearbyError)?.code, NearbyCode.LINK_CLOSED) }
    }
  }

  /** Why: most stops find links whose other phones answer at once, and the radios go off then, not at the limit. */
  func testAStopWaitsNoLongerThanTheGoodbyesTake() throws {
    let registry = registry()
    let closing = try (0..<3).map { _ in next(try link(registry), then: true) }

    let began = nowMs()
    registry.sayGoodbyes(withinMs: 20_000)
    XCTAssertLessThan(nowMs() - began, 10_000)
    for c in closing { XCTAssertNil(try c.get(ms: 5_000, timeout: NearbyCode.PIPE_TIMEOUT)) }
  }

  /**
   * Why: in Carl's test of three phones (2026-12-29) one called another that was sharing with the third. The answer,
   * `busy`, and the end of the link came before JavaScript asked for the next message, and the link was forgotten with
   * the answer in it: the phone read a broken connection, and waited longer to call again.
   */
  func testWhatTheOtherPhoneSaidLastIsReadAfterTheLinkEndedUntilItIsClosedHere() throws {
    let registry = registry()
    let other = try link(registry)
    let held = try registry.get("link-1")
    try greet(held, other)
    try other.send(Bytes.utf8("busy"))
    other.close()
    held.awaitEnd(ms: 5_000)

    XCTAssertEqual(try registry.get("link-1").receive(), Bytes.utf8("busy"))
    XCTAssertNil(try registry.get("link-1").receive())
    registry.close("link-1")
    assertUnknown(registry, "link-1")
  }

  /** Why: a link nobody closes must not be kept for ever, nor one this phone ended, which has nothing more to read. */
  func testOnlyAFewLinksTheOtherPhoneEndedAreKept() throws {
    let registry = registry()
    let ended = try (0...LinkRegistry.endedKept).map { i in
      let other = try link(registry)
      let held = try registry.get("link-\(i + 1)")
      try greet(held, other)
      other.close()
      held.awaitEnd(ms: 5_000)
      return held.id
    }
    // Told of each end just before it is kept.
    Thread.sleep(forTimeInterval: 0.1)
    assertUnknown(registry, ended[0])
    for id in ended.dropFirst() { XCTAssertNil(try registry.get(id).receive()) }

    _ = try link(registry)
    let here = "link-\(ended.count + 1)"
    registry.close(here)
    assertUnknown(registry, here)
  }

  /** Counts the bytes of each write. */
  private final class Sizes: Transport {
    private let inner: Transport
    let largest = Locked(0)
    init(_ inner: Transport) { self.inner = inner }
    func read(_ buffer: inout [UInt8], _ offset: Int, _ count: Int) throws -> Int { try inner.read(&buffer, offset, count) }
    func write(_ bytes: [UInt8]) throws {
      largest.set(max(largest.get, bytes.count))
      try inner.write(bytes)
    }
    func setReadTimeout(_ ms: Int) { inner.setReadTimeout(ms) }
    func shutdownOutput() { inner.shutdownOutput() }
    func close() { inner.close() }
  }

  /**
   * Why: a goodbye goes after the piece of a file being written, and a stop waits two seconds for it. At the 13 KB a
   * second real phones reach over Bluetooth a 64 KB piece takes five, so the other phone would hear none and wait a minute.
   */
  func testAFileGoesInSmallPiecesOverBluetoothAndLargeOnesOverWifi() throws {
    let registry = registry()
    let file = root.appendingPathComponent("clip-\(UUID().uuidString)")
    try Data(count: 200_000).write(to: file)
    defer { try? FileManager.default.removeItem(at: file) }
    for (i, kind) in ["bluetooth", "wifi-direct"].enumerated() {
      var sizes: Sizes?
      let other = try link(registry, kind: kind) { t in
        let s = Sizes(t)
        sizes = s
        return s
      }
      let staging = root.appendingPathComponent("\(UUID().uuidString).nearby.part")
      defer { try? FileManager.default.removeItem(at: staging) }
      let came = Future<Int64>()
      Thread.detachNewThread { do { came.complete(try other.receiveFile("t", staging, maxBytes: 1_000_000, minFreeBytes: 0).size) } catch { came.fail(error) } }
      try registry.get("link-\(i + 1)").sendFile("t", file, 200_000)
      XCTAssertEqual(try came.get(ms: 5_000, timeout: NearbyCode.PIPE_TIMEOUT), 200_000)
      let largest = try XCTUnwrap(sizes).largest.get
      if kind == "bluetooth" { XCTAssertTrue((4_000...4_400).contains(largest), "\(largest) bytes") } else { XCTAssertGreaterThan(largest, 64_000) }
    }
  }

  /** A radio that takes all it is given at once and brings it at `perMs` bytes a millisecond. */
  private final class Greedy: Transport {
    private let inner: Transport
    private let road = DispatchQueue(label: "road")
    private let waiting = Locked(0)
    let most = Locked(0)
    private let perMs: Int
    init(_ inner: Transport, perMs: Int) { self.inner = inner; self.perMs = perMs }
    func read(_ buffer: inout [UInt8], _ offset: Int, _ count: Int) throws -> Int { try inner.read(&buffer, offset, count) }
    func write(_ bytes: [UInt8]) throws {
      let now = waiting.with { n -> Int in
        n += bytes.count
        return n
      }
      most.with { $0 = max($0, now) }
      road.async { [self] in
        Thread.sleep(forTimeInterval: Double(bytes.count / perMs) / 1000)
        // Counted off before it lands: the other end may answer, and the next piece go out, before this queue runs again.
        waiting.with { $0 -= bytes.count }
        try? inner.write(bytes)
      }
    }
    func setReadTimeout(_ ms: Int) { inner.setReadTimeout(ms) }
    func shutdownOutput() {}
    func close() { inner.close() }
  }

  /**
   * Why: seen on two emulators: an Android that was called handed its radio a whole recording in half a second, and its
   * goodbye reached the other phone six seconds later, after the recording. On real phones that is twenty.
   */
  func testAGoodbyeInTheMiddleOfAFileOverBluetoothGoesAheadOfTheRestOfIt() throws {
    let registry = registry()
    let file = root.appendingPathComponent("clip-\(UUID().uuidString)")
    try Data(count: 300_000).write(to: file)
    defer { try? FileManager.default.removeItem(at: file) }
    var radio: Greedy?
    let other = try link(registry, kind: "bluetooth") { t in
      let g = Greedy(t, perMs: 50)
      radio = g
      return g
    }
    let staging = root.appendingPathComponent("\(UUID().uuidString).nearby.part")
    defer { try? FileManager.default.removeItem(at: staging) }
    let came = Future<Void>(), sending = Future<Void>()
    Thread.detachNewThread { do { _ = try other.receiveFile("t", staging, maxBytes: 1_000_000, minFreeBytes: 0); came.complete(()) } catch { came.fail(error) } }
    let here = try registry.get("link-1")
    Thread.detachNewThread { do { try here.sendFile("t", file, 300_000); sending.complete(()) } catch { sending.fail(error) } }
    Thread.sleep(forTimeInterval: 0.5)
    registry.sayGoodbyes(withinMs: 2_000)
    other.awaitEnd(ms: 5_000)
    XCTAssertTrue(other.isEnded)
    // Nil for a goodbye alone: a link cut without one throws.
    XCTAssertNil(try other.receive())
    XCTAssertThrowsError(try came.get(ms: 5_000, timeout: NearbyCode.PIPE_TIMEOUT))
    XCTAssertThrowsError(try sending.get(ms: 5_000, timeout: NearbyCode.PIPE_TIMEOUT))
    XCTAssertLessThan(try XCTUnwrap(radio).most.get, 10_000)
  }

  /** The other phone hears this one, so it says a goodbye as it closes. */
  private func greet(_ here: LinkSession, _ other: LinkSession) throws {
    try here.send(Bytes.utf8("hello"))
    _ = try other.receive()
  }

  private func assertUnknown(_ registry: LinkRegistry, _ id: String) {
    XCTAssertThrowsError(try registry.get(id)) { XCTAssertEqual(($0 as? NearbyError)?.code, NearbyCode.LINK_UNKNOWN) }
  }
}
