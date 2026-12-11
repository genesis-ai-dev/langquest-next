/**
 * The nearby module's codes (apps/mobile/modules/nearby-link/src/codes.ts, in its order): the
 * allowlist holds them, so a code is one of these or nothing. apps/mobile/test/nearbyDiagModel.test.ts
 * holds the two lists equal, since sync may not import the app. Apart from `nearbyDiag.ts`, so a
 * session's report can name a code without that file's records.
 */
export const NEARBY_DIAG_CODES = [
  'NOT_AVAILABLE', 'NO_PERMISSION', 'BLUETOOTH_OFF', 'WIFI_OFF', 'BAD_ARGUMENT', 'ADVERTISE_UNSUPPORTED', 'ADVERTISE_FAILED', 'SCAN_FAILED',
  'FIND_NOT_RUNNING', 'PEER_GONE', 'PIPE_FAILED', 'PIPE_TIMEOUT', 'P2P_UNSUPPORTED', 'GROUP_BUSY', 'GROUP_FAILED', 'HOTSPOT_NO_CHANNEL',
  'HOTSPOT_INCOMPATIBLE', 'HOTSPOT_TETHERING_DISALLOWED', 'HOTSPOT_FAILED', 'JOIN_FAILED', 'JOIN_TIMEOUT', 'HOST_TAKEN_DOWN', 'LINK_UNKNOWN',
  'LINK_CLOSED', 'LINK_DROPPED', 'TAG_FAILED', 'FRAME_TOO_LARGE', 'MESSAGE_TOO_LARGE', 'NOT_SECURED', 'ALREADY_SECURED', 'OPENING_AFTER_SECURE',
  'TRANSFER_BUSY', 'FILE_TOO_BIG', 'FILE_NO_SPACE', 'FILE_REFUSED', 'FILE_CANCELLED', 'FILE_UNREADABLE', 'FILE_WRITE_FAILED', 'FILE_SIZE_MISMATCH',
  'STAGING_REFUSED', 'STOPPED', 'INTERNAL'
] as const;

export type NearbyDiagCode = (typeof NEARBY_DIAG_CODES)[number];


/**
 * The native code an error carries: the app's adapter rejects a drop with an `OfflineError` whose
 * message is the code, and anything else with an error whose `code` is. Only a listed code counts.
 */
export function nearbyCodeOf(error: unknown): NearbyDiagCode | undefined {
  if (!(error instanceof Error)) return undefined;
  const code = (error as { code?: unknown }).code;
  const text = typeof code === 'string' ? code : error.message;
  return (NEARBY_DIAG_CODES as readonly string[]).includes(text) ? (text as NearbyDiagCode) : undefined;
}
