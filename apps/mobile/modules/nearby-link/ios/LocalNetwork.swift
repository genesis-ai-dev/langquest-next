import Foundation
import Network

/**
 * iOS's Local Network question (docs/decisions/2026-12-08-share-nearby-is-one-switch.md): asked when the person turns
 * Share nearby on, so that later, under the switch, two iPhones use Apple's direct Wi-Fi and an iPhone joins an Android's
 * Wi-Fi with nothing more to ask. iOS asks it the first time an app looks for devices on the local network, and gives no
 * way to read the answer, so this looks for itself: it advertises a one-time Bonjour service of the type `Info.plist`
 * declares and browses for that type. Seeing its own service is a yes; a browse or listener refused by policy is a no;
 * nothing by the deadline is not known (the question still up, or no network to browse on). Nothing is connected to:
 * the listener refuses every connection.
 *
 * Both look over Apple's direct Wi-Fi too (`includePeerToPeer`), as the link itself does (`Awdl`): a phone in the field
 * is on no Wi-Fi network, and with none to browse on the answer would stay not known, which keeps two iPhones off
 * direct Wi-Fi under the switch. The name is as an awdl host's (`Awdl.oneTimeName`), so the two cannot be told apart.
 */
enum LocalNetwork {
  static func ask(deadlineMs: Int64) -> String {
    let queue = DispatchQueue(label: "nearby-link.local-network")
    let name = Awdl.oneTimeName()
    let answer = Locked<String?>(nil)
    let done = DispatchSemaphore(value: 0)
    let finish: (String) -> Void = { a in
      let first = answer.with { (value: inout String?) -> Bool in
        if value != nil { return false }
        value = a
        return true
      }
      if first { done.signal() }
    }
    let listener: NWListener
    do {
      listener = try NWListener(using: NetLinks.tcp(peerToPeer: true))
    } catch {
      return "unknown"
    }
    listener.service = NWListener.Service(name: name, type: Awdl.serviceType)
    listener.newConnectionHandler = { $0.cancel() }
    listener.stateUpdateHandler = { state in
      if case let .failed(error) = state, NetLinks.refused(error) { finish("denied") }
      if case let .waiting(error) = state, NetLinks.refused(error) { finish("denied") }
    }
    let browsing = NWParameters()
    browsing.includePeerToPeer = true
    let browser = NWBrowser(for: .bonjour(type: Awdl.serviceType, domain: nil), using: browsing)
    browser.stateUpdateHandler = { state in
      switch state {
      case let .waiting(error), let .failed(error):
        if NetLinks.refused(error) { finish("denied") }
      default: break
      }
    }
    browser.browseResultsChangedHandler = { results, _ in
      for r in results {
        if case let .service(found, _, _, _) = r.endpoint, found == name { finish("granted") }
      }
    }
    listener.start(queue: queue)
    browser.start(queue: queue)
    _ = done.wait(timeout: .now() + .milliseconds(Int(max(0, deadlineMs))))
    browser.cancel()
    listener.cancel()
    return answer.get ?? "unknown"
  }
}
