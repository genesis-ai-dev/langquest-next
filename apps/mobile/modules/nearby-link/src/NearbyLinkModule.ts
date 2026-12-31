import { requireOptionalNativeModule, type NativeModule } from 'expo';
import { NEARBY_NATIVE_CODES, type NearbyNativeCode } from './codes';

/**
 * The nearby link's native module as JavaScript sees it (docs/nearby-sync-plan.md 5.9, 5.12,
 * and section 7's phase 5 for iPhones): mechanism only, in Kotlin on Android and Swift on an
 * iPhone. `nearbyLinkNative()` is null wherever the module is not in the build (the web, an
 * older binary under a newer update, a development client made before it), so a caller says "not
 * available" and nothing crashes. The adapter onto sync's `NearbyRadio` and `NearbyLink` is the
 * app's (`src/nearby/nearbyLink.native.ts`); this file only names what native offers. Byte
 * strings in events are base64url with no padding, tags and summaries hex (5.12).
 * apps/mobile/test/nearbyNative.test.ts holds the functions, the events and the codes here equal
 * to the Kotlin's and the Swift's.
 */

export { NEARBY_DROP_CODES, NEARBY_NATIVE_CODES, type NearbyNativeCode } from './codes';

/** `NearbyCapabilities` in packages/sync/src/nearbyLink.ts, with two facts the screen needs for its disabled row. */
export interface NativeCapabilities {
  sdk: number;
  bluetoothLe: boolean;
  advertise: boolean;
  directByName: boolean;
  band5: boolean;
  hotspot: boolean;
  joinHotspot: boolean;
  bluetoothOn: boolean;
  wifiOn: boolean;
  locationOn: boolean;
  /** Every runtime permission this phone needs is granted. */
  granted: boolean;
  /** False on an iPhone, whose advert goes out alone; Android leaves it out. */
  scanResponse?: boolean;
  /** Apple's own direct Wi-Fi between two iPhones; Android leaves it out. */
  awdl?: boolean;
  /** Joins an Android's Wi-Fi Direct group as a plain client (an iPhone); Android leaves it out. */
  joinDirect?: boolean;
}

/** `FindTunables` in packages/sync/src/nearbyLink.ts, as the module reads it. */
interface NativeFindTunables {
  rotateMinMs: number;
  rotateMaxMs: number;
  scanStartGapMs: number;
  scanRestartMs: number;
  connectRetries: number;
  connectable: 'always' | { mode: 'after-hearing'; listenMs: number; connectableMs: number };
  emptyScanFilter?: boolean;
  advertiseInterval?: 'low' | 'medium' | 'high';
  scanMode?: 'low-latency' | 'balanced' | 'low-power';
  formSaltRepeatMs?: number;
  connectTimeoutMs?: number;
}

/** A link's sizes and waits; each falls back to the module's own when left out. */
interface NativeLinkTunables {
  queueMessages?: number;
  fileChunk?: number;
  /** Over a Bluetooth pipe, the largest piece of a file in one frame, and how far its sender may be ahead of what the other phone said came. */
  pipeFileChunk?: number;
  pipeFileAhead?: number;
  fileWaitMs?: number;
  pipeBytes?: number;
  byeWaitMs?: number;
  /** How long a close reads on after its goodbye until the other side closes too, so the close is not a reset. */
  byeDrainMs?: number;
  /** A pipe asks for the short connection interval while it is open. False, as in a build from before it, leaves the phone's own. */
  pipeLowLatency?: boolean;
  /** A pipe's client writes without an acknowledgement but for one each this many bytes. 0, as in a build from before it, asks for every one. */
  pipeAckBytes?: number;
  /** How long a Wi-Fi link's other phone may give no sign of life before the link counts as gone. 0, as in a build from before it, leaves the system's own times. */
  deadAfterMs?: number;
  /** A file being received asks the disk what it has free once each this many bytes. 0, as in a build from before it, asks at every write. */
  freeCheckBytes?: number;
}

export interface NativeHosted {
  hostId: string;
  /** `awdl` only on an iPhone, whose `ssid` is then the Bonjour service's one-time name. */
  kind: 'wifi-direct' | 'hotspot' | 'awdl';
  ssid?: string;
  passphrase?: string;
  port: number;
  band?: string;
  security?: string;
}

/** The install file Give the app hands over (docs/nearby-sync-plan.md 14.5), kept in the app's own folder. */
interface NativeKeptFile {
  /** The carried build's name, as core's `carriedApkName` writes it. */
  name: string;
  size: number;
  /**
   * When its JavaScript was built (expo-updates' `commitTime` in the file's own manifest), in ms
   * since 1970; null when it cannot be read, and absent from a build before 2026-11-19.
   */
  builtMs?: number | null;
}
/** A Give the app session: the Wi-Fi Direct group the new phone joins, and the page's address on it. */
interface NativeGiving {
  ssid: string;
  passphrase: string;
  /** The group's own address, such as 192.168.49.1. */
  address: string;
  port: number;
}
/** What the page's server has done so far. */
interface NativeGiveStatus {
  serving: boolean;
  /** Bytes of the install file sent, over every request. */
  sent: number;
  /** The install file's size. */
  total: number;
  /** Requests that got the whole file to its end. */
  downloads: number;
  /** Requests answered, the page's and the file's. */
  asked: number;
  /** When the last request came, in epoch milliseconds; 0 before any. */
  lastAskedMs: number;
  /**
   * Phones in the group now, as Android's Wi-Fi Direct framework lists its clients (a phone that
   * joined as plain Wi-Fi from code 1 counts); 0 before any, with no session, or where it cannot tell.
   */
  joined: number;
}
/** `SeenPhone` in packages/sync/src/nearbyLink.ts, field for field. */
export interface NativeSeenPhone {
  peer: string;
  salt: string;
  r: string;
  tag: string;
  summary: string;
  echo: string;
  connectable: boolean;
  rssi?: number;
  scan: number;
  /** Its response came as its name: an iPhone's (2026-11-30). Older builds leave it out. */
  viaName?: boolean;
}

/** `HeardAdvert` in packages/sync/src/nearbyLink.ts: a teammate's advert with no scan response readable (an iPhone's). */
export interface NativeHeardAdvert {
  peer: string;
  salt: string;
  connectable: boolean;
  rssi?: number;
  scan: number;
}

// eslint-disable-next-line @typescript-eslint/consistent-type-definitions
export type NearbyLinkEvents = {
  onFound: (seen: NativeSeenPhone) => void;
  onAdvert: (heard: NativeHeardAdvert) => void;
  onFormSalt: (e: { salt: string; rssi?: number }) => void;
  onSalt: (e: { salt: string }) => void;
  /** Someone connected to this phone's pipe under `salt`; untrusted until its opening checks. */
  onPipe: (e: { linkId: string; salt: string }) => void;
  /** A second phone tried a group whose link was already taken. */
  onRefused: (e: { hostId: string }) => void;
  onLinkDown: (e: { linkId: string; code: NearbyNativeCode }) => void;
  onFindError: (e: { code: NearbyNativeCode }) => void;
};

export interface NearbyLinkNative extends NativeModule<NearbyLinkEvents> {
  capabilities(): Promise<NativeCapabilities>;
  /**
   * Whether every permission nearby needs is granted, asking where native asks: an iPhone shows its
   * Bluetooth prompt here, once, and only after the screen's line saying why. Android asks from
   * JavaScript, so there it only answers.
   */
  askPermission(): Promise<boolean>;
  /**
   * An iPhone's Local Network question (2026-12-08): asks it the first time, by looking for this phone's own one-time
   * Bonjour service, and answers once the person has, or `unknown` by the deadline. Once answered it asks nothing and
   * answers at once. Android has no such question and answers `granted` at once; the app asks only on an iPhone.
   */
  askLocalNetwork(deadlineMs: number): Promise<'granted' | 'denied' | 'unknown'>;
  configureLinks(tunables: NativeLinkTunables): Promise<void>;
  /** `scanKeys` is every key's 32 bytes end to end, newest first. `payload` is tag, summary and echo, 14 bytes; `r` 2. */
  startFind(kFind: Uint8Array, scanKeys: Uint8Array, payload: Uint8Array, r: Uint8Array, tunables: NativeFindTunables): Promise<void>;
  updateFind(payload: Uint8Array, r: Uint8Array): Promise<void>;
  stopFind(): Promise<void>;
  /** Stops scanning while advertising carries on, during a session; false scans again. */
  holdScan(held: boolean): Promise<void>;
  /** An opening passed on a pipe to this phone: rotation waits until it is released. */
  holdSalt(held: boolean): Promise<void>;
  /** A link id. */
  openPipe(peer: string, salt: string, scan: number): Promise<string>;
  host(kind: 'wifi-direct' | 'hotspot' | 'awdl', options: { ssid?: string; passphrase?: string; band5: boolean }, deadlineMs: number): Promise<NativeHosted>;
  /** The next link to reach a hosted group, a link id: its only one on Wi-Fi Direct, each connection in turn on a hotspot or awdl until one proves the keys; HOST_TAKEN_DOWN once there will be no more. */
  hostLink(hostId: string): Promise<string>;
  /** Takes down a group hosted for an abandoned attempt. */
  takeDown(hostId: string): Promise<void>;
  join(kind: 'wifi-direct' | 'hotspot' | 'awdl', details: { ssid?: string; passphrase?: string; port?: number; band?: string; security?: string }, deadlineMs: number): Promise<string>;
  sendOpening(linkId: string, bytes: Uint8Array): Promise<void>;
  receiveOpening(linkId: string, size: number, deadlineMs: number): Promise<Uint8Array | null>;
  secure(linkId: string, sendKey: Uint8Array, receiveKey: Uint8Array): Promise<void>;
  send(linkId: string, bytes: Uint8Array): Promise<void>;
  receive(linkId: string): Promise<Uint8Array | null>;
  sendFile(linkId: string, transferId: string, uri: string, size: number): Promise<void>;
  receiveFile(linkId: string, transferId: string, stagingUri: string, maxBytes: number, minFreeBytes: number): Promise<{ size: number; sha256: string }>;
  cancelFile(linkId: string, transferId: string): Promise<void>;
  closeLink(linkId: string): Promise<void>;
  stopAll(): Promise<void>;
  /**
   * Give the app (docs/nearby-sync-plan.md 14.5). Copies the install file a person chose in Check my
   * file (`uri`, the picker's content URI; anything else is BAD_ARGUMENT) into the app's own folder
   * under `name`, and keeps it only if it is this app's own: the same package and signing
   * certificates as the running app, and the runtime version `name`'s fingerprint says.
   * FILE_REFUSED for any other file, FILE_TOO_BIG past 1 GiB, FILE_NO_SPACE without room for it and
   * `minFreeBytes` more, FILE_UNREADABLE when it cannot be read or is not a plain file. Any file
   * kept before goes. Android only.
   */
  keepInstallFile(uri: string, name: string, minFreeBytes: number): Promise<NativeKeptFile>;
  /**
   * The name the provider gives the file at `uri` (a content URI; anything else is BAD_ARGUMENT),
   * as the system picker reads it, or null when it gives none. For the file a carrier's browser
   * hands the app with its Open, whose address holds no name. A build without it does not open the
   * app's own file type either (app.json), so its absence says the browser cannot hand the file over.
   * Android only.
   */
  installFileName(uri: string): Promise<string | null>;
  /** The install file kept, or null. */
  keptInstallFile(): Promise<NativeKeptFile | null>;
  /** Deletes the kept install file. */
  dropInstallFile(): Promise<void>;
  /**
   * Forms a Wi-Fi Direct group with a name and passphrase of native's choosing and serves `page`
   * (HTML) at `/` and the kept file at `/<name>` on the group's own address, until
   * `stopGiveApp`, `stopAll` or the app goes to the background. FILE_UNREADABLE with no kept
   * file; GROUP_BUSY while a nearby session hosts a group. Android 10 and later.
   */
  startGiveApp(page: string, deadlineMs: number): Promise<NativeGiving>;
  giveAppStatus(): Promise<NativeGiveStatus>;
  stopGiveApp(): Promise<void>;
  /**
   * Opens Android's share sheet with the kept install file, as an install file
   * (`application/vnd.android.package-archive`) under its own neutral name, read through this
   * module's FileProvider with a read grant for the app chosen, so Quick Share can send it.
   * Resolves once the sheet is shown; what the person picks is not known. FILE_UNREADABLE with no
   * kept file. Needs no radio and no permission. Android only.
   */
  shareInstallFile(): Promise<void>;
  /**
   * Let someone in on Give the app's running group, so a new phone that installed from it joins
   * with no third code (docs/nearby-sync-plan.md 14.5): a listener on the group's own address and
   * a port of its own, under the group's name and passphrase, as `kind: 'wifi-direct'`, taken
   * with `hostLink` and ended with `takeDown` like any host. The group stays up while this host or
   * its link lives, even once Give the app's page has stopped. HOST_TAKEN_DOWN with no Give the
   * app session serving. Android only.
   */
  hostOnGiveGroup(deadlineMs: number): Promise<NativeHosted>;
  /**
   * What Give the app's server answers at `/join`: this join link, for the new phone's LangQuest
   * to find (`findGiveJoin`) or the page's Join link to open; null answers 404 again. BAD_ARGUMENT
   * for anything but a `langquestnext://join?` link; nothing with no session. Android only.
   */
  setGiveJoin(link: string | null): Promise<void>;
  /**
   * The new phone: asks Give the app's server (its usual port, 8080) for its join link, through
   * each Wi-Fi network that may be a Give the app group: one whose gateway is 192.168.49.1,
   * Android's usual group owner, or one with no internet and a private gateway (Android 11's first
   * tethering module gives the owner a random `192.168.x.1`); never a router with working
   * internet. Null when there is no such network, no server or no link. Short timeouts, no prompt
   * and no permission. Android only.
   */
  findGiveJoin(): Promise<string | null>;
}

const native = requireOptionalNativeModule<NearbyLinkNative>('NearbyLink');

/** The module, or null where the build has none. */
export function nearbyLinkNative(): NearbyLinkNative | null {
  return native;
}

/** The code a native rejection carries, or null for anything else. */
export function nearbyCodeOf(error: unknown): NearbyNativeCode | null {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && (NEARBY_NATIVE_CODES as readonly string[]).includes(code) ? (code as NearbyNativeCode) : null;
}
