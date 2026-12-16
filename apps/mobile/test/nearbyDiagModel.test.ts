import { NEARBY_DIAG_BLOCKED, NEARBY_DIAG_CODES, NEARBY_ROOM_MS_CAP } from '@langquest-next/sync/nearby';
import { NEARBY_RUN_LIMIT_MS } from '../src/nearby/nearbyRunModel';
import { NEARBY_NATIVE_CODES } from '../modules/nearby-link/src/codes';
import { findRecordDue, NEARBY_FIND_RECORD_EVERY_MS, nearbyBlockedOf, type NearbyBlocked } from '../src/nearby/nearbyDiagModel';

// What Share nearby tells diagnostics about the screen and the module (docs/diagnostics.md).

describe('nearby diagnostics in the app', () => {
  it('the allowlist holds exactly the module\'s codes, in its order', () => {
    // Why: a code the module adds and the allowlist lacks would be dropped silently on the phone and the server.
    expect([...NEARBY_DIAG_CODES]).toEqual([...NEARBY_NATIVE_CODES]);
  });

  it('a room record runs no longer than a disguised phone may, so its length cannot mark a disguise', () => {
    // Why: the room caps every record's length at this; a run limit past it would leave a worn
    // phone's run-limit stop at a length no plain record has.
    expect(NEARBY_ROOM_MS_CAP).toBe(NEARBY_RUN_LIMIT_MS);
  });

  it('every reason the screen can give is one the allowlist keeps', () => {
    // No typecheck reads this folder (apps/mobile/tsconfig.json leaves `test` out), so `limited` was missed here until an
    // audit found the allowlist dropped it (2026-12-04): the run-time check below is what holds the two equal.
    const every: Record<NearbyBlocked, true> = {
      'not-in-build': true, 'android-too-old': true, 'no-bluetooth-le': true, 'no-wifi-direct': true, 'no-key': true, 'no-certificate': true, 'read-only': true,
      'bluetooth-off': true, 'wifi-off': true, 'location-off': true, 'permission-approximate': true, 'permission-blocked': true, limited: true
    };
    expect(Object.keys(every).sort()).toEqual([...NEARBY_DIAG_BLOCKED].sort());
  });

  it('says why the screen cannot run: its reason, a radio off, then permissions refused', () => {
    expect(nearbyBlockedOf('loading', ['bluetooth'], 'blocked')).toBeNull();
    expect(nearbyBlockedOf('no-certificate', ['bluetooth'], 'blocked')).toBe('no-certificate');
    expect(nearbyBlockedOf('android-too-old', [], 'none')).toBe('android-too-old');
    expect(nearbyBlockedOf(null, ['wifi', 'location'], 'blocked')).toBe('wifi-off');
    expect(nearbyBlockedOf(null, [], 'blocked')).toBe('permission-blocked');
    expect(nearbyBlockedOf(null, [], 'approximate')).toBe('permission-approximate');
    // A prompt still to come is not a refusal.
    expect(nearbyBlockedOf(null, [], 'needed')).toBeNull();
    expect(nearbyBlockedOf(null, [], 'granted')).toBeNull();
    // No certificate, and the Worker answered the ask 429: its own word, which the allowlist keeps.
    expect(nearbyBlockedOf('limited', [], 'granted')).toBe('limited');
    expect(NEARBY_DIAG_BLOCKED).toContain('limited');
  });

  // 2026-12-04 (decision 235 as amended): sharing while LangQuest is open rests a minute after Find fails and tries again,
  // so a phone whose scan keeps failing would write a record a minute, and weeks offline would fill its queue.
  it('records Find failing while LangQuest is open once for each language and code, then once an hour', () => {
    const last = new Map<string, number>();
    const t0 = 1_000_000;
    expect(findRecordDue(last, 'o/L1|SCAN_FAILED', t0)).toBe(true);
    // A minute later, after a rest, it fails again: not recorded.
    expect(findRecordDue(last, 'o/L1|SCAN_FAILED', t0 + 60_000)).toBe(false);
    // Another code, or another language, is its own.
    expect(findRecordDue(last, 'o/L1|ADVERTISE_FAILED', t0 + 60_000)).toBe(true);
    expect(findRecordDue(last, 'o/L2|SCAN_FAILED', t0 + 60_000)).toBe(true);
    // An hour after the last one recorded: again.
    expect(findRecordDue(last, 'o/L1|SCAN_FAILED', t0 + NEARBY_FIND_RECORD_EVERY_MS - 1)).toBe(false);
    expect(findRecordDue(last, 'o/L1|SCAN_FAILED', t0 + NEARBY_FIND_RECORD_EVERY_MS)).toBe(true);
    expect(findRecordDue(last, 'o/L1|SCAN_FAILED', t0 + NEARBY_FIND_RECORD_EVERY_MS + 60_000)).toBe(false);
  });
});
