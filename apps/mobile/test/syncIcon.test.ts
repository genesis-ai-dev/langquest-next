import { describe, expect, it } from 'vitest';
import { iconCounts, standingIcon, syncStanding } from '../src/sync/syncStanding';

describe('the sync icon', () => {
  it('counts as "to send" the work waiting to go up, passages and things done, never what is coming down', () => {
    expect(iconCounts({ work: { passages: 1, teammates: 0, other: 0 }, orgWork: 0, pendingDown: 25 }).toSend).toBe(1);
    expect(iconCounts({ work: { passages: 2, teammates: 0, other: 1 }, orgWork: 3, pendingDown: 0 }).toSend).toBe(6);
    expect(iconCounts({ work: { passages: 0, teammates: 0, other: 0 }, orgWork: 0, pendingDown: 0 }).toSend).toBe(0);
  });

  it('counts teammates\' passages held here, which this phone would upload, and the other languages\' work, as the upload bar does', () => {
    expect(iconCounts({ work: { passages: 1, teammates: 2, other: 0 }, orgWork: 0, pendingDown: 0 })).toEqual({ toSend: 3, inFlight: 3 });
    expect(iconCounts({ work: { passages: 1, teammates: 0, other: 0 }, orgWork: 0, pendingDown: 0 }, [{ work: { passages: 2, teammates: 0, other: 1 } }]).toSend).toBe(4);
  });

  it('turns its ring while recordings come down, with nothing to send', () => {
    expect(iconCounts({ work: { passages: 0, teammates: 0, other: 0 }, orgWork: 0, pendingDown: 25 })).toEqual({ toSend: 0, inFlight: 25 });
    expect(iconCounts({ work: { passages: 1, teammates: 0, other: 2 }, orgWork: 0, pendingDown: 4 })).toEqual({ toSend: 3, inFlight: 7 });
  });

  it('draws each state with a glyph of its own, not by the dot\'s colour alone (UI audit, finding 83)', () => {
    const glyphs = (['live', 'checking', 'offline', 'refused', 'tooOld'] as const).map(standingIcon);
    expect(glyphs).toEqual(['onPhone', 'cloud', 'notOnPhone', 'cloudAlert', 'cloudDown']);
    expect(new Set(glyphs).size).toBe(5);
  });

  it('says an app too old to receive is that, not refused, unless the account itself was refused (UI audit, finding 119)', () => {
    const at = (p: Partial<Parameters<typeof syncStanding>[0]>) => syncStanding({ refused: null, tooOld: false, refusedEvents: 0, online: true, live: true, ...p } as Parameters<typeof syncStanding>[0]);
    expect(at({ tooOld: true })).toBe('tooOld');
    expect(at({ tooOld: true, refusedEvents: 2 })).toBe('tooOld');
    expect(at({ tooOld: true, refused: 'NOT_MEMBER' })).toBe('refused');
    expect(at({ refusedEvents: 1 })).toBe('refused');
    expect(at({ online: false })).toBe('offline');
  });
});
