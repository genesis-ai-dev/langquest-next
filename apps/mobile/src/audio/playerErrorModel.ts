// Why a player could not play, as a fixed code for field diagnostics
// (docs/diagnostics.md): the players note it on the `expected` tally beside
// the `audio` tally's `playFail`, so a run of failures says whether the
// network, a damaged file or a format the device cannot play is the cause.
// Never the player's message. Pure, so it is tested (test/playerError.test.ts).

/** A browser's MediaError (aborted, network, decode, unsupported); `native` is a phone's player, which names no cause; `other` anything else. */
export type PlayerErrorCode = 'aborted' | 'network' | 'decode' | 'unsupported' | 'native' | 'other';

/** A browser's MediaError code (1 to 4) as a word. */
export function mediaErrorCode(code: number | null | undefined): PlayerErrorCode {
  switch (code) {
    case 1: return 'aborted';
    case 2: return 'network';
    case 3: return 'decode';
    case 4: return 'unsupported';
    default: return 'other';
  }
}

/**
 * A player status's error as a code: the code the web's recording player
 * gave it (recordingPlayer.web.ts), else the MediaError code expo-audio's
 * web player puts in its message, else `native`, a phone's player.
 */
export function playerErrorCode(status: { error: string | null; errorCode?: PlayerErrorCode }): PlayerErrorCode {
  if (status.errorCode) return status.errorCode;
  const web = /^Playback error \(code (\d)\)$/.exec(status.error ?? '');
  return web ? mediaErrorCode(Number(web[1])) : 'native';
}

/** A play() a browser refused for another reason than a tap: its DOMException's name as a code. */
export function playRejectionCode(name: string | undefined): PlayerErrorCode {
  if (name === 'NotSupportedError') return 'unsupported';
  if (name === 'NetworkError') return 'network';
  return 'other';
}

/** A player's status said it could not play: what is noted, by its code (no message). */
export class PlaybackError extends Error {
  override name = 'PlaybackError';
  constructor(readonly code: PlayerErrorCode | 'refused') {
    super('playback');
  }
}
