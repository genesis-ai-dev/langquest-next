import Foundation

/**
 * A written file forced onto the stick or disk it is on. A file that is closed may still be only in the
 * phone's memory, or the stick's own: one pulled out right after "Saved" would lack it.
 */
enum Force {
  /** The storage failed or is gone, so the file is not there. */
  struct Failed: LocalizedError {
    let errno: Int32
    /** The system's own words, so a full stick is told from one pulled out (outcomeOf in backupPhone.native.ts). */
    var errorDescription: String? { "fsync: \(String(cString: strerror(errno)))" }
  }

  /** The storage itself failed, is full or went away; anything else is a file that cannot be forced. */
  private static let gone: Set<Int32> = [ENOENT, EIO, ENOSPC, ENXIO, ENODEV]

  /** True once the storage says the file is on it; false where it cannot say (a cloud app's folder). */
  static func file(_ uri: String) throws -> Bool {
    guard let url = URL(string: uri), url.isFileURL else { return false }
    let fd = open(url.path, O_RDONLY)
    guard fd >= 0 else {
      // Written and closed a moment ago, and not there now: the stick is out.
      if gone.contains(errno) { throw Failed(errno: errno) }
      return false
    }
    defer { close(fd) }
    // F_FULLFSYNC reaches past the stick's own memory; not every kind of storage takes it.
    if fcntl(fd, F_FULLFSYNC) == 0 || fsync(fd) == 0 { return true }
    let why = errno
    if gone.contains(why) { throw Failed(errno: why) }
    return false
  }
}
