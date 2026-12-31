import XCTest
@testable import BackupNative

final class WayTests: XCTestCase {
  private func folder() throws -> URL {
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("way \(UUID().uuidString)", isDirectory: true)
    try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
    return url
  }

  func testAFolderIsReachedAgain() throws {
    let url = try folder()
    defer { try? FileManager.default.removeItem(at: url) }
    let way = try XCTUnwrap(Way.keep(url.absoluteString))
    for _ in 1...2 {
      let taken = try XCTUnwrap(Way.take(way))
      XCTAssertEqual(URL(string: taken)?.resolvingSymlinksInPath().path, url.resolvingSymlinksInPath().path)
    }
  }

  func testAFolderThatIsGoneIsNot() throws {
    let url = try folder()
    let way = try XCTUnwrap(Way.keep(url.absoluteString))
    try FileManager.default.removeItem(at: url)
    XCTAssertNil(Way.take(way))
  }

  func testWhatIsNoFolderHereHasNoWay() {
    XCTAssertNil(Way.keep("content://some/document"))
    XCTAssertNil(Way.keep("file:///nowhere/at/all/"))
    XCTAssertNil(Way.take("not base64"))
    XCTAssertNil(Way.take("AAAA"))
  }
}
