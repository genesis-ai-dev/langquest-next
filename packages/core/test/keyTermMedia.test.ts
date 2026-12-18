import { commands, type EventSpec } from '../src/commands';
import type { AnyEvent, EventPayloads } from '../src/events';
import { keyTermFieldsFor } from '../src/keyTermFields';
import { keyTermMediaError, keyTermPictureFiles } from '../src/keyTermMedia';
import { keyTermView } from '../src/materials';
import { EVENT_PRIVILEGE } from '../src/org';
import { foldLanguage } from '../src/reducer';
import { emptyLanguageState, type LanguageState } from '../src/state';
import { validateEvent } from '../src/validate';

/**
 * Why: Caleb (2026-12-18) asked for pictures and videos on key words: one
 * the team's reference material has (a UBS picture of an alabaster jar, a
 * dictionary's video), or the team's own, added on the web. Two people put
 * pictures on a word offline, so each picture must fold the same on every
 * phone in any order, and taking one off must never take off another.
 */
type Media = EventPayloads['v1.KeyTermMediaSet'];
const H = (c: string) => c.repeat(64);
const jar: Media = { termId: 'kt', mediaId: 'm-jar', kind: 'picture', hash: H('a'), format: 'jpg', itemId: 'ubs-images.eng', url: 'https://cdn.example.org/jar.jpg', title: 'Alabaster jar', credit: 'CC0', shown: true };
const film: Media = { termId: 'kt', mediaId: 'm-film', kind: 'video', hash: H('b'), format: 'mp4', poster: H('c'), seconds: 67, title: 'Perfume', shown: true };
let n = 0;
let k = 0;
const ev = (payload: Media, hlc = `${900000000000000 + n++}:000000:dB`, id = `e${k++}`): AnyEvent =>
  ({ id, type: 'v1.KeyTermMediaSet', payload, orgId: 'o', streamId: 'L1', actorId: 't1', deviceId: 'dB', hlc }) as AnyEvent;
const defined: AnyEvent = { id: 'def', type: 'v1.KeyTermDefined', payload: { termId: 'kt', term: 'jar', gloss: '', unitScope: [] }, orgId: 'o', streamId: 'L1', actorId: 't1', deviceId: 'dB', hlc: '800000000000000:000000:dB' } as AnyEvent;
const fold = (events: AnyEvent[]): LanguageState => foldLanguage([defined, ...events], emptyLanguageState());
const at = (s: EventSpec): AnyEvent => ev(s.payload as Media, undefined, s.id);

describe('a key word\'s pictures and videos', () => {
  it('Pictures and videos is a built-in field after Definition, shown until an admin hides it', () => {
    const fields = keyTermFieldsFor(undefined, undefined);
    expect(fields.map((f) => f.fieldId).slice(0, 3)).toEqual(['recording', 'definition', 'picture']);
    expect(fields.find((f) => f.fieldId === 'picture')).toMatchObject({ kind: 'media', source: 'builtIn', shown: true });
  });

  it('a word shows its pictures in the order they were put on it, and one taken off goes', () => {
    const state = fold([ev(film, '900000000000002:000000:dB'), ev(jar, '900000000000001:000000:dB'), ev({ ...film, shown: false }, '900000000000003:000000:dB')]);
    expect(keyTermView(state, 'kt')!.media.map((m) => m.mediaId)).toEqual(['m-jar']);
    const back = fold([ev(film, '900000000000002:000000:dB'), ev(jar, '900000000000001:000000:dB')]);
    expect(keyTermView(back, 'kt')!.media.map((m) => m.title)).toEqual(['Alabaster jar', 'Perfume']);
  });

  it('folds the same in any order and once only, the later clock winning and the higher id at one clock', () => {
    const events = [ev(jar, '900000000000001:000000:dB', 'x1'), ev({ ...jar, shown: false }, '900000000000005:000000:dA', 'x2'), ev({ ...jar, title: 'Jar' }, '900000000000005:000000:dA', 'x3')];
    const views = [events, [...events].reverse(), [events[1]!, events[0]!, events[2]!, events[2]!]].map((list) => keyTermView(fold(list), 'kt')!.media);
    expect(views[1]).toEqual(views[0]);
    expect(views[2]).toEqual(views[0]);
    expect(views[0]!.map((m) => m.title)).toEqual(['Jar']);
  });

  it('a phone keeps ahead each picture on a word once, and no video or picture taken off', () => {
    const own: Media = { termId: 'kt', mediaId: 'm-own', kind: 'picture', hash: H('d'), format: 'png', title: 'Our jar', shown: true };
    const state = fold([ev(jar), ev(film), ev(own), ev({ ...own, mediaId: 'm-own-2', shown: true }), ev({ ...jar, mediaId: 'm-gone', hash: H('e'), shown: false })]);
    expect(keyTermPictureFiles(state.keyTerms)).toEqual([{ hash: H('a'), format: 'jpg', own: false }, { hash: H('d'), format: 'png', own: true }]);
  });

  it('a file already on the word is not put on again, and taking off what is off writes nothing', () => {
    const state = fold([ev(jar)]);
    const c = commands(state);
    expect(c.setKeyTermMedia({ commandId: 'c1', termId: 'kt', media: { ...jar, mediaId: 'm-again' } })).toEqual([]);
    expect(c.setKeyTermMedia({ commandId: 'c2', termId: 'kt', media: { ...film, shown: false } })).toEqual([]);
    const off = c.setKeyTermMedia({ commandId: 'c3', termId: 'kt', media: { ...jar, shown: false } });
    expect(off).toHaveLength(1);
    expect(keyTermView(fold([ev(jar), ...off.map(at)]), 'kt')!.media).toEqual([]);
    expect(() => c.setKeyTermMedia({ commandId: 'c4', termId: 'nope', media: film })).toThrow();
  });

  it('is checked at the door: a file by hash in a format the store keeps, a short title, https addresses', () => {
    const ok = (p: Partial<Media>) => keyTermMediaError({ ...jar, ...p } as Record<string, unknown>);
    expect(ok({})).toBeNull();
    expect(ok({ kind: 'video', format: 'mp4' })).toBeNull();
    expect(ok({ hash: 'abc' })).toMatch(/hash/);
    expect(ok({ format: 'mp4' })).toMatch(/format/);
    expect(ok({ kind: 'film' as never })).toMatch(/kind/);
    expect(ok({ url: 'http://example.org/a.jpg' })).toMatch(/url/);
    expect(ok({ poster: 'nope' })).toMatch(/poster/);
    expect(ok({ title: 'x'.repeat(301) })).toMatch(/title/);
    expect(ok({ mediaId: 'a b' })).toMatch(/mediaId/);
    expect(ok({ seconds: -1 })).toMatch(/seconds/);
    expect(validateEvent(ev(jar))).toBeNull();
    expect(EVENT_PRIVILEGE['v1.KeyTermMediaSet']).toBe('fill_reference');
  });
});
