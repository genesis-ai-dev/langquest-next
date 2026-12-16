import XCTest
@testable import NearbyLink

final class TunablesTests: XCTestCase {
  private let base: [String: Any] = [
    "rotateMinMs": 240000.0, "rotateMaxMs": 360000.0, "scanStartGapMs": 6000.0, "scanRestartMs": 1500000.0, "connectRetries": 3.0, "connectable": "always",
  ]

  private func with(_ key: String, _ value: Any?) -> [String: Any] {
    var m = base
    m[key] = value
    return m
  }

  func testReadsWhatJavaScriptSends() throws {
    let t = try FindTunables.of(base)
    XCTAssertEqual(240000, t.rotateMinMs)
    XCTAssertNil(t.afterHearing)
    XCTAssertEqual(240000, t.rotationMs(0))
    XCTAssertEqual(300000, t.rotationMs(0.5))
    XCTAssertEqual(5_000, t.formSaltRepeatMs)
    XCTAssertEqual(15_000, t.connectTimeoutMs)
    XCTAssertEqual("low", t.advertiseInterval)
    XCTAssertEqual("low-latency", t.scanMode)
    let after = try FindTunables.of(with("connectable", ["mode": "after-hearing", "listenMs": 1000.0, "connectableMs": 20000.0] as [String: Any]))
    XCTAssertEqual(FindTunables.AfterHearing(listenMs: 1000, connectableMs: 20000), after.afterHearing)
    // Numbers come as whatever Swift type Expo made of them.
    XCTAssertEqual(3, try FindTunables.of(with("connectRetries", 3)).connectRetries)
    XCTAssertEqual(10, try FindTunables.of(with("connectRetries", NSNumber(value: 40))).connectRetries)
    XCTAssertEqual(800, try FindTunables.of(with("formSaltRepeatMs", 800.0)).formSaltRepeatMs)
  }

  func testRefusesBrokenBounds() {
    var missing = base
    missing.removeValue(forKey: "scanStartGapMs")
    for bad in [with("rotateMaxMs", 1.0), missing, with("connectable", "sometimes"), with("rotateMinMs", 0.0), with("scanRestartMs", -1.0), with("rotateMinMs", Double.nan)] {
      expectCode(NearbyCode.BAD_ARGUMENT) { _ = try FindTunables.of(bad) }
    }
  }

  func testLinkTunablesKeepTheirBounds() {
    let t = FindTunables.links(["queueMessages": 0.0, "fileChunk": 10.0])
    XCTAssertEqual(1, t.queueMessages)
    XCTAssertEqual(1024, t.fileChunk)
    XCTAssertEqual(1_000, t.byeDrainMs)
    XCTAssertEqual(10_000, FindTunables.links(["byeDrainMs": 60_000.0]).byeDrainMs)
    XCTAssertEqual(LinkTunables().pipeBytes, FindTunables.links([:]).pipeBytes)
  }

  /** Why: a build that hears nothing of them writes as every build before it did, acknowledged and at the phone's own pace. */
  func testAPipeGoesFasterOnlyWhenToldTo() {
    let silent = FindTunables.links([:])
    XCTAssertEqual(0, silent.pipeAckBytes)
    XCTAssertFalse(silent.pipeLowLatency)
    let told = FindTunables.links(["pipeAckBytes": 16384.0, "pipeLowLatency": true])
    XCTAssertEqual(16384, told.pipeAckBytes)
    XCTAssertTrue(told.pipeLowLatency)
    // Never so far ahead that it could pass the room a server keeps.
    XCTAssertEqual(LinkTunables().pipeBytes / 4, FindTunables.links(["pipeAckBytes": 1e9]).pipeAckBytes)
    XCTAssertEqual(16 * 1024, FindTunables.links(["pipeAckBytes": 1e9, "pipeBytes": 1.0]).pipeAckBytes)
    XCTAssertEqual(0, FindTunables.links(["pipeAckBytes": -5.0]).pipeAckBytes)
  }

  /** Why: a build that hears neither keeps the system's own times on a link and asks the disk at every write, as every build before it. */
  func testALinkDropsADeadPhoneSoonerAndAsksTheDiskLessOnlyWhenToldTo() {
    let silent = FindTunables.links([:])
    XCTAssertEqual(0, silent.deadAfterMs)
    XCTAssertEqual(0, silent.freeCheckBytes)
    let told = FindTunables.links(["deadAfterMs": 30_000.0, "freeCheckBytes": 4_194_304.0])
    XCTAssertEqual(30_000, told.deadAfterMs)
    XCTAssertEqual(4 * 1024 * 1024, told.freeCheckBytes)
    XCTAssertEqual(600_000, FindTunables.links(["deadAfterMs": 1e12]).deadAfterMs)
    XCTAssertEqual(64 * 1024 * 1024, FindTunables.links(["freeCheckBytes": 1e12]).freeCheckBytes)
    XCTAssertEqual(0, FindTunables.links(["deadAfterMs": -1.0, "freeCheckBytes": -1.0]).deadAfterMs)
  }
}
