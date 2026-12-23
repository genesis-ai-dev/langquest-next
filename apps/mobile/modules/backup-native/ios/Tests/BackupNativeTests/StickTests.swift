import XCTest
@testable import BackupNative

final class StickTests: XCTestCase {
  func testAStickIsToldFromThePhoneAndFromAServer() {
    let place = "/private/var/mobile/Library/LiveFiles"
    XCTAssertEqual(Stick.names(in: [
      (on: "/", from: "com.apple.os.update-0@/dev/disk2s1"),
      (on: "/private/var", from: "/dev/disk2s2"),
      (on: place, from: "lifs://fskitd@57092/LiveFiles"),
      (on: "\(place)/com.apple.filesystems.smbclientd/1", from: "smb://server/share"),
      (on: "\(place)/com.apple.filesystems.userfsd/2C1B5775-C89D-4221-95DE-3822D8497BB2", from: "apfs://disk6s1/IOS")
    ]), ["IOS"])
  }

  func testItsNameIsWhatFollowsTheDisk() {
    XCTAssertEqual(Stick.name(from: "exfat://disk6s1/MY%20STICK"), "MY STICK")
    XCTAssertEqual(Stick.name(from: "msdos://disk6s1/50% off"), "50% off")
    XCTAssertEqual(Stick.name(from: "msdos://disk6s1/"), "")
    XCTAssertEqual(Stick.name(from: "msdos://disk6s1"), "")
    XCTAssertEqual(Stick.name(from: "/dev/disk6s1"), "")
  }

  func testTheSystemIsAsked() {
    // A Mac mounts none there; that it answers at all is what is checked.
    XCTAssertEqual(Stick.names(), [])
  }
}
