import type { AnyEvent, EventPayloads, EventType } from '../src/events';
import { HlcClock } from '../src/hlc';
import { commands } from '../src/commands';
import { foldLanguage as fold } from '../src/reducer';
import { emptyLanguageState as emptyState } from '../src/state';
import { derivePassage, newestContent } from '../src/passage';
import { deriveKinds, madeFromStep } from '../src/passageFlow';
import { highlightsFor } from '../src/passageLines';
import type { KindDef } from '../src/record';
import { validateEvent } from '../src/validate';

/**
 * Back translation in stages (docs/decisions/2026-12-04-back-translation-in-stages.md):
 * a partner translates into Kabwa, back-translates the Kabwa into Swahili,
 * then the Swahili into English, and each back translation has a check of
 * its own. A back translation is taken as faithful, so "needs changes" goes
 * to the translator; a reviewer may send it to whoever made the back
 * translation instead. Why these tests: a step made from another step's
 * content, and feedback on a back translation, change who is asked to fix
 * what; getting it wrong sends the translator to re-record Kabwa for a
 * mistake in the English, or loses the feedback.
 */

const SW = 'bt-sw';
const SW_CHECK = 'bt-sw-check';
const EN = 'bt-en';
const EN_CHECK = 'bt-en-check';

function language() {
  const events: AnyEvent[] = [];
  let wall = 1_700_000_000_000;
  let seq = 0;
  const clocks = new Map<string, HlcClock>();
  const emit = <T extends EventType>(actorId: string, type: T, payload: EventPayloads[T]) => {
    const clock = clocks.get(actorId) ?? new HlcClock(actorId, () => wall);
    clocks.set(actorId, clock);
    wall += 1000;
    seq += 1;
    events.push({ id: `x${seq}`, type, orgId: 'o', streamId: 'kbw', actorId, deviceId: actorId, hlc: clock.next(), payload } as AnyEvent);
  };
  const state = () => fold(events, emptyState());
  const run = (actorId: string, build: (c: ReturnType<typeof commands>) => { type: EventType; payload: unknown }[]) => {
    for (const spec of build(commands(state()))) emit(actorId, spec.type, spec.payload as never);
  };
  emit('lead', 'v1.UnitAdded', { unitId: 'mrk', parentUnitId: null, kind: 'book', label: 'Mark', order: 'a' });
  emit('lead', 'v1.UnitAdded', { unitId: 'mrk1', parentUnitId: 'mrk', kind: 'passage', label: 'Mark 1:1-8', order: 'a1' });
  const kind = (k: EventPayloads['v1.ReviewKindDefined']) => run('lead', (c) => c.defineKind({ commandId: `kind-${k.kindId}`, ...k }));
  kind({ kindId: SW, name: 'Back translation into Swahili', produces: { what: 'back translation', into: 'Swahili', action: 'Back-translate it', checkedBy: SW_CHECK } });
  kind({ kindId: SW_CHECK, name: 'Swahili check' });
  kind({ kindId: EN, name: 'Back translation into English', produces: { what: 'back translation', into: 'English', action: 'Back-translate it', checkedBy: EN_CHECK, from: SW } });
  kind({ kindId: EN_CHECK, name: 'English check' });
  run('lead', (c) => c.saveFlowSteps({ commandId: 'flow', name: 'Kabwa', steps: [
    { kindIds: ['peer'], checkpoint: false }, { kindIds: [SW], checkpoint: false }, { kindIds: [SW_CHECK], checkpoint: false },
    { kindIds: [EN], checkpoint: false }, { kindIds: [EN_CHECK], checkpoint: false }
  ] }));
  run('tr', (c) => c.publishVersion({ commandId: 'v1', unitId: 'mrk1', cardHashes: ['k1', 'k2'] }));
  return { emit, run, state, events };
}

const passage = (l: ReturnType<typeof language>) => derivePassage(l.state(), 'mrk1');
const v1 = (l: ReturnType<typeof language>) => passage(l).versions[0]!.takeId;
const stateOf = (l: ReturnType<typeof language>, kindId: string) => passage(l).steps.flatMap((s) => s.kinds).find((k) => k.kindId === kindId)!.state;
const responds = (l: ReturnType<typeof language>, who: string) =>
  highlightsFor(l.state(), who, { canRecord: true, canReview: true }).filter((h) => h.kind === 'respond').map((h) => h.review!.id);

/** The Swahili back translation of a version (the first), by `who`. */
const swahili = (l: ReturnType<typeof language>, id: string, who = 'sw', takeId = v1(l)) =>
  l.run(who, (c) => c.produceContent({ commandId: id, fromTakeId: takeId, kindId: SW, cards: [{ hash: `${id}-a`, durationMs: 3000, atMs: 0 }, { hash: `${id}-b`, durationMs: 2000, atMs: 4000 }] }));
/** The English back translation, made from the Swahili one named. */
const english = (l: ReturnType<typeof language>, id: string, of: string, who = 'en') =>
  l.run(who, (c) => c.produceContent({ commandId: id, fromTakeId: v1(l), kindId: EN, of: `review:${of}`, cards: [{ hash: `${id}-a`, durationMs: 3000, atMs: 0 }] }));
/** A check of the first version; `fix` sends its "needs changes" to whoever made that back translation. */
const check = (l: ReturnType<typeof language>, id: string, kindId: string, outcome: 'looks_good' | 'needs_changes', fix?: string) =>
  l.run('chk', (c) => c.recordReview({
    commandId: id, takeIds: [v1(l)], kindId, outcome, via: 'app',
    ...(outcome === 'needs_changes' ? { comment: 'Verse 3 is missing.' } : {}), ...(fix ? { of: `review:${fix}` } : {})
  }));

describe('back translation in stages', () => {
  it('reads every event a stage writes as valid, and refuses an empty source', () => {
    const l = language();
    swahili(l, 'sw1');
    english(l, 'en1', 'sw1');
    check(l, 'c1', SW_CHECK, 'needs_changes', 'sw1');
    for (const e of l.events) expect(validateEvent(e), e.type).toBeNull();
    const [e] = l.events.filter((x) => x.type === 'v1.ReviewRecorded');
    expect(validateEvent({ ...e!, payload: { ...(e!.payload as object), of: '' } } as AnyEvent)).toMatch(/of must be/);
    const [k] = l.events.filter((x) => x.type === 'v1.ReviewKindDefined' && (x.payload as { produces?: unknown }).produces);
    const made = (k!.payload as EventPayloads['v1.ReviewKindDefined']).produces!;
    expect(validateEvent({ ...k!, payload: { ...(k!.payload as object), produces: { ...made, from: '' } } } as AnyEvent)).toMatch(/from must be/);
  });

  it("takes a step's language linked to the language list, and refuses a link without its id or code", () => {
    const l = language();
    swahili(l, 'sw1');
    const [k] = l.events.filter((x) => x.type === 'v1.ReviewKindDefined' && (x.payload as { produces?: unknown }).produces);
    const made = (k!.payload as EventPayloads['v1.ReviewKindDefined']).produces!;
    const withLink = (languoid: unknown) => validateEvent({ ...k!, payload: { ...(k!.payload as object), produces: { ...made, languoid } } } as AnyEvent);
    const id = 'db0ae9dd-35f5-4f04-8f2e-e014c7fb0110';
    expect(withLink({ id, code: 'swh' })).toBeNull();
    expect(withLink({ id, code: 'kabw1234' })).toBeNull();
    for (const bad of [{ id }, { code: 'swh' }, { id: 'swh', code: 'swh' }, { id, code: 'SWH' }, { id, code: '' }, 'swh', null]) {
      expect(withLink(bad), JSON.stringify(bad)).toMatch(/languoid needs/);
    }
  });

  it('a step names the step it is made from', () => {
    const kinds = deriveKinds(language().state());
    expect(madeFromStep(kinds, EN)).toBe(SW);
    expect(madeFromStep(kinds, SW)).toBeUndefined();
    expect(madeFromStep(kinds, 'peer')).toBeUndefined();
  });

  it('a loop of steps made from each other reads as made from the version, so nothing waits forever', () => {
    const k = (id: string, from: string): KindDef => ({ id, name: id, description: '', usualReviewer: '', produces: { what: 'back translation', into: 'x', action: 'a', checkedBy: 'c', from } });
    const kinds = [k('a', 'b'), k('b', 'a'), k('c', 'c'), k('d', 'peer'), k('e', 'a')];
    expect(madeFromStep(kinds, 'a')).toBeUndefined();
    expect(madeFromStep(kinds, 'b')).toBeUndefined();
    expect(madeFromStep(kinds, 'c')).toBeUndefined();
    // Only a step that makes content can be a source.
    expect(madeFromStep(kinds, 'd')).toBeUndefined();
    // A step made from one inside a loop also reads as made from the version.
    expect(madeFromStep(kinds, 'e')).toBeUndefined();
  });

  it('the English back translation keeps the Swahili one it was made from', () => {
    const l = language();
    swahili(l, 'sw1');
    english(l, 'en1', 'sw1');
    const en = newestContent(passage(l), EN)!;
    expect(en.of).toBe('review:sw1');
    expect(en.about).toEqual({ reviewId: 'review:sw1', kindId: SW, by: 'sw' });
    expect(stateOf(l, EN)).toBe('approved');
  });

  it('refuses to make from content that is not on the record, or of another version', () => {
    const l = language();
    expect(() => commands(l.state()).produceContent({ commandId: 'x', fromTakeId: v1(l), kindId: EN, of: 'review:nope', cards: [{ hash: 'h', durationMs: 1 }] })).toThrow(/not on the record/);
    swahili(l, 'sw1');
    l.run('tr', (c) => c.publishVersion({ commandId: 'v2', unitId: 'mrk1', cardHashes: ['k1', 'k3'], note: 'Verse 3 again' }));
    const v2 = passage(l).latest!.takeId;
    expect(() => commands(l.state()).produceContent({ commandId: 'y', fromTakeId: v2, kindId: EN, of: 'review:sw1', cards: [{ hash: 'h', durationMs: 1 }] })).toThrow(/not on the record/);
  });

  it('"needs changes" from the check of a back translation goes to the translator, as it always did', () => {
    const l = language();
    swahili(l, 'sw1');
    check(l, 'c1', SW_CHECK, 'needs_changes');
    const p = passage(l);
    expect(p.awaitingResponse.map((r) => r.id)).toEqual(['review:c1:0']);
    expect(p.madeFeedback).toEqual([]);
    expect(responds(l, 'tr')).toEqual(['review:c1:0']);
    expect(responds(l, 'sw')).toEqual([]);
  });

  it('the less obvious way sends it to whoever made the back translation, never to the translator', () => {
    const l = language();
    swahili(l, 'sw1');
    check(l, 'c1', SW_CHECK, 'needs_changes', 'sw1');
    const p = passage(l);
    expect(p.awaitingResponse).toEqual([]);
    expect(p.madeFeedback.map((r) => [r.kindId, r.about])).toEqual([[SW_CHECK, { reviewId: 'review:sw1', kindId: SW, by: 'sw' }]]);
    expect(stateOf(l, SW_CHECK)).toBe('suggestions');
    expect(responds(l, 'sw')).toEqual(['review:c1:0']);
    expect(responds(l, 'tr')).toEqual([]);
  });

  it('feedback on the English goes to the English back translator, not the Swahili one', () => {
    const l = language();
    swahili(l, 'sw1');
    english(l, 'en1', 'sw1');
    check(l, 'c1', EN_CHECK, 'needs_changes', 'en1');
    expect(passage(l).madeFeedback.map((r) => r.about?.by)).toEqual(['en']);
    expect(responds(l, 'en')).toEqual(['review:c1:0']);
    expect(responds(l, 'sw')).toEqual([]);
  });

  it('refuses to send feedback about content that is not on the record, of another version, or with no change asked', () => {
    const l = language();
    swahili(l, 'sw1');
    const c = () => commands(l.state());
    const base = { commandId: 'x', takeIds: [v1(l)], kindId: SW_CHECK, via: 'app' as const, comment: 'Verse 3.' };
    expect(() => c().recordReview({ ...base, outcome: 'needs_changes', of: 'review:nope' })).toThrow(/not on the record/);
    expect(() => c().recordReview({ ...base, outcome: 'looks_good', of: 'review:sw1' })).toThrow(/not on the record/);
    l.run('tr', (x) => x.publishVersion({ commandId: 'v2', unitId: 'mrk1', cardHashes: ['k1', 'k3'], note: 'Slower' }));
    expect(() => c().recordReview({ ...base, takeIds: [passage(l).latest!.takeId], outcome: 'needs_changes', of: 'review:sw1' })).toThrow(/not on the record/);
  });

  it('a new back translation answers it and the check hears it again; a new Kabwa version does not', () => {
    const l = language();
    swahili(l, 'sw1');
    check(l, 'c1', SW_CHECK, 'needs_changes', 'sw1');
    l.run('tr', (c) => c.publishVersion({ commandId: 'v2', unitId: 'mrk1', cardHashes: ['k1', 'k3'], note: 'Slower' }));
    expect(passage(l).madeFeedback).toHaveLength(1);
    expect(passage(l).awaitingResponse).toEqual([]);
    expect(stateOf(l, SW_CHECK)).toBe('suggestions');
    swahili(l, 'sw2', 'sw', passage(l).latest!.takeId);
    const p = passage(l);
    expect(p.madeFeedback).toEqual([]);
    expect(p.reviews.find((r) => r.id === 'review:c1:0')?.response).toMatchObject({ decision: 'revised', by: 'sw', revisedReviewId: 'review:sw2' });
    expect(stateOf(l, SW_CHECK)).toBe('addressed');
  });

  it('keeping the back translation answers it too', () => {
    const l = language();
    swahili(l, 'sw1');
    check(l, 'c1', SW_CHECK, 'needs_changes', 'sw1');
    l.run('sw', (c) => c.depart({ commandId: 'keep', unitId: 'mrk1', type: 'keep', reviewId: 'review:c1:0', reason: 'Verse 3 is there, at the end.' }));
    expect(passage(l).madeFeedback).toEqual([]);
    expect(stateOf(l, SW_CHECK)).toBe('addressed');
  });

  it('feedback about a back translation that was taken back goes to nobody, not to the translator', () => {
    const l = language();
    swahili(l, 'sw1');
    check(l, 'c1', SW_CHECK, 'needs_changes', 'sw1');
    l.run('sw', (c) => c.withdrawReviews({ commandId: 'w', reviewIds: ['review:sw1'] }));
    const p = passage(l);
    expect(p.madeFeedback).toEqual([]);
    expect(p.awaitingResponse).toEqual([]);
  });

  it('a check of the version (the peer check) is untouched by back translations', () => {
    const l = language();
    l.run('chk', (c) => c.recordReview({ commandId: 'p1', takeIds: [v1(l)], kindId: 'peer', outcome: 'needs_changes', via: 'app', comment: 'Slower.' }));
    swahili(l, 'sw1');
    const p = passage(l);
    expect(p.awaitingResponse.map((r) => r.kindId)).toEqual(['peer']);
    expect(p.madeFeedback).toEqual([]);
    expect(p.reviews.find((r) => r.kindId === 'peer')?.about).toBeUndefined();
  });

  it('every stage is done once each back translation is made and checked', () => {
    const l = language();
    l.run('chk', (c) => c.recordReview({ commandId: 'p1', takeIds: [v1(l)], kindId: 'peer', outcome: 'looks_good', via: 'app' }));
    swahili(l, 'sw1');
    check(l, 'c1', SW_CHECK, 'looks_good');
    english(l, 'en1', 'sw1');
    expect(passage(l).done).toBe(false);
    check(l, 'c2', EN_CHECK, 'looks_good');
    expect(passage(l).done).toBe(true);
  });

  it('a flow copied from the library keeps what each step is made from', () => {
    const l = language();
    const kinds = deriveKinds(l.state()).filter((k) => [SW, SW_CHECK, EN, EN_CHECK].includes(k.id));
    const specs = commands(emptyState()).copyFlow({ commandId: 'copy', name: 'Kabwa', kinds, steps: [{ kindIds: [SW] }, { kindIds: [SW_CHECK] }, { kindIds: [EN] }, { kindIds: [EN_CHECK] }] });
    const defined = specs.filter((s) => s.type === 'v1.ReviewKindDefined').map((s) => s.payload as EventPayloads['v1.ReviewKindDefined']);
    expect(defined.find((k) => k.kindId === EN)?.produces?.from).toBe(SW);
  });
});
