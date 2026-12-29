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
  private func link(_ registry: LinkRegistry, _ wrap: (Transport) -> Transport = { $0 }) throws -> LinkSession {
    let (here, there) = MemoryEnd.pair()
    let other = LinkSession(id: "other", kind: "test", transport: there, tune: LinkTunables(), roots: [root], freeBytes: { _ in Int64.max })
    let held = registry.adopt(wrap(here), kind: "test")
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

  /** The other phone hears this one, so it says a goodbye as it closes. */
  private func greet(_ here: LinkSession, _ other: LinkSession) throws {
    try here.send(Bytes.utf8("hello"))
    _ = try other.receive()
  }

  private func assertUnknown(_ registry: LinkRegistry, _ id: String) {
    XCTAssertThrowsError(try registry.get(id)) { XCTAssertEqual(($0 as? NearbyError)?.code, NearbyCode.LINK_UNKNOWN) }
  }
}
