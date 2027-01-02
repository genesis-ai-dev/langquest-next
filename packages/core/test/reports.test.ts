import type { AnyEvent, EventPayloads, EventType } from '../src/events';
import { HlcClock } from '../src/hlc';
import { commands } from '../src/commands';
import { foldLanguage as fold } from '../src/reducer';
import { emptyLanguageState as emptyState, type LanguageState } from '../src/state';
import { derivePassage } from '../src/passage';
import { encodeHlc } from '../src/hlc';
import { foldOrg, languageInfo, SEED_ROLES, type LanguageInfo } from '../src/org';
import { flowTemplate, instantiateFlow } from '../src/record';
import {
  languageReport, mayViewLanguage, paceOf, PROGRESS_DAYS, recencyOf, renderLanguageReport, REPORT_VERSION, REPORT_WEEKS, reportInputs,
  summarizeReports, weekStartOf, type LanguageReport, type ReportInputs
} from '../src/reports';
import { fieldReport, type ReportWindow } from '../src/portfolio';
import { SCOPE_VERSES } from '../src/coverage';
import { buildFixture, buildRecordFixture, buildStep11Fixture, shuffle } from './fixtures';

/**
 * Reports' per-language report. It must say what the passage
 * record says (the phone's Status screen reads the same derivations), and
 * like every derivation it must not depend on the order events arrived in.
 */

const DAY = 86_400_000;

const DINKA: LanguageInfo = { languageId: 'din', name: 'Dinka', code: 'din', languoidId: null, sourceCode: 'eng', country: null, target: null };
const report = (state: LanguageState, now: number, info: LanguageInfo = DINKA) => languageReport(state, info, now);

function language() {
  const events: AnyEvent[] = [];
  let wall = Date.UTC(2026, 8, 1);
  let seq = 0;
  const clocks = new Map<string, HlcClock>();
  const emit = <T extends EventType>(actorId: string, type: T, payload: EventPayloads[T]) => {
    const clock = clocks.get(actorId) ?? new HlcClock(actorId, () => wall);
    clocks.set(actorId, clock);
    wall += 1000;
    seq += 1;
    events.push({ id: `x${seq}`, type, orgId: 'o', streamId: 'din', actorId, deviceId: actorId, hlc: clock.next(), payload } as AnyEvent);
  };
  const state = () => fold(events, emptyState());
  const run = (actorId: string, build: (c: ReturnType<typeof commands>) => { type: EventType; payload: unknown }[]) => {
    for (const spec of build(commands(state()))) emit(actorId, spec.type, spec.payload as never);
  };
  emit('lead', 'v1.UnitAdded', { unitId: 'john', parentUnitId: null, kind: 'book', label: 'John', order: 'b' });
  emit('lead', 'v1.UnitAdded', { unitId: 'john3', parentUnitId: 'john', kind: 'passage', label: 'John 3:1-21', order: 'b1' });
  emit('lead', 'v1.UnitAdded', { unitId: 'john4', parentUnitId: 'john', kind: 'passage', label: 'John 4:1-42', order: 'b2' });
  emit('lead', 'v1.UnitAdded', { unitId: 'luke', parentUnitId: null, kind: 'book', label: 'Luke', order: 'a' });
  emit('lead', 'v1.UnitAdded', { unitId: 'luke15', parentUnitId: 'luke', kind: 'passage', label: 'Luke 15:11-32', order: 'a1' });
  /** Choose a shipped flow: its steps, then the selection. */
  const useFlow = (flowId: string) => {
    for (const step of instantiateFlow(flowId)) emit('lead', 'v1.FlowStepSet', step);
    emit('lead', 'v1.FlowSelected', { flowId, name: flowTemplate(flowId)!.name });
  };
  useFlow('standard_bible');
  return {
    emit, run, state, events, useFlow,
    at: (ms: number) => { wall = ms; },
    now: () => wall
  };
}

const publish = (p: ReturnType<typeof language>, unitId: string, cards: string[]) =>
  p.run('akol', (c) => c.publishVersion({ commandId: `v:${unitId}:${cards.join('')}`, unitId, cardHashes: cards }));

describe('language report', () => {
  it('counts each passage once, by where its record stands', () => {
    const p = language();
    publish(p, 'john3', ['c1']);
    const r = report(p.state(), p.now());
    expect(r.name).toBe('Dinka');
    expect(r.flowName).toBe('Standard Bible Flow');
    expect(r.templateItemId).toBe(p.state().template?.value.itemId ?? null);
    expect(r.work).toEqual({ not_started: 2, drafting: 0, in_review: 1, feedback: 0, done: 0 });
    expect(r.progress.total).toBe(3);
    expect(r.progress.recorded).toBe(1);
  });

  it('names the step most recorded passages wait at, earliest step on a tie', () => {
    const p = language();
    publish(p, 'john3', ['c1']);
    publish(p, 'luke15', ['c2']);
    const r = report(p.state(), p.now());
    expect(r.stages.map((s) => s.passages)).toEqual([2, 0, 0, 0]);
    expect(r.stages[2]?.checkpoint).toBe(true);
    expect(r.bottleneck).toBe('2 in Peer Review + Back Translation');
  });

  it('feedback nobody answered is its own bucket and needs attention', () => {
    const p = language();
    publish(p, 'john3', ['c1']);
    const takeId = derivePassage(p.state(), 'john3').latest!.takeId;
    p.run('ayen', (c) => c.recordReview({ commandId: 'rv', takeIds: [takeId], kindId: 'peer', outcome: 'needs_changes', via: 'app', comment: 'Verse 3 is unclear.' }));
    const r = report(p.state(), p.now());
    expect(r.work.feedback).toBe(1);
    expect(r.work.in_review).toBe(0);
    expect(r.attention.feedback).toBe(1);
  });

  it('counts open requests, with nothing overdue: an older request\'s due date counts for nothing', () => {
    const p = language();
    publish(p, 'john3', ['c1']);
    p.run('lead', (c) => c.ask({ commandId: 'late', unitId: 'john3', what: 'review', kindId: 'community', profileId: 'ayen', dueDate: '2026-08-15' }));
    p.run('lead', (c) => c.ask({ commandId: 'soon', unitId: 'john4', what: 'record', profileId: 'akol' }));
    const r = report(p.state(), Date.UTC(2026, 8, 2));
    expect(r.attention).toEqual({ feedback: 0, openRequests: 2, atCheckpoint: expect.any(Number) });
  });

  it('with no review steps a recorded passage is done and nothing is a bottleneck', () => {
    const p = language();
    p.useFlow('collect_only');
    publish(p, 'john3', ['c1']);
    const r = report(p.state(), p.now());
    expect(r.work.done).toBe(1);
    expect(r.stages).toEqual([]);
    expect(r.bottleneck).toBeNull();
  });

  it('groups passages by book in canon order', () => {
    const p = language();
    publish(p, 'john3', ['c1']);
    const r = report(p.state(), p.now());
    expect(r.books.map((b) => [b.label, b.total, b.recorded, b.done])).toEqual([['Luke', 1, 0, 0], ['John', 2, 1, 0]]);
  });

  it('buckets activity into Monday-starting weeks and drops what is older than the window', () => {
    const p = language();
    const now = Date.UTC(2026, 8, 30, 12);
    p.at(now - 7 * DAY * REPORT_WEEKS - DAY);
    publish(p, 'luke15', ['old']);
    p.at(Date.UTC(2026, 8, 27, 23));
    publish(p, 'john3', ['sun']);
    p.at(Date.UTC(2026, 8, 28, 1));
    publish(p, 'john4', ['mon']);
    const r = report(p.state(), now);
    expect(r.activity).toHaveLength(REPORT_WEEKS);
    expect(r.activity.at(-1)).toEqual({ weekStart: '2026-09-28', cards: 0, versions: 1, reviews: 0, requests: 0 });
    expect(r.activity.at(-2)).toMatchObject({ weekStart: '2026-09-21', versions: 1 });
    expect(r.activity.reduce((n, w) => n + w.versions, 0)).toBe(2);
    expect(r.lastActivity?.slice(0, 16)).toBe('2026-09-28T01:00');
  });

  it('a language with no passages reports zeros, not errors', () => {
    const r = report(emptyState(), Date.UTC(2026, 8, 30), { ...DINKA, languageId: 'nus', name: 'Nuer', code: 'nus' });
    expect([r.languageId, r.name, r.code]).toEqual(['nus', 'Nuer', 'nus']);
    expect(r.flowName).toBe('No review flow');
    expect(r.progress.total).toBe(0);
    expect(r.books).toEqual([]);
    expect(r.bottleneck).toBeNull();
    expect(r.lastActivity).toBeNull();
  });

  it('any permutation of the log gives the same reports', () => {
    const events = [...buildFixture(), ...buildStep11Fixture(), ...buildRecordFixture()];
    const now = Date.UTC(2026, 8, 30);
    const canonical = report(fold(events, emptyState()), now);
    expect(canonical.progress.total).toBeGreaterThan(0);
    for (let seed = 1; seed <= 50; seed++) {
      expect(report(fold(shuffle(events, seed), emptyState()), now)).toEqual(canonical);
    }
  });
});

describe('coverage, uploads and the ledger', () => {
  const card = (hash: string) => ({ hash, durationMs: 4000 });
  const record = (p: ReturnType<typeof language>, unitId: string, hash: string) =>
    p.run('akol', (c) => c.addRecording({ commandId: `rec:${hash}`, unitId, recordingId: `r:${hash}`, kind: 'target', card: card(hash) }));
  const stored = (p: ReturnType<typeof language>, hash: string) => p.emit('server', 'v1.BlobStored', { hash, size: 100 });

  it('weights coverage by verses of the canon, recorded and done separately', () => {
    const p = language();
    publish(p, 'john3', ['c1']);
    const r = report(p.state(), p.now());
    expect(r.coverage.recorded.gospels).toBe(Math.round((1000 * 21) / SCOPE_VERSES.gospels) / 10);
    expect(r.coverage.recorded.nt).toBe(Math.round((1000 * 21) / SCOPE_VERSES.nt) / 10);
    expect(r.coverage.recorded.ot).toBe(0);
    expect(r.coverage.done.gospels).toBe(0);
    p.useFlow('collect_only');
    expect(report(p.state(), p.now()).coverage.done.gospels).toBe(r.coverage.recorded.gospels);
  });

  it('dates a milestone by the version that crossed it', () => {
    const p = language();
    p.emit('lead', 'v1.UnitAdded', { unitId: 'mark', parentUnitId: null, kind: 'passage', label: 'Mark 1-16', order: 'c1' });
    p.emit('lead', 'v1.UnitAdded', { unitId: 'johnAll', parentUnitId: null, kind: 'passage', label: 'John 1-21', order: 'c2' });
    publish(p, 'mark', ['m']);
    expect(report(p.state(), p.now()).milestones).toEqual([]);
    p.at(Date.UTC(2026, 8, 20));
    publish(p, 'johnAll', ['j']);
    const r = report(p.state(), p.now());
    expect(r.milestones.map((m) => [m.scope, m.threshold, m.at.slice(0, 10)])).toEqual([['gospels', 25, '2026-09-20']]);
    expect(r.coverage.weekly.at(-1)!.recorded.gospels).toBe(r.coverage.recorded.gospels);
    expect(r.coverage.weekly[0]!.recorded.gospels).toBe(0);
  });

  it('times uploads by the server confirmation and counts each chapter once, in its first month', () => {
    const p = language();
    p.emit('lead', 'v1.UnitAdded', { unitId: 'john3b', parentUnitId: 'john', kind: 'passage', label: 'John 3:22-36', order: 'b3' });
    p.at(Date.UTC(2026, 7, 30));
    record(p, 'john3', 'h1');
    p.at(Date.UTC(2026, 8, 2, 9));
    stored(p, 'h1');
    record(p, 'john3b', 'h2');
    stored(p, 'h2');
    const r = report(p.state(), Date.UTC(2026, 8, 3));
    expect(r.uploads.cards).toBe(2);
    expect(r.uploads.chapters).toBe(1);
    expect(r.uploads.lastAt?.slice(0, 10)).toBe('2026-09-02');
    expect(r.uploads.daily.find((d) => d.day === '2026-09-02')).toEqual({ day: '2026-09-02', cards: 2, chapters: 1 });
    expect(r.ledger.at(-1)).toEqual({ month: '2026-09', chapters: 1, books: [{ bookId: 'joh', label: 'John', chapters: 1 }] });
    expect(r.ledger.at(-2)).toMatchObject({ month: '2026-08', chapters: 0 });
    expect(r.uploads.log.map((e) => [e.label, e.cards, e.verses])).toEqual([['John 3:22-36', 1, 15], ['John 3:1-21', 1, 21]]);
    expect(r.activity.at(-1)!.cards).toBe(2);
  });

  // Past the daily counts, whole weeks were added: the first days of a period counted in the period before too (LAN-775).
  it('the field report counts each recording in one period only, to the day', () => {
    const field = (uploads: string[], window: ReportWindow, now: number) => {
      const p = language();
      uploads.forEach((day, i) => { p.at(Date.parse(`${day}T09:00:00Z`)); record(p, 'john3', `h${i}`); stored(p, `h${i}`); });
      // As the app's Worker sends it and the app reads it.
      const r = JSON.parse(JSON.stringify(report(p.state(), now))) as LanguageReport;
      const fr = fieldReport([{ orgId: 'o', languageId: 'din', updatedAt: new Date(now).toISOString(), report: r }], window, now);
      return [fr.from, fr.cards, fr.previousCards];
    };
    const jan1 = Date.UTC(2027, 0, 1, 12);
    expect(field(['2026-12-03', '2026-12-03'], 'month', jan1)).toEqual(['2026-12-03', 2, 0]);
    // The period before is November 3 to December 2; November 2 is in the same week as its first day.
    expect(field(['2026-11-02', '2026-11-03', '2026-12-02', '2026-12-03'], 'month', jan1)).toEqual(['2026-12-03', 1, 2]);
    // A year's first days share a week with the last days of the year before, also once the daily counts start after them.
    expect(field(['2026-12-31', '2027-01-01', '2027-02-10'], 'ytd', Date.UTC(2027, 5, 30, 12))).toEqual(['2027-01-01', 2, null]);
    expect(field(['2026-12-31', '2027-01-01'], 'ytd', jan1)).toEqual(['2027-01-01', 1, null]);
  });

  it('raises audio recorded weeks ago that never reached the server', () => {
    const p = language();
    const now = Date.UTC(2026, 8, 30);
    p.at(now - 20 * DAY);
    record(p, 'john3', 'old');
    p.at(now - 3 * DAY);
    record(p, 'john4', 'new');
    const r = report(p.state(), now);
    expect(r.alerts).toMatchObject({ stuckCards: 1, stuckPassages: 1, invalidCards: 0 });
    expect(r.alerts.stuckSince?.slice(0, 10)).toBe('2026-09-10');
  });

  it('draws the progress line from when passages were first published and when they were finished', () => {
    const p = language();
    const now = Date.UTC(2026, 8, 30, 12);
    p.at(now - 200 * DAY);
    publish(p, 'luke15', ['old']);
    p.at(Date.UTC(2026, 8, 10, 9));
    publish(p, 'john3', ['a']);
    p.at(Date.UTC(2026, 8, 15, 9));
    const takeId = derivePassage(p.state(), 'john3').latest!.takeId;
    p.run('ayen', (c) => c.recordReview({ commandId: 'rv', takeIds: [takeId], kindId: 'peer', outcome: 'looks_good', via: 'app' }));
    p.at(Date.UTC(2026, 8, 20, 9));
    publish(p, 'john4', ['b']);
    const before = report(p.state(), now);
    expect(before.progressDaily.at(-1)).toEqual({ day: '2026-09-30', recorded: 3, done: 0 });
    // With no steps left, each passage is done as of its last review, or its first version when it had none.
    p.useFlow('collect_only');
    const r = report(p.state(), now);
    expect(r.progressDaily).toHaveLength(PROGRESS_DAYS);
    expect(r.progressDaily[0]).toEqual({ day: '2026-07-03', recorded: 1, done: 1 });
    expect(r.progressDaily.find((d) => d.day === '2026-09-10')).toEqual({ day: '2026-09-10', recorded: 2, done: 1 });
    expect(r.progressDaily.find((d) => d.day === '2026-09-15')).toEqual({ day: '2026-09-15', recorded: 2, done: 2 });
    expect(r.progressDaily.at(-1)).toEqual({ day: '2026-09-30', recorded: 3, done: 3 });
  });

  it('carries the name, country and target an admin set in the organization stream', () => {
    // Why: what defines a language lives in the organization stream; the
    // report reads it from there, never from the language's own stream.
    const ev = (n: number, type: string, payload: unknown) =>
      ({ id: `o${n}`, type, orgId: 'o', streamId: '_org', actorId: 'lead', deviceId: 'd', hlc: encodeHlc(1_700_000_000_000 + n, 0, 'd'), payload }) as AnyEvent;
    const org = foldOrg([
      ev(1, 'v1.LanguageAdded', { languageId: 'din', name: 'Dinka', code: 'din', sourceCode: 'eng' }),
      ev(2, 'v1.LanguageRenamed', { languageId: 'din', name: 'Thuɔŋjäŋ' }),
      ev(3, 'v1.LanguageCountrySet', { languageId: 'din', country: 'SS' }),
      ev(4, 'v1.LanguageTargetSet', { languageId: 'din', scope: 'nt', startDate: '2026-01-01', targetDate: '2027-07-01' })
    ]);
    const p = language();
    const r = report(p.state(), p.now(), languageInfo(org, 'din')!);
    expect([r.languageId, r.name, r.code]).toEqual(['din', 'Thuɔŋjäŋ', 'din']);
    expect(r.country).toBe('SS');
    expect(r.target).toEqual({ scope: 'nt', startDate: '2026-01-01', targetDate: '2027-07-01' });
  });
});

describe('report inputs (decisions.md 142)', () => {
  // Why: the projection pass extracts a language's inputs when it folds the
  // language and stores them as JSON; the app's Worker renders reports
  // from them on later days without folding. A report rendered that way must
  // be the report a fold on that day would give, or Reports would drift
  // from the phone's Status screen until the language next changed.
  const card = (hash: string) => ({ hash, durationMs: 4000 });
  function busy() {
    const p = language();
    p.emit('lead', 'v1.UnitAdded', { unitId: 'mark', parentUnitId: null, kind: 'passage', label: 'Mark 1-16', order: 'c1' });
    p.at(Date.UTC(2025, 9, 1));
    publish(p, 'luke15', ['old']);
    p.at(Date.UTC(2026, 6, 30, 23, 59));
    p.run('akol', (c) => c.addRecording({ commandId: 'rec:h1', unitId: 'john3', recordingId: 'r:h1', kind: 'target', card: card('h1') }));
    p.run('akol', (c) => c.addRecording({ commandId: 'rec:stuck', unitId: 'john4', recordingId: 'r:stuck', kind: 'target', card: card('stuck') }));
    p.at(Date.UTC(2026, 7, 2, 9));
    p.emit('server', 'v1.BlobStored', { hash: 'h1', size: 100 });
    publish(p, 'john3', ['a']);
    p.at(Date.UTC(2026, 8, 10, 9));
    publish(p, 'mark', ['m']);
    const takeId = derivePassage(p.state(), 'john3').latest!.takeId;
    p.run('ayen', (c) => c.recordReview({ commandId: 'rv', takeIds: [takeId], kindId: 'peer', outcome: 'looks_good', via: 'app' }));
    p.at(Date.UTC(2026, 8, 30, 18));
    p.run('akol', (c) => c.addRecording({ commandId: 'rec:h2', unitId: 'john4', recordingId: 'r:h2', kind: 'target', card: card('h2') }));
    p.emit('server', 'v1.BlobStored', { hash: 'h2', size: 100 });
    publish(p, 'john4', ['b']);
    return p;
  }

  it('rendered on any later day, after a trip through JSON, equal the report folded that day', () => {
    const p = busy();
    const state = p.state();
    const extracted = p.now();
    const stored = JSON.parse(JSON.stringify(reportInputs(state, extracted))) as ReportInputs;
    // Same moment, the next minute, a day and a week on, across the stuck
    // cutoff and the log's last day, across month and year ends, and a year on.
    for (const later of [0, 60_000, DAY, 7 * DAY, 13 * DAY + 3_600_000, 14 * DAY, 15 * DAY, 32 * DAY, 92 * DAY, 400 * DAY]) {
      const now = extracted + later;
      expect(renderLanguageReport(stored, DINKA, now), `rendered ${later / DAY} days on`).toEqual(languageReport(state, DINKA, now));
    }
  });

  it('carry no date-dependent window, so the store holds every day, week and month the report can reach', () => {
    const inputs = reportInputs(busy().state(), Date.UTC(2026, 8, 30, 18));
    expect(inputs.v).toBe(REPORT_VERSION);
    expect(Object.keys(inputs.weeks)).toContain('2025-09-29');
    expect(inputs.passageDays[0]![0]).toBe('2025-10-01');
    expect(inputs.uploadDays.map(([day]) => day)).toEqual(['2026-08-02', '2026-09-30']);
    // A card already stuck when extracted is counted, not listed; a recent one keeps its time.
    expect(inputs.stuck).toMatchObject({ cards: 1, unitIds: ['john4'] });
    expect(new Date(inputs.stuck.since!).toISOString().slice(0, 10)).toBe('2026-07-30');
    expect(inputs.unstored).toEqual([]);
    // The log keeps only the days it can still show.
    expect(inputs.log.map((e) => e.day)).toEqual(['2026-09-30']);
  });

  it('any permutation of the log gives the same inputs', () => {
    const p = busy();
    const at = p.now();
    const wanted = reportInputs(p.state(), at);
    for (let i = 0; i < 5; i++) expect(reportInputs(fold(shuffle(p.events, i + 1), emptyState()), at)).toEqual(wanted);
  });
});

describe('reading a report at a moment', () => {
  const base = () => report(language().state(), Date.UTC(2026, 8, 30));
  const now = Date.UTC(2026, 8, 30);

  it('bands a language by days since its last upload', () => {
    const r = base();
    const at = (days: number) => ({ ...r, uploads: { ...r.uploads, lastAt: new Date(now - days * DAY).toISOString() } });
    expect(recencyOf(r, now)).toEqual({ band: 'not_started', days: null });
    expect(recencyOf(at(0), now).band).toBe('active');
    expect(recencyOf(at(13), now).band).toBe('active');
    expect(recencyOf(at(14), now).band).toBe('check_in');
    expect(recencyOf(at(27), now).band).toBe('reminder');
    expect(recencyOf(at(30), now).band).toBe('four_weeks');
    expect(recencyOf(at(40), now).band).toBe('five_weeks');
    expect(recencyOf(at(45), now).band).toBe('inactive');
  });

  it('measures pace against a straight line to the target, and tells behind from stalled by the recent rate', () => {
    const r = base();
    const withCoverage = (now8: number, nowPct: number) => {
      const weekly = r.coverage.weekly.map((w, i, all) => ({ ...w, recorded: { ...w.recorded, nt: i === all.length - 1 ? nowPct : i >= all.length - 9 ? now8 : 0 } }));
      return { ...r, target: { scope: 'nt' as const, startDate: '2026-01-01', targetDate: '2027-01-01' }, coverage: { ...r.coverage, recorded: { ...r.coverage.recorded, nt: nowPct }, weekly } };
    };
    expect(paceOf(r, now)).toBeNull();
    const halfway = Date.UTC(2026, 6, 2, 12);
    expect(paceOf(withCoverage(40, 50), halfway)).toMatchObject({ band: 'on_pace', expected: 50, gap: 0 });
    expect(paceOf(withCoverage(60, 70), halfway)?.band).toBe('ahead');
    // 25 points in eight weeks finishes the remaining 70 by early December: behind, but catching up.
    expect(paceOf(withCoverage(5, 30), halfway)?.band).toBe('behind');
    // 20 points in eight weeks lands after the target date.
    expect(paceOf(withCoverage(10, 30), halfway)?.band).toBe('stalled');
    expect(paceOf(withCoverage(30, 30), halfway)).toMatchObject({ band: 'stalled', projectedFinish: null });
    expect(paceOf(withCoverage(90, 100), halfway)?.band).toBe('complete');
  });
});

describe('weekStartOf', () => {
  it('is the Monday at or before the day, in UTC', () => {
    expect(weekStartOf(Date.UTC(2026, 8, 28))).toBe(Date.UTC(2026, 8, 28));
    expect(weekStartOf(Date.UTC(2026, 8, 30, 18))).toBe(Date.UTC(2026, 8, 28));
    expect(weekStartOf(Date.UTC(2026, 9, 4, 23, 59))).toBe(Date.UTC(2026, 8, 28));
  });
});

describe('mayViewLanguage', () => {
  const org = (() => {
    let seq = 0;
    const ev = (type: string, payload: unknown) => {
      seq += 1;
      return { id: `o${seq}`, type, orgId: 'o', streamId: '_org', actorId: 'lead', deviceId: 'd', hlc: encodeHlc(1_700_000_000_000 + seq, 0, 'd'), payload } as AnyEvent;
    };
    return foldOrg([
      ev('v1.OrgCreated', { name: 'Org' }),
      ...SEED_ROLES.map((r) => ev('v1.RoleDefined', { roleId: r.roleId, name: r.name, privileges: r.privileges })),
      ev('v1.RoleDefined', { roleId: 'recorder', name: 'Recorder', privileges: ['translate'] }),
      ev('v1.LanguageAdded', { languageId: 'din', name: 'Dinka', code: 'din', sourceCode: 'eng' }),
      ev('v1.LanguageAdded', { languageId: 'nus', name: 'Nuer', code: 'nus', sourceCode: 'eng' }),
      ev('v1.MemberAdded', { profileId: 'admin', roleId: 'org_admin', scope: { level: 'org' } }),
      ev('v1.MemberAdded', { profileId: 'coord', roleId: 'coordinator', scope: { level: 'org' } }),
      ev('v1.MemberAdded', { profileId: 'dinka', roleId: 'viewer', scope: { level: 'language', languageId: 'din' } }),
      ev('v1.MemberAdded', { profileId: 'recorder', roleId: 'recorder', scope: { level: 'org' } }),
      ev('v1.MemberAdded', { profileId: 'gone', roleId: 'viewer', scope: { level: 'org' } }),
      ev('v1.MemberRemoved', { profileId: 'gone', scope: { level: 'org' } })
    ]);
  })();

  it('lets org members see every language', () => {
    for (const id of ['admin', 'coord']) {
      expect(mayViewLanguage(org, id, 'din')).toBe(true);
      expect(mayViewLanguage(org, id, 'nus')).toBe(true);
    }
  });

  it('shows a member scoped to one language only that language', () => {
    expect(mayViewLanguage(org, 'dinka', 'din')).toBe(true);
    expect(mayViewLanguage(org, 'dinka', 'nus')).toBe(false);
  });

  it('refuses a stranger, a removed member and a role without view_status', () => {
    for (const id of ['stranger', 'gone', 'recorder']) expect(mayViewLanguage(org, id, 'din')).toBe(false);
  });
});

describe('summarizeReports', () => {
  it('keeps each language\'s id, name and progress, and the time the server caught up', () => {
    // Why: a phone's overview of languages it has not opened reads only this.
    const r = report(language().state(), Date.UTC(2026, 8, 30));
    expect(summarizeReports({ rows: [{ languageId: 'din', report: r }], asOf: '2026-09-30T00:00:00Z' }))
      .toEqual({ rows: [{ languageId: 'din', name: 'Dinka', progress: r.progress }], asOf: '2026-09-30T00:00:00Z' });
  });
});
