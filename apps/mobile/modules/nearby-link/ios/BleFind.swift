import CoreBluetooth
import Foundation

/** How long a start asked of Core Bluetooth may go without an answer before it counts as failed. */
private let startMs: Int64 = 10_000

/**
 * Find on an iPhone (docs/nearby-sync-plan.md 5.12, and section 7's phase 5): an advert holding one
 * service UUID worked out from `kFind` and a rotating salt, and nothing else, since Core Bluetooth
 * puts only a local name in a scan response and an iPhone's advert goes out alone; the same GATT
 * service as an Android serves, under UUIDs worked out from `kFind` and the salt; and a scan with no
 * filter, matched here against every key in `scanKeys`, so that only teammates and the salts of
 * adverts of this form go up. No name, no manufacturer or service data, and no fixed UUID anywhere.
 * Rotation stops the advert, swaps the GATT service and advertises under a new salt, on a jittered
 * period from JavaScript, and waits while a pipe that passed its opening holds the salt. One start
 * is asked of Core Bluetooth at a time (`starting`), so each answer is its own start's: a new name
 * or a rotation that comes due meanwhile waits for it.
 *
 * Neither manager exists until `askPermission` or `startFind`, since making one shows the Bluetooth
 * prompt. Every call and callback runs on `queue`. `kFind` and the scan keys live here only while
 * Find runs and are never logged. Nothing runs in the background: the app declares no background
 * mode, and the module stops everything when the app leaves the screen.
 */
final class BleFind: NSObject, CBCentralManagerDelegate, CBPeripheralManagerDelegate {
  private let queue: DispatchQueue
  private weak var events: RadioEvents?
  let pipes: GattServerPipes
  private(set) var central: CBCentralManager?
  private(set) var peripheral: CBPeripheralManager?
  /** Woken whenever a manager's state changes, for whoever waits on the prompt or the radio. */
  private let stateChanged = NSCondition()

  private var kFind: [UInt8]?
  private var matcher: FindMatcher?
  private var tune: FindTunables?
  private var payload = [UInt8](repeating: 0, count: FindCodec.payloadBytes)
  private var r = [UInt8](repeating: 0, count: FindCodec.rBytes)
  private var salt: [UInt8]?
  /** Every `r` given under the current salt: a mask is never used twice. */
  private var usedR = Set<String>()
  private var advertising = false
  /** What a start asked of Core Bluetooth is for: a rotation's new salt, with what waits on it, or a new name under the same salt (`update`). */
  private enum Start {
    case rotation(salt: [UInt8], done: (Bool) -> Void)
    case rename
  }
  /** The one start whose answer has not come. No other is asked for until it has, so an answer is never read as another's. */
  private var starting: Start?
  /** Ends a start whose answer never came (`startMs`). */
  private var startLate: DispatchWorkItem?
  /** A new name came while a start was under way: it goes on the air once that one has its answer. */
  private var renameDue = false
  private var saltHeld = false
  private var rotationDue = false
  private var rotating = false
  private var scanHeld = false
  private var scanning = false
  private var lastScanStart = Int64.min / 2
  /** Bluetooth went off while Find ran: said once, and Find comes back when it is on again. */
  private var offSaid = false
  private var heardResponses: [String: String] = [:]
  private var formSaltsAt: [String: Int64] = [:]
  private var advertsAt: [String: Int64] = [:]
  /** Teammates heard, so a pipe can be opened to one by its identifier. */
  private var heardPhones: [UUID: CBPeripheral] = [:]
  private var clients: [UUID: GattClientPipe] = [:]
  private var rotation: DispatchWorkItem?
  private var restart: DispatchWorkItem?
  private var startLater: DispatchWorkItem?
  private var random = SystemRandomNumberGenerator()

  init(queue: DispatchQueue, events: RadioEvents, pipes: GattServerPipes) {
    self.queue = queue
    self.events = events
    self.pipes = pipes
    super.init()
  }

  // ---- the managers --------------------------------------------------------------

  /** On `queue`. The first one made shows the Bluetooth prompt, once. */
  func makeCentral() {
    if central == nil {
      central = CBCentralManager(delegate: self, queue: queue, options: [CBCentralManagerOptionShowPowerAlertKey: false])
    }
  }

  /** On `queue`. */
  func makePeripheral() {
    if peripheral == nil {
      peripheral = CBPeripheralManager(delegate: self, queue: queue, options: [CBPeripheralManagerOptionShowPowerAlertKey: false])
    }
  }

  /** Off `queue`: waits up to `ms` for any manager's state to change. */
  func waitForState(_ ms: Int64) {
    stateChanged.lock()
    _ = stateChanged.wait(until: dateIn(ms))
    stateChanged.unlock()
  }

  /** Off `queue`: waits until both managers say where Bluetooth stands, and throws the code JavaScript shows a line for. */
  func requireOn(deadlineMs: Int64) throws {
    let deadline = nowMs() + deadlineMs
    while true {
      let (c, p) = queue.sync { (central?.state ?? .unknown, peripheral?.state ?? .unknown) }
      if c == .poweredOn && p == .poweredOn { return }
      if c == .unauthorized || p == .unauthorized { throw NearbyError(NearbyCode.NO_PERMISSION, "Bluetooth is not allowed") }
      if c == .unsupported || p == .unsupported { throw NearbyError(NearbyCode.NOT_AVAILABLE, "no Bluetooth LE") }
      if c == .poweredOff || p == .poweredOff { throw NearbyError(NearbyCode.BLUETOOTH_OFF, "Bluetooth is off") }
      // Unknown or resetting: the radio is settling, or the prompt is still up.
      if nowMs() >= deadline {
        if CBManager.authorization != .allowedAlways { throw NearbyError(NearbyCode.NO_PERMISSION, "Bluetooth is not allowed") }
        throw NearbyError(NearbyCode.BLUETOOTH_OFF, "Bluetooth did not come on")
      }
      waitForState(250)
    }
  }

  func centralManagerDidUpdateState(_ c: CBCentralManager) {
    stateChanged.lock()
    stateChanged.broadcast()
    stateChanged.unlock()
    if c.state != .poweredOn { scanning = false }
    radioChanged()
  }

  func peripheralManagerDidUpdateState(_ p: CBPeripheralManager) {
    stateChanged.lock()
    stateChanged.broadcast()
    stateChanged.unlock()
    if p.state != .poweredOn {
      advertising = false
      rotating = false
      // The answer to a start under way will not come: what waits on it hears no, and Bluetooth going off says its own code.
      dropStart()
      pipes.lost()
    }
    radioChanged()
  }

  /** Bluetooth went off or came back while Find ran. */
  private func radioChanged() {
    guard kFind != nil, let c = central, let p = peripheral else { return }
    if c.state == .poweredOn && p.state == .poweredOn {
      guard offSaid else { return }
      offSaid = false
      // The service and the advert went with the radio: they come back under a new salt.
      startScan()
      if !advertising && !rotating { startSet(newSalt()) { [weak self] ok in self?.advertFailed(ok) } }
    } else if !offSaid && (c.state == .poweredOff || p.state == .poweredOff || c.state == .unauthorized || p.state == .unauthorized) {
      offSaid = true
      events?.findError(c.state == .unauthorized || p.state == .unauthorized ? NearbyCode.NO_PERMISSION : NearbyCode.BLUETOOTH_OFF)
    }
  }

  // ---- Find ----------------------------------------------------------------------

  var isRunning: Bool { kFind != nil }

  /** On `queue`. Advertises under `kFind` and scans for every key in `scanKeys`, newest first. */
  func start(kFind: [UInt8], scanKeys: [[UInt8]], payload: [UInt8], r: [UInt8], tune: FindTunables, done: @escaping (NearbyError?) -> Void) {
    stop()
    if payload.count != FindCodec.payloadBytes || r.count != FindCodec.rBytes || kFind.count != 32 || scanKeys.isEmpty || scanKeys.contains(where: { $0.count != 32 }) {
      return done(NearbyError(NearbyCode.BAD_ARGUMENT, "Find's keys or payload"))
    }
    self.kFind = kFind
    matcher = FindMatcher(scanKeys)
    self.tune = tune
    self.payload = payload
    self.r = r
    startScan()
    restart?.cancel()
    if tune.scanRestartMs > 0 { restart = after(tune.scanRestartMs) { [weak self] in self?.restartScanNow() } }
    guard peripheral?.state == .poweredOn else {
      // A phone that cannot advertise still scans and connects (5.12, "The echo").
      return done(nil)
    }
    startSet(newSalt()) { ok in done(ok ? nil : NearbyError(NearbyCode.ADVERTISE_FAILED, "advertising did not start")) }
  }

  /**
   * On `queue`. Keeps a new payload and `r`, never a new salt, and puts the new scan response on the air as the advert's
   * name (`FindCodec.nameOf`, 2026-11-30), as the Kotlin puts a new one in its scan response: an iPhone cannot send a
   * scan response of its own. An `r` already given under this salt is skipped, as the Kotlin skips it.
   */
  func update(payload: [UInt8], r: [UInt8]) throws {
    if kFind == nil { throw NearbyError(NearbyCode.FIND_NOT_RUNNING, "Find is not running") }
    if payload.count != FindCodec.payloadBytes || r.count != FindCodec.rBytes { throw NearbyError(NearbyCode.BAD_ARGUMENT, "a payload is 14 bytes and r 2") }
    self.payload = payload
    if salt != nil && !usedR.insert(Bytes.hex(r)).inserted { return }
    self.r = r
    renameNow()
  }

  /**
   * On `queue`. The current name on the air under the current salt: the advert goes off and on again. While a start is
   * under way (a rotation's, which carries the name it finds as it starts, or an earlier name's) it waits for that
   * start's answer, so two starts never wait on Core Bluetooth at once.
   */
  private func renameNow() {
    guard let key = kFind, let s = salt, let p = peripheral, p.state == .poweredOn else { return }
    if rotating || starting != nil {
      renameDue = true
      return
    }
    p.stopAdvertising()
    beginStart(p, .rename, key, s)
  }

  /** On `queue`. While held, rotation waits; once released, a rotation that came due runs at once. */
  func holdSalt(_ held: Bool) {
    saltHeld = held
    if !held && rotationDue { rotateNow() }
  }

  /** On `queue`. While held, the scan stops and advertising carries on (5.12: a session notices nobody new). */
  func holdScan(_ held: Bool) {
    scanHeld = held
    if held { stopScan() } else { startScan() }
  }

  /** On `queue`: `quiet`, and the service of the pipes goes too. */
  func stop() {
    quiet()
    pipes.unserve()
  }

  /**
   * On `queue`. Find is over: nothing advertised, nothing scanned for. Pipes already open go on, so
   * their links can still say goodbye. The key goes first, so whatever this cuts short sees Find
   * stopped and says nothing.
   */
  func quiet() {
    var key = kFind
    kFind = nil
    if key != nil { Bytes.wipe(&key!) }
    rotation?.cancel()
    restart?.cancel()
    startLater?.cancel()
    rotation = nil
    restart = nil
    startLater = nil
    stopScan()
    stopAdvert()
    matcher?.clear()
    matcher = nil
    salt = nil
    usedR.removeAll()
    heardResponses.removeAll()
    formSaltsAt.removeAll()
    advertsAt.removeAll()
    heardPhones.removeAll()
    saltHeld = false
    rotationDue = false
    rotating = false
    scanHeld = false
    offSaid = false
    dropStart()
  }

  /** On `queue`. The key a pipe to a phone heard under `scanKeys[scan]` is opened with. */
  func keyAt(_ scan: Int) -> [UInt8]? { matcher?.keyAt(scan) }

  // ---- advertising ---------------------------------------------------------------

  private func newSalt() -> [UInt8] { (0..<FindCodec.saltBytes).map { _ in UInt8.random(in: UInt8.min...UInt8.max, using: &random) } }

  private func after(_ ms: Int64, _ body: @escaping () -> Void) -> DispatchWorkItem {
    let item = DispatchWorkItem(block: body)
    queue.asyncAfter(deadline: .now() + .milliseconds(Int(min(ms, Int64(Int32.max)))), execute: item)
    return item
  }

  private func startSet(_ newSalt: [UInt8], _ done: @escaping (Bool) -> Void) {
    guard let key = kFind, let p = peripheral, p.state == .poweredOn else { return done(false) }
    rotating = true
    pipes.serve(p, key, newSalt) { [weak self] served in
      guard let self else { return }
      if self.kFind == nil {
        // Stopped while this salt's service was being added: `stop` unserved before it was up.
        self.pipes.unserve()
        return done(false)
      }
      if !served {
        self.rotating = false
        return done(false)
      }
      self.salt = newSalt
      self.usedR = [Bytes.hex(self.r)]
      self.beginStart(p, .rotation(salt: newSalt, done: done), key, newSalt)
    }
  }

  /** On `queue`. Asks Core Bluetooth to advertise under the salt `s`, with the name of now, and keeps what its answer is for. */
  private func beginStart(_ p: CBPeripheralManager, _ what: Start, _ key: [UInt8], _ s: [UInt8]) {
    starting = what
    // The advert reads the payload and `r` of now, so no newer name waits.
    renameDue = false
    startLate?.cancel()
    startLate = after(startMs) { [weak self] in self?.startEnded(ok: false) }
    p.startAdvertising(advertisement(key, s))
  }

  /** On `queue`. Forgets the start under way with no word to JavaScript: Find stopped, or Bluetooth went off. What waited on a rotation hears no. */
  private func dropStart() {
    let waiting = starting
    starting = nil
    startLate?.cancel()
    startLate = nil
    renameDue = false
    if case let .rotation(_, done)? = waiting { done(false) }
  }

  /**
   * The advert under `salt`: its id, and as its name the scan response an Android sends in a second UUID
   * (`FindCodec.nameOf`, 2026-11-30), under the current `r` and payload.
   */
  private func advertisement(_ key: [UInt8], _ salt: [UInt8]) -> [String: Any] {
    [
      CBAdvertisementDataServiceUUIDsKey: [CBUUID(nsuuid: FindCodec.uuidOf(FindCodec.advertId(key, salt)))],
      CBAdvertisementDataLocalNameKey: FindCodec.nameOf(FindCodec.scanResponse(key, salt, r, payload)),
    ]
  }

  func peripheralManagerDidStartAdvertising(_ p: CBPeripheralManager, error: Error?) {
    // Find stopped while this start was on its way: the advert it began goes off.
    if kFind == nil { return p.stopAdvertising() }
    startEnded(ok: error == nil)
  }

  /**
   * On `queue`. The answer to the one start under way, or its time running out with none. An answer with no start
   * waiting (one that came after its time) says nothing. Then whatever waited on this start runs: a rotation that came
   * due, else a newer name.
   */
  private func startEnded(ok: Bool) {
    guard let what = starting else { return }
    starting = nil
    startLate?.cancel()
    startLate = nil
    switch what {
    case .rename:
      // A new name under the same salt: no rotation waits on it. One that would not start leaves the next `update` to try.
      advertising = ok
    case let .rotation(started, done):
      rotating = false
      guard ok else {
        advertising = false
        events?.findError(NearbyCode.ADVERTISE_FAILED)
        return done(false)
      }
      advertising = true
      events?.salt(Bytes.b64url(started))
      scheduleRotation()
      done(true)
    }
    // `done` may have stopped Find.
    if kFind == nil { return }
    if rotationDue && !saltHeld {
      rotateNow()
    } else if renameDue {
      renameNow()
    }
  }

  private func stopAdvert() {
    advertising = false
    if peripheral?.state == .poweredOn { peripheral?.stopAdvertising() }
  }

  private func scheduleRotation() {
    guard let t = tune else { return }
    rotation?.cancel()
    rotation = after(t.rotationMs(Double.random(in: 0..<1, using: &random))) { [weak self] in self?.rotateNow() }
  }

  /** A new salt: the advert stops, the GATT service is swapped, and the advert starts again under the new salt. */
  private func rotateNow() {
    if kFind == nil || rotating { return }
    // Held by a pipe, or a new name's start is under way: releasing the salt, or that start's answer, runs it.
    if saltHeld || starting != nil {
      rotationDue = true
      return
    }
    rotationDue = false
    // Also after a new name that would not start: a new salt is the next try, and a rotation is never left unscheduled.
    stopAdvert()
    startSet(newSalt()) { [weak self] ok in self?.advertFailed(ok) }
  }

  /** A new salt's advert did not start while Find still runs and Bluetooth is on: JavaScript hears it. Bluetooth going off says its own code. */
  private func advertFailed(_ ok: Bool) {
    if !ok && kFind != nil && peripheral?.state == .poweredOn { events?.findError(NearbyCode.ADVERTISE_FAILED) }
  }

  // ---- scanning ------------------------------------------------------------------

  private func startScan() {
    guard let t = tune, !scanning, !scanHeld, kFind != nil else { return }
    // Android's limit on scan starts, kept so the two phones answer to the same tunables.
    let wait = lastScanStart + t.scanStartGapMs - nowMs()
    if wait > 0 {
      startLater?.cancel()
      startLater = after(wait) { [weak self] in self?.startScan() }
      return
    }
    guard let c = central, c.state == .poweredOn else { return }
    c.scanForPeripherals(withServices: nil, options: [CBCentralManagerScanOptionAllowDuplicatesKey: true])
    scanning = true
    lastScanStart = nowMs()
  }

  private func stopScan() {
    startLater?.cancel()
    startLater = nil
    if !scanning { return }
    scanning = false
    if central?.state == .poweredOn { central?.stopScan() }
  }

  private func restartScanNow() {
    guard let t = tune else { return }
    if scanning {
      stopScan()
      startScan()
    }
    restart = after(t.scanRestartMs) { [weak self] in self?.restartScanNow() }
  }

  func centralManager(_ c: CBCentralManager, didDiscover p: CBPeripheral, advertisementData ad: [String: Any], rssi: NSNumber) {
    guard let m = matcher else { return }
    guard let services = ad[CBAdvertisementDataServiceUUIDsKey] as? [CBUUID], !services.isEmpty else { return }
    let uuids = services.map { [UInt8]($0.data) }
    // An iPhone's name is its scan response (`FindCodec.nameOf`, 2026-11-30); anything else besides the UUIDs is not this form.
    let name = ad[CBAdvertisementDataLocalNameKey] as? String
    let other = ad[CBAdvertisementDataManufacturerDataKey] != nil
      || !((ad[CBAdvertisementDataServiceDataKey] as? [CBUUID: Data])?.isEmpty ?? true)
      || !((ad[CBAdvertisementDataSolicitedServiceUUIDsKey] as? [CBUUID])?.isEmpty ?? true)
      || !((ad[CBAdvertisementDataOverflowServiceUUIDsKey] as? [CBUUID])?.isEmpty ?? true)
    let connectable = (ad[CBAdvertisementDataIsConnectable] as? NSNumber)?.boolValue ?? false
    let peer = p.identifier.uuidString
    switch m.hear(uuids, otherData: other, name: name) {
    case let .match(scan, salt, response, viaName):
      keep(p)
      let saltText = Bytes.b64url(salt)
      let rText = Bytes.b64url(response.r)
      // The same response heard again tells JavaScript nothing; a new one comes at each tick.
      if heardResponses[peer] == "\(saltText):\(rText)" { return }
      if heardResponses.count > 512 { heardResponses.removeAll() }
      heardResponses[peer] = "\(saltText):\(rText)"
      events?.found([
        "peer": peer,
        "salt": saltText,
        "r": rText,
        "tag": Bytes.hex(response.tag),
        "summary": Bytes.hex(response.summary),
        "echo": Bytes.b64url(response.echo),
        "connectable": connectable,
        "rssi": rssi.intValue,
        "scan": scan,
        "viaName": viaName,
      ])
    case let .advert(scan, salt):
      keep(p)
      // The same advert, heard again and again with no response, tells JavaScript nothing new.
      let saltText = Bytes.b64url(salt)
      let now = nowMs()
      if let at = advertsAt[saltText], now - at < (tune?.formSaltRepeatMs ?? 5_000) { return }
      if advertsAt.count > 512 { advertsAt.removeAll() }
      advertsAt[saltText] = now
      events?.advert(["peer": peer, "salt": saltText, "connectable": connectable, "rssi": rssi.intValue, "scan": scan])
    case let .formSalt(salt):
      let saltText = Bytes.b64url(salt)
      let now = nowMs()
      if let at = formSaltsAt[saltText], now - at < (tune?.formSaltRepeatMs ?? 5_000) { return }
      if formSaltsAt.count > 512 { formSaltsAt.removeAll() }
      formSaltsAt[saltText] = now
      events?.formSalt(saltText, rssi.intValue)
    case nil:
      break
    }
  }

  private func keep(_ p: CBPeripheral) {
    if heardPhones[p.identifier] == nil && heardPhones.count >= 256 { heardPhones.removeAll() }
    heardPhones[p.identifier] = p
  }

  // ---- pipes to phones heard -----------------------------------------------------

  /** On `queue`. The phone heard as `peer`, which Core Bluetooth names by an identifier of its own. */
  func phone(_ peer: String) throws -> (CBCentralManager, CBPeripheral) {
    guard let c = central else { throw NearbyError(NearbyCode.FIND_NOT_RUNNING, "Find is not running") }
    if c.state != .poweredOn { throw NearbyError(NearbyCode.BLUETOOTH_OFF, "Bluetooth is off") }
    guard let id = UUID(uuidString: peer) else { throw NearbyError(NearbyCode.BAD_ARGUMENT, "not a phone heard") }
    if let p = heardPhones[id] { return (c, p) }
    guard let p = c.retrievePeripherals(withIdentifiers: [id]).first else { throw NearbyError(NearbyCode.PEER_GONE, "that phone is not here") }
    return (c, p)
  }

  /** On `queue`. */
  func register(_ client: GattClientPipe, _ id: UUID) { clients[id] = client }

  /** On `queue`. Only this client, if it is still the one for that phone. */
  func unregister(_ client: GattClientPipe, _ id: UUID) {
    if clients[id] === client { clients.removeValue(forKey: id) }
  }

  func centralManager(_ c: CBCentralManager, didConnect p: CBPeripheral) { clients[p.identifier]?.didConnect() }

  func centralManager(_ c: CBCentralManager, didFailToConnect p: CBPeripheral, error: Error?) { clients[p.identifier]?.didFail(NearbyCode.PIPE_FAILED) }

  func centralManager(_ c: CBCentralManager, didDisconnectPeripheral p: CBPeripheral, error: Error?) { clients[p.identifier]?.didDisconnect() }

  // ---- the GATT server's callbacks -----------------------------------------------

  func peripheralManager(_ p: CBPeripheralManager, didAdd service: CBService, error: Error?) { pipes.added(service, ok: error == nil) }

  func peripheralManager(_ p: CBPeripheralManager, central: CBCentral, didSubscribeTo characteristic: CBCharacteristic) {
    pipes.subscribed(central, characteristic)
  }

  func peripheralManager(_ p: CBPeripheralManager, central: CBCentral, didUnsubscribeFrom characteristic: CBCharacteristic) {
    pipes.unsubscribed(central, characteristic)
  }

  func peripheralManager(_ p: CBPeripheralManager, didReceiveWrite requests: [CBATTRequest]) { pipes.writes(p, requests) }

  func peripheralManager(_ p: CBPeripheralManager, didReceiveRead request: CBATTRequest) { p.respond(to: request, withResult: .readNotPermitted) }

  func peripheralManagerIsReady(toUpdateSubscribers p: CBPeripheralManager) { pipes.ready() }

  /** On `queue`: the managers let go, as the module goes. */
  func release() {
    stop()
    central?.delegate = nil
    peripheral?.delegate = nil
    central = nil
    peripheral = nil
  }

  /** On `queue`: every client pipe goes, for `stopAll`. */
  func dropClients() {
    let all = Array(clients.values)
    clients.removeAll()
    for client in all { client.didFail(NearbyCode.LINK_CLOSED) }
  }
}
