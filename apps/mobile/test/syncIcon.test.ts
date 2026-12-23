import { describe, expect, it } from 'vitest';
import { downloadsNow, iconCounts, iconStanding, standingIcon, standingTitle, syncStanding } from '../src/sync/syncStanding';
import { waitingHere } from '../src/sync/uploadsModel';

describe('the sync icon', () => {
  const none = { passages: 0, teammates: 0, other: 0 };

  it('counts the work waiting to upload, passages and things done, a teammate\'s held here among them, never what is coming down', () => {
    expect(iconCounts({ ...none, passages: 1 }, { files: 25 }).toUpload).toBe(1);
    expect(iconCounts({ ...none, passages: 1, teammates: 2, other: 1 }, { files: 0 })).toEqual({ toUpload: 4, inFlight: 4 });
    expect(iconCounts(none, { files: 0 })).toEqual({ toUpload: 0, inFlight: 0 });
  });

  it('counts the organization\'s and the other languages\' work, as Uploads does', () => {
    const work = waitingHere({ work: { ...none, passages: 1 }, orgWork: 3 }, [{ work: { ...none, passages: 2, other: 1 } }]);
    expect(iconCounts(work, { files: 0 }).toUpload).toBe(7);
  });

  it('goes by files coming down too for its ring', () => {
    expect(iconCounts(none, { files: 25 })).toEqual({ toUpload: 0, inFlight: 25 });
    expect(iconCounts({ ...none, passages: 1, other: 2 }, { files: 4 })).toEqual({ toUpload: 3, inFlight: 7 });
  });

  // Offline the icon read "Offline, receiving files" for hours, its ring almost full: recordings were left to fetch, and nothing came.
  it('says files come down only while one does: every kind of file, and never offline', () => {
    const now = { online: true, pendingDown: 0, recordingsMoving: false, study: 0, reference: 0, text: 0 };
    expect(downloadsNow(now)).toEqual({ files: 0, moving: false });
    // A passage kept by being asked to record it brings its study files, Bible audio and Bible text too (Caleb, 2026-12-03).
    expect(downloadsNow({ ...now, study: 13, reference: 2, text: 1 })).toEqual({ files: 16, moving: true });
    expect(downloadsNow({ ...now, pendingDown: 3, recordingsMoving: true, study: 2 })).toEqual({ files: 5, moving: true });
    // Recordings still to come, and the worker waiting to try again: counted, and nothing moves.
    expect(downloadsNow({ ...now, pendingDown: 3 })).toEqual({ files: 3, moving: false });
    expect(downloadsNow({ ...now, online: false, pendingDown: 3, recordingsMoving: true, study: 2 })).toEqual({ files: 0, moving: false });
  });

  it('draws each state with a glyph of its own, not by the dot\'s colour alone (UI audit, finding 83)', () => {
    const glyphs = (['live', 'connected', 'offline', 'refused', 'tooOld'] as const).map(standingIcon);
    expect(glyphs).toEqual(['onPhone', 'cloud', 'notOnPhone', 'cloudAlert', 'cloudDown']);
    expect(new Set(glyphs).size).toBe(5);
    // Not known yet is drawn as connected without the live channel: a plain cloud that claims neither.
    expect(standingIcon('checking')).toBe('cloud');
  });

  const language = (p: Partial<Parameters<typeof syncStanding>[0]>) => ({ refused: null, tooOld: false, refusedEvents: 0, online: true, live: true, languageId: 'L', ...p }) as Parameters<typeof syncStanding>[0];

  it('says an app too old to download the team\'s changes is that, not refused, unless the account itself was refused (UI audit, finding 119)', () => {
    const at = (p: Partial<Parameters<typeof syncStanding>[0]>) => syncStanding(language(p));
    expect(at({ tooOld: true })).toBe('tooOld');
    expect(at({ tooOld: true, refusedEvents: 2 })).toBe('tooOld');
    expect(at({ tooOld: true, refused: 'NOT_MEMBER' })).toBe('refused');
    expect(at({ online: false })).toBe('offline');
  });

  // One word stood for both: the Sync screen said "Connected" while the icon's help said "looking for a connection".
  it('tells connected without the live channel from not known yet', () => {
    expect(syncStanding(language({ live: false }))).toBe('connected');
    expect(syncStanding(language({ live: false, online: null }))).toBe('checking');
    expect(standingTitle('connected')).toBe('Connected');
    expect(standingTitle('checking')).toBe('Checking…');
    // Before an organization has a language no stream syncs to say: not a check that never ends.
    expect(syncStanding(language({ live: false, online: null, languageId: null }))).toBe('connected');
  });

  // One change the server would not take turned the whole status to "Not syncing … The server is not accepting changes
  // from this device", though everything else still went (docs/decisions/2026-12-10-sync-and-offline-says-each-thing-once.md).
  it('says where the phone stands whatever was refused, and warns of it on the icon, which every screen shows (PLAN.md invariant 1)', () => {
    expect(syncStanding(language({ refusedEvents: 1 }))).toBe('live');
    expect(syncStanding(language({ refusedEvents: 1, online: false }))).toBe('offline');
    expect(iconStanding(language({ refusedEvents: 1 }))).toBe('refused');
    expect(iconStanding(language({ refusedEvents: 1, online: false }))).toBe('refused');
    expect(iconStanding(language({ refusedEvents: 1, tooOld: true }))).toBe('tooOld');
    expect(iconStanding(language({ refused: 'NOT_MEMBER' }))).toBe('refused');
    expect(iconStanding(language({}))).toBe('live');
    expect(iconStanding(language({ online: false }), true)).toBe('signIn');
  });
});
