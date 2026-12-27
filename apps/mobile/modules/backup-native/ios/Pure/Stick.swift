import Foundation

/**
 * The USB sticks in the iPhone, from the system's list of what is mounted (`getfsstat`). iOS has no
 * call that says one was plugged in; this one was seen to on an iPhone with iOS 27. Where it says
 * nothing, the app only shows less: the steps without the stick's name.
 */
enum Stick {
  /** Where iOS mounts a stick. A server added in Files is mounted beside it, under another name. */
  private static let place = "/LiveFiles/com.apple.filesystems.userfsd/"

  /** The name of each stick that is in, as Files shows it; empty for one whose name the system does not give. */
  static func names() -> [String] { names(in: mounted()) }

  static func names(in mounts: [(on: String, from: String)]) -> [String] {
    mounts.filter { $0.on.contains(place) }.map { name(from: $0.from) }
  }

  /** `apfs://disk6s1/IOS`: what follows the disk. */
  static func name(from source: String) -> String {
    guard let scheme = source.range(of: "://") else { return "" }
    let parts = source[scheme.upperBound...].split(separator: "/", maxSplits: 1)
    guard parts.count == 2 else { return "" }
    let name = String(parts[1])
    return name.removingPercentEncoding ?? name
  }

  private static func mounted() -> [(on: String, from: String)] {
    let count = getfsstat(nil, 0, MNT_NOWAIT)
    guard count > 0 else { return [] }
    // Room for one plugged in between the two calls.
    var list = Array(repeating: statfs(), count: Int(count) + 4)
    let got = getfsstat(&list, Int32(list.count * MemoryLayout<statfs>.stride), MNT_NOWAIT)
    return list.prefix(Int(max(got, 0))).map { (text($0.f_mntonname), text($0.f_mntfromname)) }
  }

  private static func text<T>(_ field: T) -> String {
    withUnsafeBytes(of: field) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
  }
}
