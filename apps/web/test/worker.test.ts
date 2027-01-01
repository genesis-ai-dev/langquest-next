import { DatabaseSync } from 'node:sqlite';
import {
  emptyLanguageState, encodeHlc, foldLanguage, REDUCER_VERSION, REPORT_VERSION, reportInputs, SEED_ROLES, takeSnapshot,
  type AnyEvent, type OrgReportsResponse, type ReportInputs
} from '@langquest-next/core';
import { receivedAt } from '@langquest-next/sync';
import { handleApi, type ApiDeps } from '../worker/api';
import { FOLD_ON_CATCH_UP_EVENTS, MemoryCache, OrgFolder, STATE_SAVE_EVERY, type Source } from '../worker/orgFolder';
import { SqlCache, splitText } from '../worker/sqlCache';

/**
 * The app's Worker (decision 44): who gets which languages, and how
 * the per-organization state catches up. Driven by an in-memory log, so no
 * Cloudflare or Supabase is needed.
 */

const ORG = 'org1';

class FakeLog implements Source {
  readonly streams = new Map<string, AnyEvent[]>();
  readonly snapshots = new Map<string, string>();
  readonly pulls: { streamId: string; after: number }[] = [];
  headCalls = 0;
  private seq = 0;

  add(streamId: string, type: string, payload: unknown, id = `e${this.seq + 1}`): string {
    const list = this.streams.get(streamId) ?? [];
    this.seq += 1;
    list.push({ id, type, orgId: ORG, streamId, actorId: 'admin', deviceId: 'd', hlc: encodeHlc(1_790_000_000_000 + this.seq, 0, 'd'), payload, serverSeq: list.length + 1 } as AnyEvent);
    this.streams.set(streamId, list);
    return id;
  }

  /** What the projection worker would have stored for the stream as it stands. */
  snapshot(streamId: string) {
    this.snapshots.set(streamId, JSON.stringify(takeSnapshot(ORG, streamId, this.streams.get(streamId) ?? [])));
  }

  async pull(orgId: string, streamId: string, after: number, limit: number) {
    this.pulls.push({ streamId, after });
    await Promise.resolve();
    return (this.streams.get(streamId) ?? []).filter((e) => orgId === ORG && e.serverSeq! > after).slice(0, limit);
  }

  /** What stream_heads answers; a log without it is pulled to find out. */
  async heads(orgId: string) {
    this.headCalls += 1;
    return orgId === ORG ? Object.fromEntries([...this.streams].map(([id, list]) => [id, list.length])) : {};
  }

  async snapshotMeta(_org: string, streamId: string, reducerVersion: number) {
    const s = this.snapshots.get(streamId);
    if (!s || reducerVersion !== REDUCER_VERSION) return null;
    return { serverSeq: (JSON.parse(s) as { serverSeq: number }).serverSeq, chunks: 1, bytes: s.length };
  }

  async snapshotChunk(_org: string, streamId: string) {
    const s = this.snapshots.get(streamId);
    return s ? JSON.stringify((JSON.parse(s) as { state: unknown }).state) : null;
  }
}

const unit = (unitId: string, label = unitId) => ({ unitId, parentUnitId: null, kind: 'passage', label, order: unitId });

/**
 * Languages din and nus, each with one passage, in two events: a pull reads the event at its cursor again (LAN-755),
 * so one from a cursor of 2 starts after 1, and one from the start after 0. 'admin' at org scope, 'dinka' viewing din. */
function orgLog(): FakeLog {
  const log = new FakeLog();
  log.add('_org', 'v1.OrgCreated', { name: 'Org' });
  for (const r of SEED_ROLES) log.add('_org', 'v1.RoleDefined', { roleId: r.roleId, name: r.name, privileges: r.privileges });
  log.add('_org', 'v1.LanguageAdded', { languageId: 'din', name: 'Dinka', code: 'din', sourceCode: 'eng' });
  log.add('_org', 'v1.LanguageAdded', { languageId: 'nus', name: 'Nuer', code: 'nus', sourceCode: 'eng' });
  log.add('_org', 'v1.MemberAdded', { profileId: 'admin', roleId: 'org_admin', scope: { level: 'org' } });
  log.add('_org', 'v1.MemberAdded', { profileId: 'dinka', roleId: 'viewer', scope: { level: 'language', languageId: 'din' } });
  for (const id of ['din', 'nus']) for (let i = 0; i < 2; i++) log.add(id, 'v1.UnitAdded', unit(`${id[0]}1`));
  return log;
}

const languages = (out: OrgReportsResponse | null) => out!.rows.map((r) => r.languageId);
const report = (out: OrgReportsResponse | null, languageId = 'din') => out!.rows.find((r) => r.languageId === languageId)!.report;

/** The same log without stream_heads, as before the RPC existed. */
const withoutHeads = (log: FakeLog): Source => ({
  pull: log.pull.bind(log), snapshotMeta: log.snapshotMeta.bind(log), snapshotChunk: log.snapshotChunk.bind(log)
});

describe('OrgFolder', () => {
  it('follows a database that went back to a backup: who joined and what was added after it, not what was lost (LAN-755)', async () => {
    for (const woken of [false, true]) {
      const log = orgLog();
      const cache = new MemoryCache();
      let minute = 0;
      const add = (...a: Parameters<FakeLog['add']>) => {
        log.add(...a);
        receivedAt.set(log.streams.get(a[0])!.at(-1)!, (minute += 1) * 60_000);
      };
      const folder = new OrgFolder(log, ORG, cache);
      const backup = new Map([...log.streams].map(([id, list]) => [id, [...list]]));
      add('_org', 'v1.MemberAdded', { profileId: 'lost', roleId: 'viewer', scope: { level: 'org' } });
      add('din', 'v1.UnitAdded', unit('lost'));
      await folder.reportsFor('admin');
      expect(folder.knows('lost')).toBe(true);
      log.streams.clear();
      for (const [id, list] of backup) log.streams.set(id, list);
      // The same numbers, given out again to other events.
      add('_org', 'v1.MemberAdded', { profileId: 'new', roleId: 'viewer', scope: { level: 'org' } });
      add('_org', 'v1.MemberAdded', { profileId: 'newer', roleId: 'viewer', scope: { level: 'org' } });
      add('din', 'v1.UnitAdded', unit('d2'));
      add('din', 'v1.UnitAdded', unit('d3'));
      const after = woken ? new OrgFolder(log, ORG, cache) : folder;
      await after.reportsFor('admin', true);
      expect(['admin', 'new', 'newer', 'lost'].map((p) => after.knows(p)), `woken ${woken}`).toEqual([true, true, true, false]);
      expect(Object.keys((await after.languageState('din'))!.state.units).sort(), `woken ${woken}`).toEqual(['d1', 'd2', 'd3']);
    }
  });

  it('gives each person only the languages they may view', async () => {
    const folder = new OrgFolder(orgLog(), ORG);
    expect(languages(await folder.reportsFor('admin'))).toEqual(['din', 'nus']);
    expect(languages(await folder.reportsFor('dinka'))).toEqual(['din']);
    expect(await folder.reportsFor('stranger')).toBeNull();
    // A Global Viewer, whom the route has checked: every language (decisions.md 158).
    expect(languages(await folder.reportsFor('stranger', false, true))).toEqual(['din', 'nus']);
    expect(folder.knows('stranger')).toBe(false);
    expect(folder.knows('dinka')).toBe(true);
  });

  it('starts a language from its server snapshot and pulls only what came after', async () => {
    const log = orgLog();
    log.snapshot('din');
    log.add('din', 'v1.UnitAdded', unit('d2'));
    const out = await new OrgFolder(log, ORG).reportsFor('admin');
    expect(log.pulls.filter((p) => p.streamId === 'din')).toEqual([{ streamId: 'din', after: 1 }]);
    expect(report(out).progress.total).toBe(2);
  });

  it('answers from memory for a minute, then catches up from its cursor', async () => {
    let now = Date.UTC(2026, 8, 30, 12);
    const log = orgLog();
    const folder = new OrgFolder(withoutHeads(log), ORG, new MemoryCache(), () => now);
    const first = await folder.reportsFor('admin');
    const pulled = log.pulls.length;
    log.add('_org', 'v1.LanguageRenamed', { languageId: 'din', name: 'Renamed' });
    now += 30_000;
    expect(report(await folder.reportsFor('admin')).name).toBe('Dinka');
    expect(log.pulls.length).toBe(pulled);
    now += 31_000;
    const later = await folder.reportsFor('admin');
    expect(report(later).name).toBe('Renamed');
    expect(log.pulls.slice(pulled).find((p) => p.streamId === 'din')).toEqual({ streamId: 'din', after: 1 });
    expect(Date.parse(later!.asOf) - Date.parse(first!.asOf)).toBe(61_000);
  });

  it('shares one pass among requests that arrive together', async () => {
    const log = orgLog();
    const folder = new OrgFolder(log, ORG);
    await Promise.all([folder.reportsFor('admin'), folder.reportsFor('dinka')]);
    expect(log.pulls.filter((p) => p.streamId === '_org')).toHaveLength(1);
    expect(log.headCalls).toBe(1);
  });

  it('a fresh request during a pass waits for one that starts after it, so a save just made is in it', async () => {
    const log = orgLog();
    const folder = new OrgFolder(log, ORG);
    const running = folder.reportsFor('admin');
    log.add('_org', 'v1.LanguageRenamed', { languageId: 'din', name: 'Saved just now' });
    const [a, b] = await Promise.all([folder.reportsFor('admin', true), folder.reportsFor('dinka', true), running]);
    expect(report(a).name).toBe('Saved just now');
    expect(report(b).name).toBe('Saved just now');
    expect(log.headCalls).toBe(2);
  });

  it('refolds a language when a redaction targets something already folded', async () => {
    const log = orgLog();
    const folder = new OrgFolder(withoutHeads(log), ORG);
    const added = log.add('din', 'v1.UnitAdded', unit('d2', 'Mistake'));
    expect(report(await folder.reportsFor('admin')).progress.total).toBe(2);
    log.add('din', 'v1.Redacted', { eventId: added });
    expect(report(await folder.reportsFor('admin', true)).progress.total).toBe(1);
    expect(log.pulls.filter((p) => p.streamId === 'din').map((p) => p.after)).toEqual([0, 3, 0]);
  });

  it('refolds every language when the organization changes, without pulling them again', async () => {
    let now = Date.UTC(2026, 8, 30, 12);
    const log = orgLog();
    const folder = new OrgFolder(log, ORG, new MemoryCache(), () => now);
    await folder.reportsFor('admin');
    log.pulls.length = 0;
    log.add('_org', 'v1.LanguageCountrySet', { languageId: 'nus', country: 'SS' });
    now += 61_000;
    const out = await folder.reportsFor('admin');
    expect(log.pulls).toEqual([{ streamId: '_org', after: 9 }]);
    expect(report(out, 'nus').country).toBe('SS');
  });
});

describe('OrgFolder across evictions (decision 44, amended 2026-10-03)', () => {
  const at = Date.UTC(2026, 9, 3, 12);

  it('asks for the heads and pulls only the languages that moved', async () => {
    let now = at;
    const log = orgLog();
    const folder = new OrgFolder(log, ORG, new MemoryCache(), () => now);
    await folder.reportsFor('admin');
    log.pulls.length = 0;
    log.add('nus', 'v1.UnitAdded', unit('n2'));
    now += 61_000;
    const out = await folder.reportsFor('admin');
    expect(log.pulls).toEqual([{ streamId: 'nus', after: 1 }]);
    expect(report(out, 'nus').progress.total).toBe(2);
  });

  it('wakes from its cache with one heads query and no pulls when nothing moved', async () => {
    const log = orgLog();
    const cache = new MemoryCache();
    const first = await new OrgFolder(log, ORG, cache, () => at).reportsFor('admin');
    log.pulls.length = 0;
    log.headCalls = 0;
    // A new object after an eviction: empty memory, the same storage.
    const woken = await new OrgFolder(log, ORG, cache, () => at + 3_600_000).reportsFor('admin');
    expect(log.headCalls).toBe(1);
    expect(log.pulls).toEqual([]);
    expect(woken!.rows.map((r) => r.report.name)).toEqual(first!.rows.map((r) => r.report.name));
    expect(languages(await new OrgFolder(log, ORG, cache, () => at).reportsFor('dinka'))).toEqual(['din']);
  });

  it('catches up a woken language from its cached fold, not from the start', async () => {
    const log = orgLog();
    const cache = new MemoryCache();
    await new OrgFolder(log, ORG, cache, () => at).reportsFor('admin');
    log.add('din', 'v1.UnitAdded', unit('d2'));
    log.pulls.length = 0;
    const out = await new OrgFolder(log, ORG, cache, () => at).reportsFor('admin');
    expect(log.pulls).toEqual([{ streamId: 'din', after: 1 }]);
    expect(report(out).progress.total).toBe(2);
  });

  it('refolds the reports of a language that did not move when the day turns', async () => {
    const log = orgLog();
    const cache = new MemoryCache();
    await new OrgFolder(log, ORG, cache, () => at).reportsFor('admin');
    const tomorrow = await new OrgFolder(log, ORG, cache, () => at + 86_400_000).reportsFor('admin');
    expect(log.pulls.filter((p) => p.after > 0)).toEqual([]);
    expect(JSON.parse((await cache.get('summary:din'))!).day).toBe('2026-10-04');
    expect(tomorrow!.rows).toHaveLength(2);
  });

  it('ignores what another reducer or report version cached', async () => {
    const log = orgLog();
    const cache = new MemoryCache();
    await new OrgFolder(log, ORG, cache, () => at).reportsFor('admin');
    for (const [key, text] of cache.data) cache.data.set(key, JSON.stringify({ ...JSON.parse(text), v: REDUCER_VERSION - 1, rv: REPORT_VERSION - 1 }));
    log.pulls.length = 0;
    await new OrgFolder(log, ORG, cache, () => at).reportsFor('admin');
    expect(log.pulls.map((p) => p.after)).toEqual([0, 0, 0]);
  });

  it('writes a fold when it is new, after a redaction, and then only every so often', async () => {
    let now = at;
    const log = orgLog();
    const cache = new MemoryCache();
    const folder = new OrgFolder(log, ORG, cache, () => now);
    const added = log.add('din', 'v1.UnitAdded', unit('d2', 'Mistake'));
    await folder.reportsFor('admin');
    const cachedCursor = () => (JSON.parse(cache.data.get('state:din')!) as { cursor: number }).cursor;
    expect(cachedCursor()).toBe(3);
    log.add('din', 'v1.UnitAdded', unit('d3'));
    await folder.reportsFor('admin', true);
    expect(cachedCursor()).toBe(3);
    expect(JSON.parse(cache.data.get('summary:din')!).cursor).toBe(4);
    log.add('din', 'v1.Redacted', { eventId: added });
    await folder.reportsFor('admin', true);
    expect(cachedCursor()).toBe(5);
    expect(cache.data.get('state:din')).not.toContain('Mistake');
    for (let i = 0; i < STATE_SAVE_EVERY; i++) log.add('din', 'v1.UnitAdded', unit(`m${i}`));
    now += 61_000;
    await folder.reportsFor('admin');
    expect(cachedCursor()).toBe(5 + STATE_SAVE_EVERY);
  });

  it('keeps nothing for an organization with no log', async () => {
    const cache = new MemoryCache();
    expect(await new OrgFolder(new FakeLog(), 'nobody', cache).reportsFor('admin')).toBeNull();
    expect(cache.data.size).toBe(0);
  });
});

describe('OrgFolder with the report inputs the projection pass stored (decision 142)', () => {
  const at = Date.UTC(2026, 9, 19, 12);

  /** The log, plus what the pass would have stored: each listed language's inputs at its head, written at `writtenAt`. */
  function withInputs(log: FakeLog, languages: string[], writtenAt = at - 60_000) {
    const stored = new Map<string, { seq: number; at: number; inputs: ReportInputs }>();
    const store = (id: string) => {
      const events = log.streams.get(id) ?? [];
      stored.set(id, { seq: events.length, at: writtenAt, inputs: reportInputs(foldLanguage(events, emptyLanguageState()), writtenAt) });
    };
    for (const id of languages) store(id);
    let reads = 0;
    const source: Source = {
      pull: log.pull.bind(log), snapshotMeta: log.snapshotMeta.bind(log), snapshotChunk: log.snapshotChunk.bind(log), heads: log.heads.bind(log),
      reportHeads: async () => Object.fromEntries([...stored].map(([id, s]) => [id, { seq: s.seq, at: s.at }])),
      reportInputs: async (_org, id) => { reads += 1; return stored.get(id) ?? null; }
    };
    return { source, store, reads: () => reads };
  }
  const languagePulls = (log: FakeLog) => log.pulls.filter((p) => p.streamId !== '_org');

  it('renders a stored language without pulling or folding it, and the report is the one a fold gives', async () => {
    const log = orgLog();
    const { source } = withInputs(log, ['din', 'nus']);
    const out = await new OrgFolder(source, ORG, new MemoryCache(), () => at).reportsFor('admin');
    expect(languagePulls(log)).toEqual([]);
    const folded = await new OrgFolder(orgLog(), ORG, new MemoryCache(), () => at).reportsFor('admin');
    expect(out!.rows).toEqual(folded!.rows);
  });

  it('folds a language the pass has not stored yet, as before', async () => {
    const log = orgLog();
    const { source } = withInputs(log, ['din']);
    const out = await new OrgFolder(source, ORG, new MemoryCache(), () => at).reportsFor('admin');
    expect(languagePulls(log).map((p) => p.streamId)).toEqual(['nus']);
    expect(languages(out)).toEqual(['din', 'nus']);
  });

  it('never folds a language too big for the isolate: it is being prepared until the pass stores its inputs', async () => {
    // Why: a Bible-size language folded whole does not fit the object's 128 MB (decisions.md 132, 147). Before the pass
    // first reaches it, or after a new REPORT_VERSION until the pass rewrites it, it has no stored inputs.
    const log = orgLog();
    const { source, store } = withInputs(log, ['din']);
    const heads = source.heads!;
    source.heads = async (org) => ({ ...(await heads(org)), nus: FOLD_ON_CATCH_UP_EVENTS + 1 });
    let now = at;
    const folder = new OrgFolder(source, ORG, new MemoryCache(), () => now);
    const out = await folder.reportsFor('admin');
    expect(languagePulls(log)).toEqual([]);
    expect(languages(out)).toEqual(['din']);
    expect(out!.preparing).toEqual([{ languageId: 'nus', name: 'Nuer' }]);
    // Asked for fresh, still no fold; once the pass has stored its inputs, its report shows.
    expect((await folder.reportsFor('admin', true))!.preparing).toHaveLength(1);
    store('nus');
    now += 60_000;
    const later = await folder.reportsFor('admin', true);
    expect(languagePulls(log)).toEqual([]);
    expect(languages(later)).toEqual(['din', 'nus']);
    expect(later!.preparing).toBeUndefined();
  });

  it('folds every language when the stored inputs cannot be read', async () => {
    const log = orgLog();
    const { source } = withInputs(log, ['din', 'nus']);
    source.reportHeads = async () => { throw new Error('relation "language_report_inputs" does not exist'); };
    await new OrgFolder(source, ORG, new MemoryCache(), () => at).reportsFor('admin');
    expect(languagePulls(log).map((p) => p.streamId).sort()).toEqual(['din', 'nus']);
  });

  it('asks for the stored inputs and the heads together, so a pass waits for one trip to the database and not two', async () => {
    // Why: a page that shows Reports polls every 5 minutes, so each poll is a pass, and the two questions,
    // asked one after the other, made every poll wait for a second trip to the database (LAN-556).
    const log = orgLog();
    const { source } = withInputs(log, ['din', 'nus']);
    const heads = source.heads!;
    const reportHeads = source.reportHeads!;
    const asked: string[] = [];
    let answerHeads = () => {};
    source.heads = async (org) => {
      asked.push('heads');
      await new Promise<void>((resolve) => { answerHeads = resolve; });
      return heads(org);
    };
    source.reportHeads = async (org) => {
      asked.push('reportHeads');
      return reportHeads(org);
    };
    const out = new OrgFolder(source, ORG, new MemoryCache(), () => at).reportsFor('admin');
    await new Promise((resolve) => setTimeout(resolve, 0));
    // The heads have not answered yet, and the stored inputs are already asked for.
    expect(asked.sort()).toEqual(['heads', 'reportHeads']);
    answerHeads();
    expect(languages(await out)).toEqual(['din', 'nus']);
    expect(languagePulls(log)).toEqual([]);
  });

  it('folds every language when the stored inputs fail while the heads are still on their way', async () => {
    // The stored inputs are asked before the heads answer: their failure must still mean "fold", never a failed pass.
    const log = orgLog();
    const { source } = withInputs(log, ['din', 'nus']);
    const heads = source.heads!;
    let answerHeads = () => {};
    source.heads = async (org) => {
      await new Promise<void>((resolve) => { answerHeads = resolve; });
      return heads(org);
    };
    source.reportHeads = async () => { throw new Error('relation "language_report_inputs" does not exist'); };
    const out = new OrgFolder(source, ORG, new MemoryCache(), () => at).reportsFor('admin');
    await new Promise((resolve) => setTimeout(resolve, 0));
    answerHeads();
    expect(languages(await out)).toEqual(['din', 'nus']);
    expect(languagePulls(log).map((p) => p.streamId).sort()).toEqual(['din', 'nus']);
  });

  it('renders again when the day turns or the language is renamed, from the inputs it has, and reads only the ones that moved', async () => {
    // Why: every organization event, and each new day, read every language's inputs again while a phone waited.
    const log = orgLog();
    const { source, reads, store } = withInputs(log, ['din', 'nus']);
    const cache = new MemoryCache();
    let now = at;
    const folder = new OrgFolder(source, ORG, cache, () => now);
    await folder.reportsFor('admin');
    expect(reads()).toBe(2);
    log.add('_org', 'v1.LanguageRenamed', { languageId: 'din', name: 'Thuɔŋjäŋ' });
    expect(report(await folder.reportsFor('admin', true)).name).toBe('Thuɔŋjäŋ');
    now += 86_400_000;
    // Read back from the cache, as after the object was let go.
    const tomorrow = await new OrgFolder(source, ORG, cache, () => now).reportsFor('admin');
    expect(report(tomorrow).name).toBe('Thuɔŋjäŋ');
    expect(report(tomorrow).activity.at(-1)!.weekStart <= '2026-10-20').toBe(true);
    expect(reads()).toBe(2);
    log.add('din', 'v1.UnitAdded', unit('d2'));
    store('din');
    expect(report(await folder.reportsFor('admin', true)).progress.total).toBe(2);
    expect(reads()).toBe(3);
    expect(languagePulls(log)).toEqual([]);
  });

  it('leaves every report as it is when the organization changes in another way', async () => {
    const log = orgLog();
    const { source, reads } = withInputs(log, ['din', 'nus']);
    const cache = new MemoryCache();
    const folder = new OrgFolder(source, ORG, cache, () => at);
    const before = await folder.reportsFor('admin');
    const written = new Map([...cache.data].filter(([key]) => key !== 'org'));
    log.add('_org', 'v1.LanguageCountrySet', { languageId: 'nus', country: 'ET' });
    log.add('_org', 'v1.LanguageRenamed', { languageId: 'nus', name: 'Thok Naath' });
    const after = await folder.reportsFor('admin', true);
    expect(reads()).toBe(2);
    expect(cache.data.get('summary:din')).toBe(written.get('summary:din'));
    expect(after!.rows.find((r) => r.languageId === 'din')).toEqual(before!.rows.find((r) => r.languageId === 'din'));
  });

  it('a catch-up folds a small language whose stored inputs are behind, and a plain read after it keeps the newer figures', async () => {
    // Why: "Catch up with the server" (fresh) promises the log's tail now; a
    // coordinator who just asked someone to record looks for it on Reports
    // (JRN-005). The stored inputs lag until the next projection pass.
    const log = orgLog();
    const { source } = withInputs(log, ['din', 'nus']);
    let now = at;
    const folder = new OrgFolder(source, ORG, new MemoryCache(), () => now);
    await folder.reportsFor('admin');
    log.add('din', 'v1.UnitAdded', unit('d2'));
    now += 61_000;
    expect(report(await folder.reportsFor('admin')).progress.total).toBe(1);
    expect(languagePulls(log)).toEqual([]);
    const caught = await folder.reportsFor('admin', true);
    expect(report(caught).progress.total).toBe(2);
    expect(languagePulls(log).map((p) => p.streamId)).toEqual(['din']);
    now += 61_000;
    expect(report(await folder.reportsFor('admin')).progress.total).toBe(2);
  });

  it('a catch-up leaves a language past the limit on its stored inputs', async () => {
    const log = orgLog();
    const { source } = withInputs(log, ['din', 'nus']);
    const heads = source.heads!;
    source.heads = async (org) => ({ ...(await heads(org)), din: FOLD_ON_CATCH_UP_EVENTS + 1 });
    await new OrgFolder(source, ORG, new MemoryCache(), () => at).reportsFor('admin', true);
    expect(languagePulls(log)).toEqual([]);
  });

  it('says the figures are as of the inputs\' writing once the stream has moved past them', async () => {
    const log = orgLog();
    const writtenAt = at - 5 * 60_000;
    const { source, store } = withInputs(log, ['din', 'nus'], writtenAt);
    let now = at;
    const folder = new OrgFolder(source, ORG, new MemoryCache(), () => now);
    expect((await folder.reportsFor('admin'))!.asOf).toBe(new Date(at).toISOString());
    log.add('din', 'v1.UnitAdded', unit('d2'));
    now += 61_000;
    expect((await folder.reportsFor('admin'))!.asOf).toBe(new Date(writtenAt).toISOString());
    // A member who sees only that language is told the same.
    expect((await folder.reportsFor('dinka'))!.asOf).toBe(new Date(writtenAt).toISOString());
    store('din');
    now += 61_000;
    const caught = await folder.reportsFor('admin');
    expect(caught!.asOf).toBe(new Date(now).toISOString());
    expect(report(caught).progress.total).toBe(2);
  });
});

describe('OrgFolder memory limits (V4)', () => {
  const at = Date.UTC(2026, 9, 3, 12);

  /** The log's source, counting how many languages are being pulled at once. */
  function counting(log: FakeLog) {
    const seen = { active: new Set<string>(), max: 0 };
    const source: Source = {
      ...withoutHeads(log),
      pull: async (orgId, streamId, after, limit) => {
        if (streamId !== '_org') seen.active.add(streamId);
        seen.max = Math.max(seen.max, seen.active.size);
        await new Promise((r) => setTimeout(r, 1));
        const out = await log.pull(orgId, streamId, after, limit);
        seen.active.delete(streamId);
        return out;
      }
    };
    return { seen, source };
  }

  it('holds folds only up to a byte budget, least recently used out, and always one', async () => {
    const log = orgLog();
    const tight = new OrgFolder(log, ORG, new MemoryCache(), () => at, undefined, { stateBudgetBytes: 1 });
    await tight.reportsFor('admin');
    expect(tight.heldLanguages()).toHaveLength(1);
    const roomy = new OrgFolder(log, ORG, new MemoryCache(), () => at, undefined, { stateBudgetBytes: 10_000_000 });
    await roomy.reportsFor('admin');
    expect(roomy.heldLanguages().sort()).toEqual(['din', 'nus']);
  });

  it('lets go of what the budget cannot hold beside the next fold before folding it, not after', async () => {
    // Why: a fold of about the budget was held while the next language was folded, two in the isolate at
    // once; the 6 × 5000 case of test/memory ran out of memory on four runs in ten (2026-10-20).
    const log = orgLog();
    const heldAtFold: Record<string, string[]> = {};
    let folder: OrgFolder | null = null;
    const source: Source = {
      ...withoutHeads(log), heads: log.heads.bind(log),
      async pull(orgId, streamId, after, limit) {
        if (streamId !== '_org' && after === 0) heldAtFold[streamId] = folder!.heldLanguages();
        return log.pull(orgId, streamId, after, limit);
      }
    };
    // One small fold fits; a language of unknown size counts as large, so it never shares the budget.
    folder = new OrgFolder(source, ORG, new MemoryCache(), () => at, undefined, { stateBudgetBytes: 1_000_000, largeStateBytes: 1_000_000 });
    await folder.reportsFor('admin');
    expect(heldAtFold).toEqual({ din: [], nus: [] });
    expect(folder.heldLanguages()).toEqual(['nus']);
  });

  it('still answers for a language whose fold was dropped, reading it back from the cache', async () => {
    const log = orgLog();
    const folder = new OrgFolder(log, ORG, new MemoryCache(), () => at, undefined, { stateBudgetBytes: 1 });
    await folder.reportsFor('admin');
    const dropped = ['din', 'nus'].find((id) => !folder.heldLanguages().includes(id))!;
    log.pulls.length = 0;
    expect(await folder.languageState(dropped)).not.toBeNull();
    expect(log.pulls).toEqual([{ streamId: dropped, after: 1 }]);
    expect(folder.heldLanguages()).toEqual([dropped]);
  });

  it('refreshes small languages together and a large one alone', async () => {
    const log = orgLog();
    const cache = new MemoryCache();
    const first = counting(log);
    await new OrgFolder(first.source, ORG, cache, () => at).reportsFor('admin');
    // No size known yet: each runs alone, since four large languages folded at
    // once ran an organization's object out of memory (test/memory).
    expect(first.seen.max).toBe(1);
    // The next day every language is refolded; with a tiny threshold both are large.
    const large = counting(log);
    await new OrgFolder(large.source, ORG, cache, () => at + 86_400_000, undefined, { largeStateBytes: 1 }).reportsFor('admin');
    expect(large.seen.max).toBe(1);
    // With the default threshold the same two small languages go together again.
    const small = counting(log);
    await new OrgFolder(small.source, ORG, cache, () => at + 2 * 86_400_000).reportsFor('admin');
    expect(small.seen.max).toBe(2);
  });

  it('lets go of a large fold once it is in the cache, and records its size', async () => {
    const log = orgLog();
    const cache = new MemoryCache();
    const folder = new OrgFolder(log, ORG, cache, () => at, undefined, { largeStateBytes: 1 });
    await folder.reportsFor('admin');
    expect(folder.heldLanguages()).toEqual([]);
    expect(cache.data.has('state:din')).toBe(true);
    expect(JSON.parse(cache.data.get('summary:din')!).bytes).toBeGreaterThan(0);
  });
});

describe('the object\'s SQLite cache', () => {
  const sqlite = () => {
    const db = new DatabaseSync(':memory:');
    return new SqlCache({
      // Like the object's sql.exec, a statement runs when it is called.
      exec: (query, ...bindings) => {
        const statement = db.prepare(query);
        const rows = /^\s*select/i.test(query) ? statement.all(...(bindings as never[])) : (statement.run(...(bindings as never[])), []);
        return { toArray: () => rows as Record<string, unknown>[] };
      },
      transactionSync: (fn) => {
        db.exec('begin');
        try { const out = fn(); db.exec('commit'); return out; } catch (e) { db.exec('rollback'); throw e; }
      }
    });
  };

  it('splits long text into parts without breaking a surrogate pair, and joins it back', async () => {
    const text = `ab${'😀'.repeat(5)}c`;
    const parts = splitText(text, 3);
    expect(parts.join('')).toBe(text);
    expect(parts.every((p) => !/[\ud800-\udbff]$/.test(p))).toBe(true);
    const cache = sqlite();
    const long = 'é😀x'.repeat(300_000);
    await cache.put('k', long);
    expect(await cache.get('k')).toBe(long);
    await cache.put('k', 'short');
    expect(await cache.get('k')).toBe('short');
    expect(await cache.get('missing')).toBeNull();
  });
});

describe('the reports API', () => {
  const body = { rows: [], asOf: '2026-09-30T12:00:00.000Z' };
  const deps = (over: Partial<ApiDeps> = {}): ApiDeps & { calls: unknown[][] } => {
    const calls: unknown[][] = [];
    return {
      calls,
      profileOf: async (token) => (token === 'good' ? 'p1' : null),
      orgsOf: async (profileId) => (profileId === 'p1' ? ['org 1', 'o'] : []),
      reports: async (...args) => { calls.push(args); return body; },
      ...over
    };
  };
  const get = (path: string, token?: string, method = 'GET') =>
    new Request(`https://dash.example${path}`, { method, headers: token ? { authorization: `Bearer ${token}` } : {} });

  it('answers a member with their rows, never cached, and passes fresh on', async () => {
    const d = deps();
    const res = await handleApi(get('/api/orgs/org%201/reports?fresh=1', 'good'), d);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(await res.json()).toEqual(body);
    expect(d.calls).toEqual([['org 1', 'p1', true]]);
  });

  it('tells apps from before decision 126 that nothing is overdue, so their old tile reads 0, not NaN', async () => {
    const attention = { feedback: 1, openRequests: 3, atCheckpoint: 0 };
    const rows = [{ languageId: 'l1', report: { attention } as never }];
    const res = await handleApi(get('/api/orgs/o/reports', 'good'), deps({ reports: async () => ({ rows, asOf: body.asOf }) }));
    expect((await res.json<{ rows: { report: { attention: unknown } }[] }>()).rows[0]!.report.attention).toEqual({ ...attention, overdueRequests: 0 });
  });

  it('refuses a missing or bad token before touching the organization', async () => {
    const d = deps();
    expect((await handleApi(get('/api/orgs/o/reports'), d)).status).toBe(401);
    expect((await handleApi(get('/api/orgs/o/reports', 'forged'), d)).status).toBe(401);
    expect(d.calls).toEqual([]);
  });

  it('asks about membership before waking the organization, so naming one wakes nothing', async () => {
    // Why: any signed-in account could otherwise create or wake an object
    // per made-up id, and make a real one read the database with fresh=1.
    const d = deps();
    const res = await handleApi(get('/api/orgs/someone-else/reports?fresh=1', 'good'), d);
    expect(res.status).toBe(403);
    expect(d.calls).toEqual([]);
  });

  it('answers a Global Viewer whose access is on for any organization, every language (decisions.md 158)', async () => {
    const d = deps({ globalViewerOn: async (token) => token === 'good' });
    expect((await handleApi(get('/api/orgs/someone-else/reports', 'good'), d)).status).toBe(200);
    expect(d.calls).toEqual([['someone-else', 'p1', false, true]]);
    // A member is answered as a member, with only their own languages.
    expect((await handleApi(get('/api/orgs/o/reports', 'good'), d)).status).toBe(200);
    expect(d.calls[1]).toEqual(['o', 'p1', false]);
    // Access off (no aal2 session, or revoked): no.
    const off = deps({ globalViewerOn: async () => false });
    expect((await handleApi(get('/api/orgs/someone-else/reports', 'good'), off)).status).toBe(403);
    expect(off.calls).toEqual([]);
  });

  it('tells a stranger no, and a failure apart from a refusal', async () => {
    expect((await handleApi(get('/api/orgs/o/reports', 'good'), deps({ reports: async () => null }))).status).toBe(403);
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await handleApi(get('/api/orgs/o/reports', 'good'), deps({ reports: async () => { throw new Error('down'); } }))).status).toBe(502);
    err.mockRestore();
  });

  it('answers a summary view with each language\'s progress alone', async () => {
    const summary = { name: 'Dinka', progress: { total: 3, recorded: 1, done: 0, steps: [], waiting: 0, feedback: 0 } };
    const d = deps({ reports: async () => ({ rows: [{ languageId: 'din', report: summary as never }], asOf: body.asOf }) });
    const res = await handleApi(get('/api/orgs/o/reports?view=summary', 'good'), d);
    expect(await res.json()).toEqual({ rows: [{ languageId: 'din', name: 'Dinka', progress: summary.progress }], asOf: body.asOf });
  });

  it('writes the rows once, and keeps the validator phones already hold: a digest of the rows alone, or of rows and preparing', async () => {
    const digest = async (text: string) => `"${[...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))).slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('')}"`;
    const plain = { rows: [{ languageId: 'din', report: { attention: { overdueRequests: 5 } } as never }], asOf: body.asOf };
    const res = await handleApi(get('/api/orgs/o/reports', 'good'), deps({ reports: async () => plain }));
    const sent = await res.json() as { rows: { report: { attention: { overdueRequests: number } } }[]; asOf: string };
    expect(sent.asOf).toBe(body.asOf);
    expect(sent.rows[0]!.report.attention.overdueRequests).toBe(0);
    expect(res.headers.get('etag')).toBe(await digest(JSON.stringify(sent.rows)));
    const preparing = [{ languageId: 'nus', name: 'Nuer' }];
    const waiting = await handleApi(get('/api/orgs/o/reports', 'good'), deps({ reports: async () => ({ ...plain, preparing } as never) }));
    const again = await waiting.json() as { rows: unknown; preparing: unknown };
    expect(again.preparing).toEqual(preparing);
    expect(waiting.headers.get('etag')).toBe(await digest(JSON.stringify({ rows: again.rows, preparing })));
  });

  it('answers an unchanged request with a 304 that still says how fresh it is', async () => {
    const first = await handleApi(get('/api/orgs/o/reports', 'good'), deps());
    const etag = first.headers.get('etag')!;
    expect(etag).toMatch(/^"[0-9a-f]{32}"$/);
    expect(first.headers.get('x-as-of')).toBe(body.asOf);
    const later = { rows: [], asOf: '2026-09-30T12:05:00.000Z' };
    const again = new Request('https://dash.example/api/orgs/o/reports', { headers: { authorization: 'Bearer good', 'if-none-match': etag } });
    const res = await handleApi(again, deps({ reports: async () => later }));
    expect(res.status).toBe(304);
    expect(res.headers.get('x-as-of')).toBe(later.asOf);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(await res.text()).toBe('');
  });

  it('names the languages whose report is being prepared, and a language becoming ready changes the ETag', async () => {
    const preparing = [{ languageId: 'big', name: 'Koro Miyan' }];
    const waiting = await handleApi(get('/api/orgs/o/reports', 'good'), deps({ reports: async () => ({ ...body, preparing }) }));
    expect((await waiting.json<{ preparing: unknown }>()).preparing).toEqual(preparing);
    const ready = await handleApi(get('/api/orgs/o/reports', 'good'), deps());
    expect(waiting.headers.get('etag')).not.toBe(ready.headers.get('etag'));
  });

  it('lets a local development origin call it, and nobody else', async () => {
    const from = (origin: string, method = 'GET') => new Request('https://dash.example/api/orgs/o/reports', { method, headers: { origin, authorization: 'Bearer good' } });
    const local = await handleApi(from('http://localhost:8081'), deps());
    expect(local.headers.get('access-control-allow-origin')).toBe('http://localhost:8081');
    expect(local.headers.get('access-control-expose-headers')).toBe('etag, x-as-of, content-range, accept-ranges, content-length, x-source');
    const preflight = await handleApi(from('http://127.0.0.1:8081', 'OPTIONS'), deps());
    expect(preflight.status).toBe(204);
    // x-backup-size: the size of a backup the web app begins to upload (backups.ts).
    expect(preflight.headers.get('access-control-allow-headers')).toBe('authorization, if-none-match, content-type, range, x-backup-size, x-crc32');
    expect((await handleApi(from('https://evil.example'), deps())).headers.get('access-control-allow-origin')).toBeNull();
  });

  it('knows only its one route and method', async () => {
    expect((await handleApi(get('/api/orgs/o/other', 'good'), deps())).status).toBe(404);
    expect((await handleApi(get('/api/orgs/o/reports', 'good', 'POST'), deps())).status).toBe(405);
    expect((await handleApi(get('/api/orgs/%E0%A4%A/reports', 'good'), deps())).status).toBe(400);
  });
});
