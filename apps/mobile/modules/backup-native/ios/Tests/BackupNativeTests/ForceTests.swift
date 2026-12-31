import XCTest
@testable import BackupNative

final class ForceTests: XCTestCase {
  func testAWrittenFileIsForcedAndKeepsWhatItHolds() throws {
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("force \(UUID().uuidString).bin")
    defer { try? FileManager.default.removeItem(at: url) }
    try Data([1, 2, 3]).write(to: url)
    XCTAssertTrue(try Force.file(url.absoluteString))
    XCTAssertEqual(try Data(contentsOf: url), Data([1, 2, 3]))
  }

  func testAFileThatIsGoneIsSaidToBe() {
    XCTAssertThrowsError(try Force.file("file:///nowhere/at/all.bin")) { XCTAssertEqual($0.localizedDescription, "fsync: No such file or directory") }
  }

  func testWhatIsNotAFileHereCannotBeForced() throws {
    XCTAssertFalse(try Force.file("content://some/document"))
  }
}
