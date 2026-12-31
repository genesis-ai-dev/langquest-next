import XCTest
@testable import BackupNative

final class ScryptTests: XCTestCase {
  private struct Vectors: Decodable {
    struct Mix: Decodable { let n: Int; let r: Int; let block: String; let mixed: String }
    let mix: [Mix]
  }

  private func bytes(_ hex: String) -> Data {
    let c = Array(hex)
    return Data(stride(from: 0, to: c.count, by: 2).map { UInt8(String(c[$0...($0 + 1)]), radix: 16)! })
  }

  func testMixesAsTheVectorsSay() throws {
    let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../../test-vectors.json")
    let vectors = try JSONDecoder().decode(Vectors.self, from: Data(contentsOf: file))
    XCTAssertGreaterThan(vectors.mix.count, 2)
    for v in vectors.mix { XCTAssertEqual(try Scrypt.mix(bytes(v.block), n: v.n, r: v.r), bytes(v.mixed), "n \(v.n), r \(v.r)") }
  }

  func testRefusesACostThatIsNone() {
    XCTAssertThrowsError(try Scrypt.mix(Data(count: 128), n: 15, r: 1))
    XCTAssertThrowsError(try Scrypt.mix(Data(count: 128), n: 16, r: 2))
  }
}
