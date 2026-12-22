import { heldOf, heldIn, notHeld, readHeld } from '../src/backup/backupHeld';

/** The marks of what a saved backup holds (src/backup/backupHeld.ts). */
describe('marks of what a backup holds', () => {
  const some = (rows: string[], files: string[] = []) => ({ rows, files });

  it('tells apart changes whose ids end the same', () => {
    // Why: a mark was an id's last ten letters. A change made with another is named after it, so a new one read as saved.
    const saved = heldOf(some(['0193-aaaa:shows:order', '0193-aaaa:archive', 'luke:discard:0']));
    expect(notHeld(some(['0193-bbbb:shows:order', '0193-bbbb:archive', 'mark:discard:0', '0193-aaaa:archive']), [saved])).toEqual({ changes: 3, recordings: 0 });
  });

  it('gives a phone\'s changes marks of their own, all of one length', () => {
    const ids = Array.from({ length: 50_000 }, (_, i) => `01938c5e-7d2a-7${(i * 2654435761 % 4096).toString(16)}-8000-${i.toString(16).padStart(12, '0')}`);
    const held = heldOf(some(ids));
    expect(held.rows.length).toBe(ids.length * 10);
    expect(new Set(held.rows.match(/.{10}/g)).size).toBe(ids.length);
    expect(notHeld(some(ids), [readHeld(JSON.stringify(held))])).toEqual({ changes: 0, recordings: 0 });
  });

  it('answers whether any backup held a change or a recording, and null with none to look in', () => {
    const held = heldIn([null, heldOf(some(['a'])), heldOf({ rows: ['b'], files: ['f'.repeat(64)] })]);
    expect(['a', 'b', 'c'].map((id) => held('events', id))).toEqual([true, true, false]);
    expect([held('file', 'f'.repeat(64)), held('file', 'e'.repeat(64)), held('events', 'f'.repeat(64))]).toEqual([true, false, false]);
    expect(heldIn([null])('events', 'a')).toBe(false);
    expect(notHeld(some(['a']), [null])).toBeNull();
    expect(readHeld('{"rows":1}')).toBeNull();
  });
});
