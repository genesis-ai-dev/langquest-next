import Foundation

/**
 * The way back to a folder the person picked (Apple's security-scoped bookmark): the picker opens it
 * to the app only until the app closes, and a stick is out in between. It reaches that one folder,
 * for this app on this phone, and nothing else on the stick.
 */
enum Way {
  private static let lock = NSLock()
  /** The folders open to the app now, by address: opened until the app closes, as the picker's are. */
  private static var open: [String: URL] = [:]

  /** What to keep of a folder that is open to the app; nil when the system gives no way back to it. */
  static func keep(_ uri: String) -> String? {
    guard let url = URL(string: uri), url.isFileURL else { return nil }
    return try? url.bookmarkData().base64EncodedString()
  }

  /** The folder's address, open to the app; nil when its stick is out, or the folder is gone. */
  static func take(_ way: String) -> String? {
    guard let data = Data(base64Encoded: way) else { return nil }
    var stale = false
    guard let url = try? URL(resolvingBookmarkData: data, bookmarkDataIsStale: &stale) else { return nil }
    let opened = url.startAccessingSecurityScopedResource()
    guard (try? url.checkResourceIsReachable()) == true else {
      if opened { url.stopAccessingSecurityScopedResource() }
      return nil
    }
    lock.lock()
    defer { lock.unlock() }
    // A stick that was out and in again is opened anew, and the one before let go.
    let before = open.updateValue(url, forKey: url.absoluteString)
    before?.stopAccessingSecurityScopedResource()
    return url.absoluteString
  }
}
