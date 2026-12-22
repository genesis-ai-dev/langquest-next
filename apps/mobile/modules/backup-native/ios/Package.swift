// swift-tools-version:5.9
import PackageDescription

/**
 * The backup module's pure Swift (`Pure/`: scrypt's mixing) and its XCTest cases, which read
 * `../test-vectors.json` as the Kotlin's JUnit tests and vitest do. Only for tests: the podspec leaves
 * this file and `Tests/` out. On a Mac, `swift test` here.
 */
let package = Package(
  name: "BackupNative",
  platforms: [.iOS("15.1"), .macOS(.v12)],
  targets: [
    .target(name: "BackupNative", path: "Pure"),
    .testTarget(name: "BackupNativeTests", dependencies: ["BackupNative"], path: "Tests/BackupNativeTests"),
  ]
)
