import type { Verify } from '@langquest-next/core/nearby';

/**
 * The seams between nearby sync and a platform (docs/nearby-sync-plan.md 5.12). A
 * radio and a platform's crypto get in as constructor arguments (decision 104),
 * and the fleet supplies a memory link in the same shape. Every call on a link
 * rejects with `OfflineError` on a drop.
 */

/** The native frame ceiling, on every kind of link. */
export const NEARBY_MESSAGE_MAX = 1024 * 1024;

export interface NearbyLink {
  readonly kind: 'wifi-direct' | 'hotspot' | 'awdl' | 'bluetooth' | 'memory';
  /** Whether it moves as many files as are wanted. False on 'bluetooth', which carries a few short recordings at most (`short-files`). */
  readonly canMoveFiles: boolean;
  /** One whole message, resolved when taken, so a full queue slows the sender. */
  send(message: Uint8Array): Promise<void>;
  /** The next whole message, in order, also one that came before the link ended. Null once the other side closed cleanly. */
  receive(): Promise<Uint8Array | null>;
  /** The opening: an exact number of raw bytes with no frame, before `secure`. */
  sendOpening(bytes: Uint8Array): Promise<void>;
  /** Null at the deadline, or once the other side has closed. */
  receiveOpening(size: number, deadlineMs: number): Promise<Uint8Array | null>;
  /** Encrypt everything from now on, both ways. Once per link, after the opening and before any message. */
  secure(keys: { send: Uint8Array; receive: Uint8Array }): Promise<void>;
  sendFile(file: { transferId: string; uri: string; size: number }): Promise<void>;
  receiveFile(file: { transferId: string; stagingUri: string; maxBytes: number; minFreeBytes: number }): Promise<{ size: number; sha256: string }>;
  cancelFile(transferId: string): Promise<void>;
  close(): Promise<void>;
}

export interface SeenPhone {
  peer: string;
  salt: string;
  r: string;
  tag: string;
  summary: string;
  echo: string;
  connectable: boolean;
  rssi?: number;
  /** The place in `scanKeys` of the key it matched. */
  scan: number;
  /**
   * Its scan response came as its name, not as a second UUID: an iPhone, which can put only service UUIDs and a name on
   * the air (2026-11-30). An Android connects to it; it never connects to an Android first (`NearbyRoom`'s `choose`).
   */
  viaName?: boolean;
}

/**
 * A teammate heard by its advert alone, with no scan response readable: an iPhone whose name, which
 * carries its response (2026-11-30), did not come whole (docs/nearby-sync-plan.md section 7, phase 5).
 * Known only by its salt until Hello: no tag, summary or echo.
 */
export interface HeardAdvert {
  peer: string;
  salt: string;
  connectable: boolean;
  rssi?: number;
  /** The place in `scanKeys` of the key it matched. */
  scan: number;
}

export interface NearbyCapabilities {
  sdk: number;
  advertise: boolean;
  directByName: boolean;
  band5: boolean;
  hotspot: boolean;
  joinHotspot: boolean;
  bluetoothOn: boolean;
  wifiOn: boolean;
  locationOn: boolean;
  /** False where this phone's advert goes out alone (an iPhone); left out, true. */
  scanResponse?: boolean;
  /** Apple's own direct Wi-Fi between two iPhones (phase 5). */
  awdl?: boolean;
  /** Joins an Android's Wi-Fi Direct group as a plain client, by name and passphrase, though it cannot host one (an iPhone). */
  joinDirect?: boolean;
}

/** Find's times and retries, all set from JavaScript so that the real-phone test can move them. */
export interface FindTunables {
  /** The jittered period of a rotation, below the stack's shortest own timer. */
  rotateMinMs: number;
  rotateMaxMs: number;
  /** Android reportedly allows 5 scan starts per 30 seconds and fails silently past it. */
  scanStartGapMs: number;
  /** A scan left running over 30 minutes is downgraded. */
  scanRestartMs: number;
  connectRetries: number;
  connectable: 'always' | { mode: 'after-hearing'; listenMs: number; connectableMs: number };
  /** One empty `ScanFilter`, the usual way round makers that hold back unfiltered scan results (section 11). */
  emptyScanFilter?: boolean;
  /** Android's advertising interval; `low` (100 ms) when left out. */
  advertiseInterval?: 'low' | 'medium' | 'high';
  /** Android's scan mode; `low-latency` when left out. */
  scanMode?: 'low-latency' | 'balanced' | 'low-power';
  /** A salt no key matched is handed up again only after this long. */
  formSaltRepeatMs?: number;
  /** How long one Bluetooth connection may take before `connectRetries` tries again. */
  connectTimeoutMs?: number;
}

/** No name or passphrase for a hotspot, because the system chooses them. For `awdl`, `ssid` is the one-time service name. */
export interface HostOptions {
  ssid?: string;
  passphrase?: string;
  band5: boolean;
}

/** The `host` message without its `t`. For `awdl`, `ssid` is the Bonjour service's one-time name. */
export interface HostDetails {
  kind: 'wifi-direct' | 'hotspot' | 'awdl' | 'bluetooth';
  ssid?: string;
  passphrase?: string;
  port?: number;
  band?: string;
  security?: string;
}

/** How phones find each other and bring up a link. A QR start uses only host and join. */
export interface NearbyRadio {
  capabilities(): Promise<NearbyCapabilities>;
  /** Advertises under `kFind`, its newest generation's, and scans for every key in `scanKeys`, newest first. `payload` is tag, summary and echo, 14 bytes. */
  startFind(args: { kFind: Uint8Array; scanKeys: Uint8Array[]; payload: Uint8Array; r: Uint8Array; tunables: FindTunables }): Promise<void>;
  /** A new scan response under a new mask, never a new salt. */
  updateFind(args: { payload: Uint8Array; r: Uint8Array }): Promise<void>;
  stopFind(): Promise<void>;
  /** True stops scanning while advertising carries on, for a session; false scans again (5.12, Find). */
  holdScan(held: boolean): Promise<void>;
  /** True once an opening passed on a pipe to this phone: rotation waits, and runs as soon as it is released (5.12, Rotation). */
  holdSalt(held: boolean): Promise<void>;
  onFound(hear: (seen: SeenPhone) => void): () => void;
  /** A teammate's advert heard alone, with no scan response (an iPhone's). A radio that cannot tell leaves it out. */
  onAdvert?(hear: (heard: HeardAdvert) => void): () => void;
  /** The salt of an advert of this form that no key in `scanKeys` matches. */
  onFormSalt(hear: (salt: string, rssi?: number) => void): () => void;
  /** This phone's salt, at each start and rotation. */
  onSalt(hear: (salt: string) => void): () => void;
  /** Someone connected; nothing is trusted until the opening checks. */
  onPipe(hear: (pipe: NearbyLink, salt: string) => void): () => void;
  /** Kind 'bluetooth'. */
  openPipe(peer: string, salt: string, scan: number): Promise<NearbyLink>;
  /**
   * The first connection takes the link, where the host's server is bound to the group's own
   * network (Wi-Fi Direct). Where it cannot be (a hotspot, whose address cannot be found
   * reliably, or `awdl`, whose service anyone nearby can reach), anyone else could connect
   * first, so `nextLink`
   * gives each later connection in turn, and the session tries every one: the link is the one
   * that proves the attempt's keys, and the rest are closed. It rejects once there will be no
   * more. A phone that connects after the link is settled is refused, and reported so the inviter
   * can be told. `takeDown` ends a group hosted for an attempt that was abandoned; a link it
   * already gave keeps running.
   */
  host(kind: 'wifi-direct' | 'hotspot' | 'awdl', opts: HostOptions): Promise<HostDetails & HostedGroup>;
  /** `deadlineMs`: how long it may take, the person's answer to a question among it; left out, the radio's own time. */
  join(kind: 'wifi-direct' | 'hotspot' | 'awdl', details: HostDetails, deadlineMs?: number): Promise<NearbyLink>;
  stopAll(): Promise<void>;
}

/** A group this phone hosts, as `host` answers. */
export interface HostedGroup {
  link: Promise<NearbyLink>;
  nextLink?(): Promise<NearbyLink>;
  onRefused(hear: () => void): () => void;
  takeDown(): Promise<void>;
}

/**
 * ML-KEM-768 (FIPS 203). A phone takes an encapsulation's randomness from the caller, since
 * Hermes has none of its own. A decapsulation key stays on this phone: nothing here is logged or sent.
 */
export interface NearbyMlKem768 {
  /** Encapsulation key (`public`, 1184 bytes), and the `secret` only `decapsulate` reads: on a phone the 2400-byte decapsulation key. */
  pair(): { secret: Uint8Array; public: Uint8Array };
  encapsulate(publicKey: Uint8Array, coins: Uint8Array): { cipherText: Uint8Array; sharedSecret: Uint8Array };
  decapsulate(cipherText: Uint8Array, secret: Uint8Array): Uint8Array;
}

/** What sync may not import: a platform's crypto, an argument to `NearbySession` and `SyncClient` (decision 104). */
export interface NearbyCrypto {
  /** This install's key. */
  publicKey: string;
  sign(message: Uint8Array): Promise<string>;
  verify: Verify;
  sha256(bytes: Uint8Array): Uint8Array;
  hmacSha256(key: Uint8Array, message: Uint8Array): Uint8Array;
  hkdfSha256(ikm: Uint8Array, salt: Uint8Array, info: string, length: number): Uint8Array;
  x25519Pair(): { secret: Uint8Array; public: Uint8Array };
  x25519(secret: Uint8Array, theirPublic: Uint8Array): Uint8Array;
  /** Every opening is X25519MLKEM768 (docs/decisions/2026-12-10-nearby-opens-only-with-x25519mlkem768.md). */
  mlkem768: NearbyMlKem768;
  randomBytes(size: number): Uint8Array;
}
