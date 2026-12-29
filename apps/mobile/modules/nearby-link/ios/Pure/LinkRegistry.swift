import Foundation

/** What the radios tell JavaScript, through the module's events. Tags and summaries are hex, other bytes base64url. */
protocol RadioEvents: AnyObject {
  func found(_ seen: [String: Any])
  func advert(_ heard: [String: Any])
  func formSalt(_ salt: String, _ rssi: Int)
  func salt(_ salt: String)
  func pipe(_ linkId: String, _ salt: String)
  func refused(_ hostId: String)
  func linkDown(_ linkId: String, _ code: NearbyCode)
  func findError(_ code: NearbyCode)
}

/**
 * Every link this module holds, by id (docs/nearby-sync-plan.md 5.12), as `LinkRegistry` in
 * `RadioKit.kt`. JavaScript names a link by the id it was given and nothing else. A link that ends
 * is reported once, and forgotten once JavaScript closes it.
 */
final class LinkRegistry {
  private let roots: () -> [URL]
  private let tune: () -> LinkTunables
  private weak var events: RadioEvents?
  private let freeBytes: (URL) -> Int64
  private let lock = NSLock()
  private var links: [String: LinkSession] = [:]
  /**
   * The last links the other phone ended, oldest first, until JavaScript closes each: what it said last, such as
   * `busy`, is still read (`LinkSession.receive`), however soon the end followed. A few at most, for one that is never closed.
   */
  private var endedByOther: [LinkSession] = []
  static let endedKept = 8
  private var ids = 0

  init(roots: @escaping () -> [URL], tune: @escaping () -> LinkTunables, events: RadioEvents, freeBytes: @escaping (URL) -> Int64 = Paths.freeBytes) {
    self.roots = roots
    self.tune = tune
    self.events = events
    self.freeBytes = freeBytes
  }

  func adopt(_ transport: Transport, kind: String, onGone: @escaping (LinkSession) -> Void = { _ in }) -> LinkSession {
    lock.lock()
    ids += 1
    let id = "link-\(ids)"
    lock.unlock()
    let session = LinkSession(id: id, kind: kind, transport: transport, tune: kind == "bluetooth" ? tune().overPipe() : tune(), roots: roots(), freeBytes: freeBytes) { [weak self] s, code in
      if let self {
        self.lock.lock()
        self.links.removeValue(forKey: s.id)
        if !s.isClosedHere { self.endedByOther = Array((self.endedByOther + [s]).suffix(Self.endedKept)) }
        self.lock.unlock()
      }
      onGone(s)
      self?.events?.linkDown(s.id, code)
    }
    lock.lock()
    links[id] = session
    lock.unlock()
    return session
  }

  func get(_ id: String) throws -> LinkSession {
    lock.lock()
    defer { lock.unlock() }
    guard let link = links[id] ?? endedByOther.first(where: { $0.id == id }) else { throw NearbyError(NearbyCode.LINK_UNKNOWN, "no such link") }
    return link
  }

  /** JavaScript is done with a link: its goodbye if it still stands, and nothing of it is kept. */
  func close(_ id: String) {
    lock.lock()
    let link = links[id]
    lock.unlock()
    link?.close()
    lock.lock()
    endedByOther.removeAll { $0.id == id }
    lock.unlock()
  }

  /**
   * Every link says its goodbye, all at the same time, and ends. This waits no longer than `withinMs`
   * for them together, and cuts whichever is not done then, as one whose other phone went out of range.
   */
  func sayGoodbyes(withinMs: Int64) {
    lock.lock()
    let all = Array(links.values)
    lock.unlock()
    let deadline = nowMs() + withinMs
    let going = all.map { link in
      let done = Future<Void>()
      Thread.detachNewThread {
        link.close(waitMs: withinMs)
        link.awaitEnd(ms: withinMs)
        done.complete(())
      }
      return done
    }
    for done in going { _ = try? done.get(ms: deadline - nowMs(), timeout: NearbyCode.INTERNAL) }
    for link in all { link.cut() }
  }

  func closeAll() {
    lock.lock()
    let all = Array(links.values)
    lock.unlock()
    for link in all { link.close() }
  }
}
