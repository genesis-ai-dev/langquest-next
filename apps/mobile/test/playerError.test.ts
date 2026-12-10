// Why: `playFail` alone could not say whether a run of failed plays was the
// network, a damaged file or a format the device cannot play. Each player now
// notes its cause as a fixed code (src/audio/playerErrorModel.ts), never the
// player's message; a code that stops matching turns every cause into one.
import { mediaErrorCode, PlaybackError, playerErrorCode, playRejectionCode } from '../src/audio/playerErrorModel';

describe('a player failure as a fixed code', () => {
  it('names a browser MediaError by its code, and anything else as other', () => {
    expect([1, 2, 3, 4].map(mediaErrorCode)).toEqual(['aborted', 'network', 'decode', 'unsupported']);
    expect(mediaErrorCode(0)).toBe('other');
    expect(mediaErrorCode(undefined)).toBe('other');
    expect(mediaErrorCode(null)).toBe('other');
  });

  it("takes the web recording player's own code first", () => {
    expect(playerErrorCode({ error: 'Playback error (code 2)', errorCode: 'decode' })).toBe('decode');
  });

  it("reads the MediaError code expo-audio's web player puts in its message, and nothing else of it", () => {
    expect(playerErrorCode({ error: 'Playback error (code 4)' })).toBe('unsupported');
    expect(playerErrorCode({ error: 'Playback error (code 2)' })).toBe('network');
    expect(playerErrorCode({ error: 'Playback error (code 2) at /path/of/someone.m4a' })).toBe('native');
  });

  it("calls a phone's player, which names no cause, native", () => {
    expect(playerErrorCode({ error: 'AVPlayerItem failed' })).toBe('native');
    expect(playerErrorCode({ error: null })).toBe('native');
  });

  it("names a refused play() by its DOMException, not its words", () => {
    expect(playRejectionCode('NotSupportedError')).toBe('unsupported');
    expect(playRejectionCode('NetworkError')).toBe('network');
    expect(playRejectionCode('TypeError')).toBe('other');
    expect(playRejectionCode(undefined)).toBe('other');
  });

  it('notes an error with its code and no message of the player', () => {
    const e = new PlaybackError('decode');
    expect(e.name).toBe('PlaybackError');
    expect(e.code).toBe('decode');
    expect(e.message).toBe('playback');
  });
});
