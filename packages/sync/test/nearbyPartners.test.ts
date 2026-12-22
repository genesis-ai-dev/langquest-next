import fc from 'fast-check';
import { choosePartner, filesFingerprint, type PartnerInRange } from '../src/nearbyPartners';

/**
 * Which teammate a phone talks to next (docs/nearby-sync-plan.md 5.11, 5.12). Why: five
 * phones should level in close to 2N - 4 pairings, two phones that finished must not keep
 * reconnecting, and of two phones that pick each other only one may connect.
 */

const me = { tag: '000000000005', summary: 'aaaaaaaa' };
const peer = (tag: string, over: Partial<PartnerInRange> = {}): PartnerInRange => ({
  tag, key: null, summary: 'bbbbbbbb', position: null, finished: null, hasWhatIWant: true, wantsWhatIHave: true, echoed: true, older: false, listed: false, dueAnyway: false, ...over
});

describe('choosePartner', () => {
  it('says "Up to date" with nobody in range', () => {
    expect(choosePartner(me, [])).toBeNull();
  });

  it('drops a phone with an equal summary and nothing to swap, unless it is due anyway', () => {
    const same = peer('000000000009', { summary: me.summary, hasWhatIWant: false, wantsWhatIHave: false });
    expect(choosePartner(me, [same])).toBeNull();
    expect(choosePartner(me, [{ ...same, hasWhatIWant: true }])).not.toBeNull();
    expect(choosePartner(me, [{ ...same, dueAnyway: true }])).not.toBeNull();
  });

  // Decision 230 as amended: a Share nearby resets the day the quiet mode reads only if a Hello happens, so a pair
  // already up to date greets anyway; never one on the revocation list.
  it('greets a teammate due on Share nearby, with nothing to swap and even when the two finished unchanged, but never a listed one', () => {
    const same = peer('000000000009', { summary: me.summary, hasWhatIWant: false, wantsWhatIHave: false, finished: { mine: me.summary, theirs: me.summary } });
    expect(choosePartner(me, [same])).toBeNull();
    expect(choosePartner(me, [{ ...same, greet: true }])).toEqual({ partner: '000000000009', connect: true });
    expect(choosePartner(me, [{ ...same, greet: true, listed: true }])).toBeNull();
  });

  it('two phones that finished unchanged do not reconnect, even with summaries that differ', () => {
    const finished = peer('000000000009', { finished: { mine: me.summary, theirs: 'bbbbbbbb' } });
    expect(choosePartner(me, [finished])).toBeNull();
    // Either side changing reopens it.
    expect(choosePartner({ ...me, summary: 'cccccccc' }, [finished])).not.toBeNull();
    expect(choosePartner(me, [{ ...finished, summary: 'dddddddd' }])).not.toBeNull();
    // Being due overrides only the equal-summary rule, which rests on what others claim.
    expect(choosePartner(me, [{ ...finished, dueAnyway: true }])).toBeNull();
  });

  // Review item 15: a session whose events named documents no ask covered leaves summaries that cannot say so.
  it('a teammate with documents still to ask for is worth a session with equal summaries and a finished record, but never a listed one', () => {
    const same = peer('000000000009', { summary: me.summary, hasWhatIWant: false, wantsWhatIHave: false, finished: { mine: me.summary, theirs: me.summary } });
    expect(choosePartner(me, [same])).toBeNull();
    expect(choosePartner(me, [{ ...same, docsAgain: true }])?.partner).toBe('000000000009');
    expect(choosePartner(me, [{ ...same, docsAgain: true, listed: true }])).toBeNull();
  });

  // 2026-12-21: recordings that waited for Wi-Fi leave the pair finished, and turning Wi-Fi on changes no summary.
  it('a teammate a tapped share is for is worth a session whatever the two finished with, with the tags saying who connects, never a listed one', () => {
    const same = peer('000000000009', { summary: me.summary, finished: { mine: me.summary, theirs: me.summary } });
    expect(choosePartner(me, [same])).toBeNull();
    expect(choosePartner(me, [{ ...same, shareDue: true }])).toEqual({ partner: '000000000009', connect: true });
    expect(choosePartner(me, [{ ...same, tag: '000000000001', shareDue: true }])).toEqual({ partner: '000000000001', connect: false });
    expect(choosePartner(me, [{ ...same, tag: '000000000001', shareDue: true }], { waited: true })?.connect).toBe(true);
    expect(choosePartner(me, [{ ...same, shareDue: true, listed: true }])).toBeNull();
  });

  // 2026-11-30: a transfer cut partway left summaries and a finished record that say nothing of the files still to come.
  it('a teammate whose last session was cut partway is worth another, a moment after, with the tags saying who connects, never a listed one', () => {
    const same = peer('000000000009', { summary: me.summary, hasWhatIWant: false, wantsWhatIHave: false, finished: { mine: me.summary, theirs: me.summary } });
    expect(choosePartner(me, [same])).toBeNull();
    expect(choosePartner(me, [{ ...same, cutAgain: true }])).toEqual({ partner: '000000000009', connect: me.tag < '000000000009' });
    expect(choosePartner(me, [{ ...same, cutAgain: true, recent: true }])?.partner).toBe('000000000009');
    expect(choosePartner(me, [{ ...same, cutAgain: true, listed: true }])).toBeNull();
  });

  // 2026-11-30: a passage kept here that a teammate holds whole is a want no summary or holdings entry says.
  it('a teammate holding passages kept here is worth a session, even a moment after the last, never a listed one', () => {
    const same = peer('000000000009', { summary: me.summary, hasWhatIWant: false, wantsWhatIHave: false, finished: { mine: me.summary, theirs: me.summary } });
    expect(choosePartner(me, [{ ...same, wantedHeld: true }])?.partner).toBe('000000000009');
    expect(choosePartner(me, [{ ...same, wantedHeld: true, recent: true }])?.partner).toBe('000000000009');
    expect(choosePartner(me, [{ ...same, wantedHeld: true, listed: true }])).toBeNull();
  });

  // 2026-11-30: an advert from before the last session says how the two stood before its work; this phone's own reasons do not.
  it('under an advert from before the last session, only this phone\'s own reasons count', () => {
    const before = peer('000000000009', { summary: 'dddddddd', hasWhatIWant: true, wantsWhatIHave: true, finished: { mine: me.summary, theirs: me.summary }, dueAnyway: true, stale: true });
    // Its summary differs from the finished one and holdings say files wait: none of that counts.
    expect(choosePartner(me, [before])).toBeNull();
    expect(choosePartner(me, [{ ...before, filesChanged: true }])?.partner).toBe('000000000009');
    expect(choosePartner(me, [{ ...before, unitsUnknown: true }])?.partner).toBe('000000000009');
    expect(choosePartner(me, [{ ...before, wantedHeld: true }])?.partner).toBe('000000000009');
  });

  // Review P3: one review mark made a session worth having, and nothing spaced out sessions with the same partner.
  it('a teammate met a moment ago is met again so soon only for files, or for documents still to ask for', () => {
    const changed = peer('000000000009', { hasWhatIWant: false, wantsWhatIHave: false });
    expect(choosePartner(me, [changed])).not.toBeNull();
    expect(choosePartner(me, [{ ...changed, recent: true }])).toBeNull();
    expect(choosePartner(me, [{ ...changed, recent: true, hasWhatIWant: true }])).not.toBeNull();
    expect(choosePartner(me, [{ ...changed, recent: true, wantsWhatIHave: true }])).not.toBeNull();
    expect(choosePartner(me, [{ ...changed, recent: true, docsAgain: true }])).not.toBeNull();
  });

  // 2026-11-25: a phone that gained files since it last finished with a teammate (a library version's chapters filed under
  // their hashes, recordings downloaded online) said nothing new in its summary, so the two never met again for them.
  it('a teammate whose files changed here since the two last finished is worth a session, not a moment after, and never a listed one', () => {
    const same = peer('000000000009', { summary: me.summary, hasWhatIWant: false, wantsWhatIHave: false, finished: { mine: me.summary, theirs: me.summary } });
    expect(choosePartner(me, [{ ...same, filesChanged: true }])?.partner).toBe('000000000009');
    expect(choosePartner(me, [{ ...same, filesChanged: true, recent: true }])).toBeNull();
    expect(choosePartner(me, [{ ...same, filesChanged: true, listed: true }])).toBeNull();
    expect(choosePartner(me, [same])).toBeNull();
  });

  // 2026-11-30: the person asked on the Map to save passages from this teammate's phone, which counts the pair finished.
  it('a teammate the person asked to save from goes first, whatever the two finished with or how recently, and this phone connects at once', () => {
    const same = peer('000000000001', { summary: me.summary, hasWhatIWant: false, wantsWhatIHave: false, finished: { mine: me.summary, theirs: me.summary }, recent: true });
    expect(choosePartner(me, [same])).toBeNull();
    // The higher tag would wait for the lower to connect; asked, it connects itself, ahead of a teammate with news.
    expect(choosePartner(me, [peer('000000000002'), { ...same, asked: true }])).toEqual({ partner: '000000000001', connect: true });
    // Never to a phone that has not echoed, nor to one on the revocation list.
    expect(choosePartner(me, [{ ...same, asked: true, echoed: false }])).toEqual({ partner: '000000000001', connect: false });
    expect(choosePartner(me, [{ ...same, asked: true, listed: true }])).toBeNull();
  });

  // 2026-12-16: an iPhone asked to save from an Android connected to it at once, and the Android 16 KB1004S's pairing
  // request came, as decision 2026-11-30 found. An iPhone calls such a teammate with its name, and waits for it.
  it('asked, a phone that calls the teammate to it goes first but waits for it to connect, unless it has waited', () => {
    const same = peer('000000000001', { summary: me.summary, hasWhatIWant: false, wantsWhatIHave: false, finished: { mine: me.summary, theirs: me.summary }, recent: true, connectsFirst: false });
    expect(choosePartner(me, [peer('000000000002'), { ...same, asked: true, called: true }])).toEqual({ partner: '000000000001', connect: false });
    expect(choosePartner(me, [{ ...same, asked: true, called: true }], { waited: true })).toEqual({ partner: '000000000001', connect: true });
  });

  it('a teammate whose passages held whole were never said here is worth a session, but not a moment after the last', () => {
    const same = peer('000000000009', { summary: me.summary, hasWhatIWant: false, wantsWhatIHave: false, finished: { mine: me.summary, theirs: me.summary } });
    expect(choosePartner(me, [{ ...same, unitsUnknown: true }])?.partner).toBe('000000000009');
    expect(choosePartner(me, [{ ...same, unitsUnknown: true, recent: true }])).toBeNull();
    expect(choosePartner(me, [{ ...same, unitsUnknown: true, listed: true }])).toBeNull();
  });

  it('a fingerprint of the files a phone holds is the same in any order, and changes with any file gained or lost', () => {
    const hex = fc.stringMatching(/^[0-9a-f]{64}$/);
    fc.assert(fc.property(fc.uniqueArray(hex, { maxLength: 40 }), hex, (hashes, other) => {
      fc.pre(!hashes.includes(other));
      const fp = filesFingerprint(hashes);
      expect(filesFingerprint([...hashes].reverse())).toBe(fp);
      expect(filesFingerprint([...hashes, other])).not.toBe(fp);
      if (hashes.length > 0) expect(filesFingerprint(hashes.slice(1))).not.toBe(fp);
    }), { numRuns: 200 });
    expect(filesFingerprint([])).toBe(filesFingerprint(new Set()));
  });

  it('a refused pair recorded as finished is not picked again', () => {
    const refused = peer('000000000009', { finished: { mine: me.summary, theirs: 'bbbbbbbb' } });
    expect(choosePartner(me, [refused, peer('00000000000a', { position: 3 })])?.partner).toBe('00000000000a');
  });

  it('drops a listed key', () => {
    expect(choosePartner(me, [peer('000000000009', { listed: true })])).toBeNull();
  });

  it('prefers one never met, then the longest ago, then the lowest tag', () => {
    expect(choosePartner(me, [peer('000000000009', { position: 0 }), peer('00000000000a')])?.partner).toBe('00000000000a');
    expect(choosePartner(me, [peer('000000000009', { position: 4 }), peer('00000000000a', { position: 1 })])?.partner).toBe('00000000000a');
    expect(choosePartner(me, [peer('00000000000c'), peer('00000000000b')])?.partner).toBe('00000000000b');
  });

  it('only the lower tag connects; the other waits, then may', () => {
    expect(choosePartner(me, [peer('000000000009')])).toEqual({ partner: '000000000009', connect: true });
    expect(choosePartner(me, [peer('000000000001')])).toEqual({ partner: '000000000001', connect: false });
    expect(choosePartner(me, [peer('000000000001')], { waited: true })).toEqual({ partner: '000000000001', connect: true });
  });

  it('a phone heard under an older generation is connected to at once, whatever the tags, because it cannot hear this one', () => {
    expect(choosePartner(me, [peer('000000000001', { older: true })])).toEqual({ partner: '000000000001', connect: true });
  });

  it('never connects to a phone that has not echoed, even when waited or older', () => {
    expect(choosePartner(me, [peer('000000000009', { echoed: false, older: true })], { waited: true })?.connect).toBe(false);
  });

  it('of two phones that pick each other, exactly one connects, whatever else is in range', () => {
    const tagArb = fc.integer({ min: 0, max: 0xffff }).map((n) => n.toString(16).padStart(12, '0'));
    fc.assert(fc.property(tagArb, tagArb, fc.array(tagArb, { maxLength: 4 }), (a, b, others) => {
      fc.pre(a !== b && !others.includes(a) && !others.includes(b));
      const sa = { tag: a, summary: 'aaaaaaaa' };
      const sb = { tag: b, summary: 'bbbbbbbb' };
      const fromA = choosePartner(sa, [peer(b, { summary: sb.summary }), ...others.map((t) => peer(t, { position: 0 }))]);
      const fromB = choosePartner(sb, [peer(a, { summary: sa.summary }), ...others.map((t) => peer(t, { position: 0 }))]);
      if (fromA?.partner === b && fromB?.partner === a) expect(Number(fromA.connect) + Number(fromB.connect)).toBe(1);
    }));
  });

  it('is pure: the same answer whatever order the room lists phones in', () => {
    const list = [peer('00000000000c', { position: 2 }), peer('00000000000b'), peer('00000000000d', { position: 0 }), peer('00000000000e')];
    const first = choosePartner(me, list);
    expect(choosePartner(me, [...list].reverse())).toEqual(first);
    expect(first?.partner).toBe('00000000000b');
  });
});
