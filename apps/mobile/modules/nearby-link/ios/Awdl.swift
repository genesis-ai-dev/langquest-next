import Foundation
import Network

/**
 * Apple's own direct Wi-Fi between two iPhones (docs/nearby-sync-plan.md section 7, phase 5), through
 * Network framework with peer-to-peer allowed, over TCP. The host's listener advertises a Bonjour
 * service under a one-time name JavaScript chose, of the type the app's `Info.plist` declares in
 * `NSBonjourServices`; it is on the air only while a link comes up. Anyone nearby could connect to
 * it, so the host hands up each connection in turn (`Hosted` with candidates), and only the one that
 * proves the attempt's keys becomes the link. The joiner connects to the service by its name.
 */
enum Awdl {
  /** The service type, fixed in `Info.plist`'s `NSBonjourServices`. */
  static let serviceType = "_nlink._tcp"
  /** Connections that may be coming up at once, each on a thread of its own: as many candidates as a `Hosted` holds. */
  static let comingMax = 4

  /** A Bonjour name for one use, as JavaScript's `awdlOptions` makes one: 12 of a to z and 0 to 9, so nothing in it marks the phone or the app. */
  static func oneTimeName() -> String {
    let letters = Array("abcdefghijklmnopqrstuvwxyz0123456789")
    var random = SystemRandomNumberGenerator()
    return String((0..<12).map { _ in letters.randomElement(using: &random)! })
  }

  /** A Bonjour name: 1 to 63 bytes of UTF-8. */
  static func check(_ name: String?) throws -> String {
    guard let name, !name.isEmpty, name.utf8.count <= 63 else { throw NearbyError(NearbyCode.BAD_ARGUMENT, "a service name is 1 to 63 bytes") }
    return name
  }

  /**
   * Listens under `name`, handing each connection to the `Hosted` it answers with, on a thread of its
   * own. The details are what JavaScript sends in `host`: the name, and the port the listener got.
   */
  static func host(
    id: String, name: String, deadlineMs: Int64, deadAfterMs: Int64, adopt: @escaping (Transport, Hosted) -> LinkSession, refused: @escaping (Hosted) -> Void
  ) throws -> (Hosted, [String: Any]) {
    let listener: NWListener
    do {
      listener = try NWListener(using: NetLinks.tcp(peerToPeer: true, deadAfterMs: deadAfterMs))
    } catch {
      throw NearbyError(NearbyCode.GROUP_FAILED, "could not listen")
    }
    listener.service = NWListener.Service(name: name, type: serviceType)
    let queue = DispatchQueue(label: "nearby-link.awdl")
    let up = Future<Void>()
    let lastError = Locked<NWError?>(nil)
    listener.stateUpdateHandler = { state in
      switch state {
      case .ready: up.complete(())
      case let .waiting(error):
        lastError.set(error)
        // Local Network access is off: waiting longer brings nothing, so the attempt ends now.
        if NetLinks.refused(error) { up.fail(NearbyError(NearbyCode.NO_PERMISSION, "Local Network access is off")) }
      case let .failed(error):
        lastError.set(error)
        up.fail(NearbyError(NetLinks.refused(error) ? NearbyCode.NO_PERMISSION : NearbyCode.GROUP_FAILED, "the service did not start"))
      case .cancelled: up.fail(NearbyError(NearbyCode.GROUP_FAILED, "the service was taken down"))
      default: break
      }
    }
    let hostedBox = Locked<Hosted?>(nil)
    // Connections coming up, not yet handed to `hosted`: anyone nearby may connect, so no more wait at once than it would take.
    let coming = Locked(0)
    listener.newConnectionHandler = { connection in
      let room = coming.with { (n: inout Int) -> Bool in
        if n >= comingMax { return false }
        n += 1
        return true
      }
      if !room { return connection.cancel() }
      // Each connection comes up on a thread of its own, so a slow one holds up no other.
      Thread {
        defer { coming.with { $0 -= 1 } }
        guard let hosted = hostedBox.get else { return connection.cancel() }
        let ready = Future<Void>()
        connection.stateUpdateHandler = { state in
          switch state {
          case .ready: ready.complete(())
          case .failed, .cancelled: ready.fail(NearbyError(NearbyCode.LINK_DROPPED, "the connection went"))
          default: break
          }
        }
        connection.start(queue: DispatchQueue(label: "nearby-link.connection"))
        do {
          try ready.get(ms: 10_000, timeout: NearbyCode.LINK_DROPPED)
          hosted.accept(NetTransport(connection))
        } catch {
          connection.stateUpdateHandler = nil
          connection.cancel()
        }
      }.start()
    }
    // Taking it down lets go of the listener's handler, which holds the network, so neither keeps the other.
    let hosted = Hosted(
      id: id, kind: "awdl", details: ["kind": "awdl", "ssid": name], stopAccepting: {
        listener.newConnectionHandler = nil
        listener.cancel()
        hostedBox.set(nil)
      }, teardown: {},
      adopt: adopt, refused: refused, candidates: true
    )
    hostedBox.set(hosted)
    listener.start(queue: queue)
    do {
      try up.get(ms: max(1, deadlineMs), timeout: NearbyCode.GROUP_FAILED)
    } catch {
      hosted.takeDown()
      if let e = error as? NearbyError, e.code == NearbyCode.GROUP_FAILED, NetLinks.refused(lastError.get) {
        throw NearbyError(NearbyCode.NO_PERMISSION, "Local Network access is off")
      }
      throw error as? NearbyError ?? NearbyError(NearbyCode.GROUP_FAILED, "the service did not start")
    }
    guard let port = listener.port?.rawValue else {
      hosted.takeDown()
      throw NearbyError(NearbyCode.GROUP_FAILED, "the service has no port")
    }
    return (hosted, ["kind": "awdl", "ssid": name, "port": Int(port)])
  }

  /** Connects to the service named `name`, trying again until the deadline. */
  static func join(name: String, deadlineMs: Int64, deadAfterMs: Int64, stopped: @escaping () -> Bool) throws -> NetTransport {
    let endpoint = NWEndpoint.service(name: name, type: serviceType, domain: "local.", interface: nil)
    return try NetLinks.connectBy(nowMs() + deadlineMs, { [endpoint] }, NetLinks.tcp(peerToPeer: true, deadAfterMs: deadAfterMs), stopped: stopped)
  }
}
