import { readdirSync, readFileSync } from 'node:fs';
import { BACKGROUND_RPCS, BATTERY_RATE_MIN_SEC, batteryWords, buildLabel, jobSignals, signals, slowRpcs, spentWords, type InstallSummary, type JobStat, type LanguageHealth } from '../server/diagSignals';

// The hypotheses a report leads with. Each case is a cause we expect to
// meet in the field, stated as the numbers it leaves behind.

const health = (over: Partial<LanguageHealth> = {}): LanguageHealth => ({
  events: { events: 500, maxSeq: 500, events7d: 10, lastEventAt: null },
  reducerVersion: 6,
  snapshots: [{ reducerVersion: 6, seq: 450, createdAt: '', tail: 50, bytes: 1000 }],
  blobs: { count: 0, bytes: 0, maxBytes: 0 },
  roles: {},
  ...over
});

const install = (over: Partial<InstallSummary> = {}): InstallSummary => ({
  profileId: 't1', context: {}, lastSeen: '', clockAheadS: 0,
  sync: null, transfer: null, load: null, snapshots: null, device: null, errors: null, releases: null,
  ...over
});

const texts = (sum: Record<string, InstallSummary>, h = health()) => signals(h, [], sum, []).map((s) => `${s.level}: ${s.text}`);

describe('diagnostic signals', () => {
  it('a healthy language and phone say nothing', () => {
    expect(texts({ a: install({ transfer: { down: { count: 10, bytes: 10e6, ms: 50_000, fetchMs: 40_000, verifyMs: 5_000 } } }) })).toEqual([]);
  });

  it('blames a missing snapshot when a cold phone must fold the whole log', () => {
    const t = texts({}, health({ events: { events: 90_000, maxSeq: 90_000, events7d: 0, lastEventAt: null }, snapshots: [] }));
    expect(t[0]).toMatch(/^problem: No snapshot for reducer 6: a new phone folds all 90000 events/);
  });

  it('tells a slow link from a slow phone', () => {
    const link = texts({ a: install({ transfer: { down: { count: 5, bytes: 500_000, ms: 60_000, fetchMs: 55_000, verifyMs: 1_000 } } }) });
    expect(link.join('\n')).toMatch(/slow link/);
    expect(link.join('\n')).not.toMatch(/the phone, not the link/);
    const phone = texts({ a: install({ transfer: { down: { count: 5, bytes: 50e6, ms: 60_000, fetchMs: 20_000, verifyMs: 40_000 } } }) });
    expect(phone.join('\n')).toMatch(/the phone, not the link, is the bottleneck/);
    expect(phone.join('\n')).not.toMatch(/slow link/);
  });

  const sync = (over: Partial<NonNullable<InstallSummary['sync']>> = {}): NonNullable<InstallSummary['sync']> => ({
    count: 3, okCount: 3, p50Ms: 20_000, p95Ms: 40_000, pushNetMs: 0, pullNetMs: 5_000, applyMs: 50_000, pages: 20, pulled: 10_000,
    maxPending: 0, maxOfflineMs: null, outcomes: { ok: 3 }, phoneBound: 0, linkBound: 0, ...over
  });

  it('calls a sync phone-bound when folding outweighs the network, sync by sync', () => {
    const t = texts({ a: install({ sync: sync({ phoneBound: 3, maxApplyMs: 30_000 }) }) });
    expect(t.join('\n')).toMatch(/^problem: 3 of 3 syncs spent over 10 s folding and writing on the phone.*up to 30\.0 s.*phone-bound/m);
    expect(texts({ a: install({ sync: sync({ phoneBound: 1, maxApplyMs: 12_000 }) }) }).join('\n')).toMatch(/^watch: 1 of 3 syncs/m);
  });

  it('does not read offline syncs or a long window as a slow phone: the sums alone say nothing', () => {
    // Fourteen days of hourly offline records once summed to minutes of "phone work"; only syncs that met the rule count now.
    const t = texts({ a: install({ sync: sync({ count: 300, okCount: 20, p95Ms: 3_000, applyMs: 600_000, pullNetMs: 90_000, outcomes: { ok: 20, offline: 280 } }) }) });
    expect(t.join('\n')).not.toMatch(/phone-bound|link-bound/);
    expect(texts({ a: install({ sync: sync({ linkBound: 2, maxNetMs: 95_000 }) }) }).join('\n')).toMatch(/2 of 3 syncs waited over a minute on the network \(up to 95\.0 s\): link-bound/);
  });

  it('reads no snapshot on the organization stream as nothing, and on a small language as information', () => {
    const org = texts({ a: install({ snapshots: [{ at: 't', outcome: 'none', streamId: '_org' }] }) });
    expect(org.join('\n')).not.toMatch(/no snapshot/);
    const small = texts({ a: install({ snapshots: [{ at: 't', outcome: 'none', streamId: 'L1' }] }) });
    expect(small).toContain('info: At t this phone found no snapshot for L1 and folded the log from the start (500 events).');
    const big = texts({ a: install({ snapshots: [{ at: 't', outcome: 'none', streamId: 'L1' }] }) }, health({ events: { events: 9000, maxSeq: 9000, events7d: 0, lastEventAt: null } }));
    expect(big.join('\n')).toMatch(/^problem: At t this phone found no snapshot for L1/m);
  });

  it('takes the time with no connection off a first download, and leaves the organization stream out', () => {
    const t = texts({ a: install({ opens: [
      { at: 't2', streamId: '_org', cold: 'yes', first: false, ms: 3_600_000 },
      { at: 't1', streamId: 'L1', cold: 'yes', first: true, ms: 1_500_000, waitMs: 1_200_000, syncs: 4 }
    ] }) });
    expect(t).toEqual([]);
    const slow = texts({ a: install({ opens: [{ at: 't1', streamId: 'L1', cold: 'yes', first: true, ms: 1_500_000, waitMs: 600_000, syncs: 4 }] }) });
    expect(slow.join('\n')).toMatch(/A first download of L1 took 15 min to pull everything, beside 10 min with no connection/);
  });

  it('says how long plays waited for sound and what the longest wait was made of', () => {
    const t = texts({ a: install({ audio: { plays: 10, waits: 10, waitMs: 25_000, maxWaitMs: 6_000, streamWaits: 4, streamWaitMs: 16_000,
      longestWait: { ms: 6_000, linkMs: 4_500, loadMs: 1_000, streamed: 1 } } }) });
    expect(t.join('\n')).toMatch(/Plays waited 2\.5 s on average for their first sound over 10 plays, 4\.0 s on average for the 4 streamed; the longest, 6\.0 s, streamed, was mostly getting the server's link \(4\.5 s\)/);
    expect(texts({ a: install({ audio: { plays: 10, waits: 10, waitMs: 5_000, maxWaitMs: 900 } }) })).toEqual([]);
  });

  it('tells a crash from a caught fault, a one-off from a repeat, and one fault on several phones from one phone', () => {
    const err = (over = {}) => ({ name: 'TypeError', where: 'open language', code: null, count: 1, lastErrorId: 'E-1', lastAt: 't3', firstAt: 't1', firstUpdate: 'abcdef123', ...over });
    const one = texts({ a: install({ errors: [err()] }) });
    expect(one).toEqual(['watch: 1× TypeError at "open language" (latest E-1, t3).']);
    const crash = texts({ a: install({ errors: [err({ count: 3, fatal: 2 })] }) });
    expect(crash[0]).toBe('problem: 2× the app crashed with TypeError at "open language" (and 1× caught) (latest E-1, t3).');
    const many = signals(health(), [], { a: install({ errors: [err()] }), b: install({ profileId: 't2', errors: [err({ firstAt: 't0', firstUpdate: '9999999aa' })] }) }, []);
    expect(many.find((s) => s.install === null)?.text).toBe('2 phones hit TypeError at "open language" 2 times; the first at t0 on OTA update 9999999. If that update is recent, it is the first suspect.');
  });

  it('marks our own accounts and developer builds, a level lower, and leaves our accounts out of the members', () => {
    const sum = { a: install({ profileId: 'review', device: { freeDiskMb: 100, at: '' } }), b: install({ context: { channel: 'development' }, device: { freeDiskMb: 100, at: '' } }) };
    const t = signals(health(), [{ profile_id: 'review2', roles: 'translator', devices: null, last_event_at: null, installs: null, last_diag_at: null }], sum, [],
      { ours: new Set(['review', 'review2']) }).map((s) => `${s.level}: ${s.text}`);
    expect(t).toEqual([
      'watch: [our own account (store review or test)] Only 100 MB free on the phone.',
      'watch: [a development build] Only 100 MB free on the phone.'
    ]);
  });

  it('leaves the members out of a report narrowed to one install', () => {
    const m = [{ profile_id: 't9', roles: 'translator', devices: null, last_event_at: null, installs: null, last_diag_at: null }];
    expect(signals(health(), m, { a: install() }, [], { install: 'a' })).toEqual([]);
  });

  it('reads snapshot downloads cut short, begun again because the server moved on, behind the log, and slow to save', () => {
    const t = texts({ a: install({ snapshots: [
      { at: 'T1', outcome: 'cut_short', streamId: 'p1', savedChunks: 3, repeats: 2 },
      { at: 'T2', outcome: 'moved', streamId: 'p1', savedChunks: 5 },
      { at: 'T3', outcome: 'moved', streamId: 'p1', savedChunks: 2 },
      { at: 'T4', outcome: 'stale', streamId: 'p1', why: 'reducer' },
      { at: 'T5', outcome: 'ok', streamId: 'p1', writeMs: 45_000 },
      { at: 'T6', outcome: 'moved', streamId: '_org', savedChunks: 9 }
    ] }) }).join('\n');
    expect(t).toMatch(/info: A snapshot download stopped part-way 3 times: what was saved goes on/);
    expect(t).toMatch(/watch: 2 snapshot downloads were begun again because the server made a newer snapshot part-way \(7 saved pieces thrown away\)/);
    expect(t).toMatch(/info: At T4 the server's newest snapshot of p1 was older than this phone needed \(reducer\)/);
    expect(t).toMatch(/watch: Saving a downloaded snapshot took up to 45\.0 s/);
  });

  it('times a first download over several app sessions by their own time, and says so', () => {
    const t = texts({ a: install({ opens: [{ at: 'T', streamId: 'p1', cold: 'yes', first: true, ms: 400_000, sessions: 3, syncs: 2 }] }) }).join('\n');
    expect(t).toMatch(/A first download of p1 took 7 min to pull everything over 3 app sessions/);
  });

  it('tells a transfer whose sign-in could not be renewed from a dropped link', () => {
    const t = texts({ a: install({ transfer: { up: { count: 10, failUnrenewed: 4, failOffline: 1 } } }) }).join('\n');
    expect(t).toMatch(/problem: 5 of 10 uploads failed: 1 link dropped, 4 sign-in could not be renewed/);
  });

  it('reads a study file host refusing a superseded version as the host, not a sign-in', () => {
    const t = texts({ a: install({ otherTransfer: { 'study:down': { count: 4, failAuth: 4 } } }) });
    expect(t).toEqual(['watch: 4 of 4 study file downloads failed: 4 refused by the file host (401/403: a stale link or a superseded version).']);
  });

  it('says when the snapshot has no cut or no lines for this build, and when the projection pass is behind the log', () => {
    const t = texts({}, health({
      snapshots: [{ reducerVersion: 6, seq: 450, createdAt: '', tail: 50, bytes: 1000, units: 0 }],
      lines: { 0: { seq: 400, passages: 10 } }, linesVersion: 1,
      projectedAt: '2026-12-01T00:00:00Z', projectedSeq: 400,
      events: { events: 500, maxSeq: 500, events7d: 10, lastEventAt: '2026-12-01T05:00:00Z' }
    }));
    expect(t.join('\n')).toMatch(/has no cut: a first download takes the whole snapshot/);
    expect(t.join('\n')).toMatch(/No passage lines for this build's LINES_VERSION 1/);
    expect(t.join('\n')).toMatch(/last projected at 2026-12-01T00:00:00Z \(seq 400\), over an hour before its newest event/);
  });

  it('reads unknown refusals as a problem and a language not listed as a watch', () => {
    const t = texts({ a: install({ sync: sync({ rejectedBy: { other: 2, notListed: 5 } }) }) });
    expect(t.join('\n')).toMatch(/^problem: 2 events were refused for a reason the app does not know/m);
    expect(t.join('\n')).toMatch(/^watch: 5 events were refused because the organization does not list the language/m);
  });

  it('reports failures by cause, and low disk and a fast clock', () => {
    const t = texts({ a: install({
      transfer: { down: { count: 10, bytes: 1e6, ms: 1000, fetchMs: 900, failOffline: 4, failHash: 1 } },
      device: { freeDiskMb: 120, at: '' },
      clockAheadS: 3600
    }) });
    expect(t).toContain('problem: 5 of 10 downloads failed: 4 link dropped, 1 hash mismatch.');
    expect(t).toContain('problem: Only 120 MB free on the phone.');
    expect(t.join('\n')).toMatch(/60 min ahead/);
  });

  it('names members whose phones have never reported', () => {
    const s = signals(health(), [{ profile_id: 't9', roles: 'translator', devices: null, last_event_at: null, installs: null, last_diag_at: null }], {}, []);
    expect(s[0]?.text).toMatch(/Member t9 \(translator\) has never delivered diagnostics/);
  });

  it('tells a sign-in that cannot renew from a phone with no signal, and names an error by its code', () => {
    // Why: a captive portal or a rate limit once read as days offline, and every error read "Error".
    const t = texts({ a: install({ sync: {
      count: 5, p50Ms: 1000, p95Ms: 2000, pushNetMs: 0, pullNetMs: 0, applyMs: 0, pages: 1, pulled: 0, maxPending: 0, maxOfflineMs: null,
      outcomes: { unrenewed: 3, error: 2 }, errorCodes: { 'pull:57014': 2 }
    } }) });
    expect(t.join('\n')).toMatch(/3 syncs ended unable to renew the sign-in/);
    expect(t).toContain('problem: 2 syncs ended with an unexpected error (pull:57014 ×2).');
  });

  it("gives the Worker's refusals their meaning", () => {
    // Why: a file too large to upload is retried forever; "4xx" hid it.
    const t = texts({ a: install({ transfer: { up: { count: 4, bytes: 0, ms: 100, failTooLarge: 3, failGone: 1 } } }) });
    expect(t).toContain('problem: 4 of 4 uploads failed: 3 too large to upload (413), 1 gone from the device.');
    expect(t.join('\n')).toMatch(/too large for the server to take/);
    expect(t.join('\n')).toMatch(/1 upload found the recording gone from the device/);
  });

  it("reports transfers beside the language's own lists by source", () => {
    const t = texts({ a: install({ otherTransfer: { 'source:down': { count: 10, bytes: 1, failNotFound: 6 } } }) });
    expect(t).toContain('problem: 6 of 10 source audio downloads failed: 6 not on the server (404).');
  });

  it('flags lost files, stuck recordings and a full diagnostics queue', () => {
    const t = texts({ a: install({
      device: { at: '', lostFiles: 3, lostRecordings: 1, oldestUnsentMin: 3 * 24 * 60, uploadsWaiting: 7 },
      diagDropped: 250
    }) });
    expect(t.join('\n')).toMatch(/lost 3 files behind the app's back, 1 of them recordings never sent/);
    expect(t.join('\n')).toMatch(/A recording has waited 3 days to upload \(7 waiting\)/);
    expect(t.join('\n')).toMatch(/250 diagnostics records were dropped/);
  });

  it('reads recording trouble off the audio tally', () => {
    const t = texts({ a: install({ audio: { takes: 10, tooShort: 8, micRefused: 2, saveFail: 1, encodeFail: 1, wavKept: 1 } }) });
    expect(t).toContain('problem: The microphone was refused 2 times: permission is off for the app.');
    expect(t.join('\n')).toMatch(/Recording failed 1 time \(0 start, 0 stop, 1 save\) against 10 takes/);
    expect(t.join('\n')).toMatch(/8 takes were too short to keep/);
  });

  it('reads sign-in, invites and hand-over off the auth records', () => {
    const t = texts({ a: install({ auth: [
      { op: 'ended', outcome: 'refused', code: 'refresh_token_already_used', action: null, count: 1, lastAt: 'T', maxMs: null, last: { pending: 12 } },
      { op: 'redeem', outcome: 'refused', code: '42501', action: null, count: 40, lastAt: 'T', maxMs: null, last: { attempt: 40 } },
      { op: 'courier', outcome: 'gone', code: null, action: null, count: 1, lastAt: 'T', maxMs: null, last: { eventsLeft: 5, uploadsLeft: 2 } },
      { op: 'org_list', outcome: 'server', code: 'http503', action: null, count: 2, lastAt: 'T', maxMs: null, last: null }
    ] }) });
    expect(t).toContain('problem: Signed out by the server (refresh_token_already_used) once, last T, with 12 events not yet sent.');
    expect(t).toContain('problem: Joining by invite ended "refused" (42501) 40 times (attempt 40).');
    expect(t.join('\n')).toMatch(/could not be handed over \("gone"\) once: 5 events and 2 uploads waiting/);
    expect(t.join('\n')).toMatch(/organizations could not be fetched \(http503\) 2 times/);
  });

  // docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md: how often the limit while open left files for later.
  it('says how often sessions while LangQuest was open stopped at their file limit, and nothing when none did', () => {
    const t = texts({ a: install({ nearby: { openTotals: { count: 3, openMin: 20, filesCapped: 2 } } }) }).join('\n');
    expect(t).toMatch(/info: While LangQuest was open 2 sessions stopped at their limit of about 100 MB of files, leaving the rest for the next meeting\./);
    expect(texts({ a: install({ nearby: { openTotals: { count: 3, openMin: 20 } } }) }).join('\n')).not.toMatch(/limit of about 100 MB/);
  });

  // docs/decisions/2026-11-30-share-nearby-records-the-battery.md: what sharing cost the battery, on runs that stayed on it.
  it('says what sharing used of the battery while open and on Share nearby, an hour once long enough, and nothing with no time on battery', () => {
    const t = texts({ a: install({ nearby: { openTotals: { count: 3, openMin: 90, batteryUsed: 6, batterySec: 5400 }, roomTotals: { batteryUsed: 1, batterySec: 300 } } }) }).join('\n');
    expect(t).toMatch(/info: While LangQuest was open, sharing used 6% of the battery over 90 min on battery, about 4\.0% an hour\./);
    expect(t).toMatch(/info: On Share nearby, sharing used 1% of the battery over 5 min on battery\./);
    expect(texts({ a: install({ nearby: { openTotals: { count: 3, openMin: 20 } } }) }).join('\n')).not.toMatch(/battery/);
  });

  it('says the battery an hour only past ten minutes on battery, to one place', () => {
    expect(batteryWords({ batteryUsed: 0, batterySec: 0 })).toBeNull();
    expect(batteryWords(null)).toBeNull();
    expect(batteryWords({ batteryUsed: 1, batterySec: BATTERY_RATE_MIN_SEC - 1 })).toBe('1% of the battery over 10 min on battery');
    expect(batteryWords({ batteryUsed: 7, batterySec: 3 * 3600 })).toBe('7% of the battery over 180 min on battery, about 2.3% an hour');
  });

  // 2026-12-23: a session of 178 seconds for 26 files could not say what took the time.
  it('says where nearby sessions\' time went and how much moved, and nothing for an app that did not say', () => {
    expect(spentWords({ ms: 178_000 })).toBeNull();
    expect(spentWords(null)).toBeNull();
    expect(spentWords({ ms: 178_000, linkUpMs: 9_400, docsMs: 20_000, filesMs: 140_000, ownMs: 31_000, filesInKb: 5_120, filesOutKb: 0, textInKb: 300, textOutKb: 12 }))
      .toBe('time bringing links up 9 s, on documents 20 s, on files 140 s, the phone\'s own work 31 s; files 5.0 MB in, 0 KB out, the rest 300 KB in, 12 KB out');
  });

  // 2026-11-25: a newcomer's phone came online, and nothing said when first contact went through.
  it('says when a person let in offline got their sign-in and certificate, and when first contact was refused', () => {
    const t = texts({ a: install({ auth: [
      { op: 'first_contact', outcome: 'ok', code: null, action: 'session', count: 1, lastAt: 'T1', maxMs: 400, last: { ms: 400, attempt: 3 } },
      { op: 'first_contact', outcome: 'ok', code: null, action: 'certificate', count: 1, lastAt: 'T2', maxMs: 300, last: { ms: 300, attempt: 4 } }
    ] }) });
    expect(t).toContain('info: First contact (session) went through at T1, on turn 3.');
    expect(t).toContain('info: First contact (certificate) went through at T2, on turn 4.');
    const refused = texts({ a: install({ auth: [
      { op: 'first_contact', outcome: 'expired', code: 'expired', action: null, count: 2, lastAt: 'T', maxMs: 200, last: { ms: 200, attempt: 1 } }
    ] }) });
    expect(refused).toContain('problem: First contact for a person let in offline was refused ("expired") 2 times: their work stays on the phone, and an ordinary invite lets the same id in.');
    const needsCode = texts({ a: install({ auth: [
      { op: 'first_contact', outcome: 'refused', code: 'needs_code', action: null, count: 1, lastAt: 'T', maxMs: 200, last: { ms: 200, attempt: 1 } }
    ] }) });
    expect(needsCode).toContain('watch: First contact found this account\'s key sign-in over once: a helper\'s code signs the person in, and their work stays on the phone meanwhile.');
  });

  it("notices a member's phone that syncs the organization but never opened the language", () => {
    const t = texts({ a: install({ orgSync: { count: 4, p95Ms: 1000, applyMs: 10, pulled: 3, outcomes: { ok: 4 }, lastAt: 'T' } }) });
    expect(t.join('\n')).toMatch(/synced the organization \(4 times, last T\) but recorded nothing about this language/);
  });

  it('says when an update made the phone drop its checkpoint', () => {
    const t = texts({ a: install({ load: { count: 1, p50Ms: 10, p95Ms: 10, maxEvents: 5, staleCheckpoints: 1 } }) });
    expect(t.join('\n')).toMatch(/dropped its checkpoint 1 time and fetched the stream again/);
  });

  it('reads a big language first download by fill: a fallback, a restart, and a fill still running a day on (decisions.md 147)', () => {
    const releases = [{ updateId: null, from: '2026-10-20T00:00:00Z', to: '2026-10-22T00:00:00Z', records: 9 }];
    const t = texts({
      a: install({ releases, fills: [{ at: '2026-10-20T00:00:00Z', event: 'fallback', reason: 'no_cut', why: 'cold' }] }),
      b: install({ releases, fills: [{ at: '2026-10-20T00:00:00Z', event: 'start', passages: 652, rows: 90_000 }, { at: '2026-10-19T00:00:00Z', event: 'restart', reason: 'cut_gone' }] }),
      c: install({ releases, fills: [{ at: '2026-10-21T00:00:00Z', event: 'done', ms: 30 * 3600_000, passages: 652 }, { at: '2026-10-20T00:00:00Z', event: 'start' }] })
    });
    expect(t).toContain('problem: At 2026-10-20T00:00:00Z a first download took the whole snapshot: the server had no cut or lines for this language (no_cut). Check the projection pass on the job host.');
    expect(t).toContain('watch: A fill started over 1 time: the cut it filled from went away (a server rolled back, or a snapshot dropped).');
    expect(t).toContain('watch: A fill began 2026-10-20T00:00:00Z and had not finished 2 days later (652 passages, 90000 rows): the phone is rarely online long enough. Its lists are exact; passages not reached open as their line offline.');
    expect(t).toContain('info: A fill took 30 h to finish (652 passages).');
    // A fill that finished within the day says nothing.
    expect(texts({ d: install({ releases, fills: [{ at: '2026-10-21T00:00:00Z', event: 'done', ms: 3600_000 }, { at: '2026-10-21T00:00:00Z', event: 'start' }] }) })).toEqual([]);
  });

  it('reads Share nearby: never finding anyone, a phone that cannot advertise, refusals, and sessions that stop', () => {
    // Why: "Share nearby never finds anyone" and "it stops" must be answerable from counts and codes alone.
    const t = texts({ a: install({ nearby: {
      rooms: [
        { at: 'T2', stop: 'idle', adv: 'no', heard: 0, echoed: 0, strangers: 2 },
        { at: 'T1', stop: 'asked', heard: 2, echoed: 0, maybe: 2, taps: 0, pipeFails: 1 }
      ],
      roomTotals: { heard: 2, pipeFails: 1, strangers: 2 },
      sessionTotals: { count: 4, fallbacks: 6, noRoom: 1, newerApp: 1 },
      ends: { done: 1, dropped: 2, 'heard:busy': 1 },
      links: { bluetooth: 2 },
      codes: { 'room:PIPE_TIMEOUT': 1, 'session:LINK_DROPPED': 2, 'find:ADVERTISE_FAILED': 3 },
      blocked: { 'permission-blocked': 1 }
    } }) });
    const all = t.join('\n');
    expect(t).toContain('problem: Share nearby could not run once: its permissions were refused for good: they are turned on in the phone\'s settings.');
    expect(all).toMatch(/problem: Share nearby ran 1 time and heard no teammate's phone \(stopped idle\)/);
    expect(all).toMatch(/problem: This phone cannot advertise/);
    expect(all).toMatch(/watch: Teammates were heard but never echoed this phone in 1 room \(2 taps offered, 0 taken\)/);
    expect(t).toContain('watch: 1 Bluetooth connection to a teammate would not open (PIPE_TIMEOUT ×1).');
    expect(t).toContain('problem: Find failed on the phone: ADVERTISE_FAILED ×3.');
    expect(t).toContain('problem: 3 of 4 nearby sessions did not finish: 2 dropped, 1 heard:busy (LINK_DROPPED ×2).');
    expect(all).toMatch(/Every nearby session that moved work went over Bluetooth \(6 fallbacks\)/);
    expect(all).toMatch(/found no room for teammates' recordings/);
    expect(all).toMatch(/one of them needs a newer app/);
    expect(all).toMatch(/2 connections never passed the opening/);
    // A healthy exchange over Wi-Fi Direct says nothing.
    expect(texts({ b: install({ nearby: { rooms: [{ at: 'T', stop: 'asked', heard: 1, echoed: 1, sessions: 1, done: 1 }], ends: { done: 1 }, links: { 'wifi-direct': 1 } } }) })).toEqual([]);
  });

  it('counts an iPhone that heard another by its bare advert as hearing someone, and says when it left before Connect was offered', () => {
    // Why: two iPhones hear only each other's bare adverts, which `heard` leaves out, so a room that
    // heard another iPhone read as "heard no teammate" (first real-phone test, 2026-11-19).
    const left = texts({ a: install({ nearby: { rooms: [{ at: 'T', stop: 'asked', heard: 0, echoed: 0, alone: 2, maybe: 0, taps: 0 }] } }) }).join('\n');
    expect(left).not.toMatch(/heard no teammate's phone/);
    expect(left).toMatch(/watch: Share nearby heard another iPhone by its advert alone in 1 room but closed before Connect was offered/);
    // Offered and tapped: a session followed, and nothing needs saying.
    expect(texts({ b: install({ nearby: { rooms: [{ at: 'T', stop: 'asked', heard: 0, echoed: 0, alone: 1, maybe: 1, taps: 1, sessions: 1, done: 1 }], ends: { done: 1 }, links: { awdl: 1 } } }) })).toEqual([]);
  });

  // 2026-11-25: a phone let in offline shared nothing for about 21 minutes after its join, and nothing said why.
  it('says what held sharing while LangQuest is open over a minute with the app in front, the longest first, and why rests began', () => {
    const t = texts({ a: install({ nearby: { openWaits: {
      count: 2, waitMs: 1_350_000, maxWaitMs: 1_260_000, heldAudioMs: 1_200_000, heldAllowMs: 90_000, startingMs: 60_000, restPieces: 1,
      why: { 'no-certificate': 1 }
    } } }) }).join('\n');
    expect(t).toMatch(/watch: Sharing while LangQuest was open waited over a minute 2 times with the app in front \(longest 21 min\): held by audio playing or recording 20 min, permission not allowed 90\.0 s, starting 60\.0 s; rests began for: the room's certificate or key missing once \(no-certificate\)\./);
    expect(texts({ a: install({ nearby: { openWaits: null } }) }).join('\n')).not.toMatch(/waited over a minute/);
  });

  // 2026-11-24 (docs/nearby-sync-plan.md 15.8): enough to see how sharing while LangQuest is open works for a team.
  it('reads sharing while LangQuest is open apart: hearing nobody is no fault, its finished sessions count, and a refusal says why', () => {
    const quiet = { at: 'T', stop: 'asked', mode: 'open', heard: 0, echoed: 0, sessions: 0, done: 0, openMin: 30 };
    expect(texts({ a: install({ nearby: { rooms: [quiet] } }) }).join('\n')).not.toMatch(/heard no teammate's phone/);
    const t = texts({ a: install({ nearby: {
      rooms: [quiet],
      openTotals: { count: 4, met: 2, openMin: 90, pauseMin: 20, scanMin: 8, syncMin: 3, done: 9, events: 30, files: 2 },
      // One dropped of ten: the nine finished while open have no record of their own.
      ends: { dropped: 1 },
      refusals: { 'open:window': 2, 'screen:revoked': 1 },
      deliver: { count: 2, sent: 40, events: 35, refused: 3, farAhead: 3, keyRefused: 0 }
    } }) });
    const all = t.join('\n');
    expect(all).toMatch(/info: Shared while LangQuest was open 4 times for 90 min \(radios off 20, scanning 8, syncing 3\); met a teammate in 2, 9 sessions finished/);
    expect(all).toMatch(/watch: 1 of 10 nearby sessions did not finish: 1 dropped/);
    expect(all).toMatch(/watch: While LangQuest was open this phone turned a teammate away 2 times because their certificate and the day they last met here were over two weeks old/);
    expect(all).toMatch(/problem: This phone turned away a phone on Share nearby once: its key was revoked/);
    expect(all).toMatch(/watch: Delivering teammates' work to the server, 3 events were refused here \(3 stamped too far ahead/);
  });

  // 2026-12-04: a start that threw, why the faster links would not come up, the joins stopped before the grant, and the quiet rooms' own sums.
  it('reads a Share nearby that could not start, the faster links that would not come up, and joins stopped before the grant', () => {
    const t = texts({ a: install({ nearby: {
      rooms: [{ at: 'T', stop: 'failed', code: 'ADVERTISE_FAILED', heard: 0, echoed: 0 }, { at: 'T', stop: 'failed', heard: 0, echoed: 0 }],
      links: { bluetooth: 3 }, sessionTotals: { count: 3, fallbacks: 3, noRoom: 1 }, upCodes: { GROUP_BUSY: 2, HOTSPOT_FAILED: 1 },
      openTotals: { count: 2, noRoom: 2, clockOff: 1 },
      refusals: { 'join:said-no': 1, 'join:no-tap': 2, 'join:used-up': 1 }
    } }) }).join('\n');
    expect(t).toMatch(/problem: Share nearby could not start 2 times: ADVERTISE_FAILED, no code\./);
    expect(t).not.toMatch(/heard no teammate's phone/);
    expect(t).toMatch(/Wi-Fi Direct and the hotspot did not come up \(GROUP_BUSY ×2, HOTSPOT_FAILED ×1\), so recordings wait/);
    expect(t).toMatch(/problem: 3 nearby sessions found no room for teammates' recordings/);
    expect(t).toMatch(/watch: A teammate's clock differed from this phone's by over five minutes in 1 session\./);
    expect(t).toMatch(/info: A join on Let someone in stopped before the newcomer was let in once: the inviter tapped No\./);
    expect(t).toMatch(/info: A join on Let someone in stopped before the newcomer was let in 2 times: no tap came in time\./);
    expect(t).toMatch(/info: A join on Let someone in stopped before the newcomer was let in once: the inviter's pass had let in all it may\./);
    // A session that went on over Wi-Fi Direct after a refused hotspot: the code alone, as information.
    expect(texts({ b: install({ nearby: { links: { 'wifi-direct': 1 }, upCodes: { HOTSPOT_FAILED: 1 } } }) }))
      .toEqual(['info: Wi-Fi Direct or the hotspot would not come up before a session went on another link: HOTSPOT_FAILED ×1.']);
  });

  it('says a phone with no certificate yet was held by a rate limit', () => {
    expect(texts({ a: install({ nearby: { blocked: { limited: 1 } } }) }).join('\n')).toMatch(/the Worker refused the ask as too many \(429\)/);
  });

  // 2026-11-24: library documents from a teammate that do not check are a fault on one side; documents a teammate lacked are not.
  it('reads library documents from a teammate that did not check, on Share nearby and while open together, and nothing for ones it lacked', () => {
    const t = texts({ a: install({ nearby: { sessionTotals: { count: 2, docsKept: 4, docsRefused: 1, docsMissing: 3 }, openTotals: { count: 1, docsRefused: 2, libGot: 5 } } }) });
    expect(t.join('\n')).toMatch(/watch: 3 library documents from a teammate's phone did not check/);
    expect(texts({ b: install({ nearby: { sessionTotals: { count: 1, docsKept: 2, docsMissing: 5, docsCapped: 1, libGot: 3 } } }) })).toEqual([]);
  });

  // The review of the fixes, 2026-11-24 (items 3 and 28): documents in a format a newer build added are skipped, not refused,
  // so no fault; a copy whole before its documents, whose link went then, left the person set. Both are info, never a watch.
  it('reads documents this app cannot read, and a copy whole before its documents were cut, as information, not faults', () => {
    const t = texts({ a: install({ nearby: { sessionTotals: { count: 2, docsUnreadable: 1, copyWhole: 1, copyDocsCut: 1, copyDocsUnreadable: 2 }, openTotals: { count: 1, docsUnreadable: 1 } } }) }).join('\n');
    expect(t).toMatch(/info: 4 library documents from a teammate's phone came whole in a format this app cannot read, and were skipped: this phone needs a newer app/);
    expect(t).toMatch(/info: 1 starting copy was whole, but the link went during the names or documents after/);
    expect(t).not.toMatch(/watch|problem/);
  });

  // The review of 2026-11-24, item 14: a join on Let someone in, and what came of a starting copy, are readable in the field.
  it('reads a starting copy this phone took that never came whole, its documents that did not check, and a join turned away by name', () => {
    const t = texts({ a: install({ nearby: { sessionTotals: { count: 2, granted: 1, copyWhole: 0, copyFilled: 12, copyDocsMissing: 4, copyDocsRefused: 1 }, refusals: { 'join:pass-expired': 1 } } }) }).join('\n');
    expect(t).toMatch(/watch: This phone took part of a starting copy but never a whole one \(12 passages filled, 4 documents not given\)/);
    expect(t).toMatch(/watch: 1 document of a starting copy from a teammate's phone did not check/);
    expect(t).toMatch(/This phone turned away a phone on Let someone in once: they were let in offline, and their 90 days/);
    // Whole, and the newest work followed on the link: nothing to say. Whole without it, and no cause recorded: nothing blamed.
    expect(texts({ b: install({ nearby: { sessionTotals: { count: 1, granted: 1, exchanged: 1, copyWhole: 1, copyFilled: 3 } } }) })).toEqual([]);
    expect(texts({ c: install({ nearby: { sessionTotals: { count: 1, granted: 1, exchanged: 0, copyWhole: 1 } } }) })).toEqual([]);
    // An inviter gave parts and took none: nothing of a copy taken.
    expect(texts({ d: install({ nearby: { sessionTotals: { count: 1, granted: 1, exchanged: 1, copyParts: 40 } } }) })).toEqual([]);
  });

  // The review of 2026-11-24, item 14, again: `exchanged` 0 beside a whole copy had three causes the record could not tell apart,
  // and the signal blamed the inviter's app for all three. Pieces that would not open are this phone's, and the decision on the
  // join's link is reversed if they are common, so they are a watch, apart from an older app and a person who left.
  it('says why the newest work did not follow a join\'s copy: an older app, this phone\'s own language not opening, or the person leaving', () => {
    const totals = (x: Record<string, number>) => texts({ a: install({ nearby: { sessionTotals: { count: 1, granted: 1, exchanged: 0, copyWhole: 1, ...x } } }) });
    expect(totals({ exchangeOlder: 1 })).toEqual([expect.stringMatching(/^info: 1 join on Let someone in ended with the starting copy, without the newest work after it, because the other phone's app is older/)]);
    expect(totals({ exchangeNoPieces: 2 })).toEqual([expect.stringMatching(/^watch: 2 joins on Let someone in came away with a whole starting copy, but this phone could not open its own language/)]);
    expect(totals({ exchangeLeft: 1 })).toEqual([expect.stringMatching(/^info: 1 join on Let someone in ended after a whole starting copy, before the newest work followed, because the person left the screen/)]);
    expect(totals({ exchangeNoPieces: 1 }).join('\n')).not.toMatch(/older/);
  });

  it("names Share nearby's expected failures, and an attestation that did not match as a problem", () => {
    const t = texts({ a: install({ expected: [
      { where: 'nearby_attest', name: 'mismatch', code: null, count: 1, lastAt: 'T' },
      { where: 'nearby: ready to carry', name: 'Error', code: null, count: 2, lastAt: 'T' }
    ] }) });
    expect(t).toContain("problem: 1× the Worker's attestation did not match this phone's rows (last T).");
    expect(t).toContain('watch: 2× Ready to carry could not read what the phone holds ("nearby: ready to carry", Error), last T.');
  });

  it('runs without a language, for the organization report', () => {
    expect(signals(null, [], { a: install({ errors: [{ name: 'TypeError', where: 'x', code: null, count: 1, lastErrorId: 'E-1', lastAt: 'T' }] }) }, [])
      .map((s) => s.text)).toEqual(['1× TypeError at "x" (latest E-1, T).']);
  });

  it("reads the server's own jobs: one that stopped, one that keeps failing, pushes that do not go", () => {
    // Why: the projection pass, push delivery and the import ran where support could not see them.
    const job = (over: Partial<JobStat>): JobStat => ({
      job: 'projection', every: '00:05:00', runs: 100, failures: 0, partials: 0, streak: 0, last_at: 'T', last_outcome: 'ok',
      last_error_class: null, last_ok_at: 'T', p95_ms: 1000, totals: null, orgs: 1, stale: false, ...over
    });
    const t = jobSignals([
      job({ job: 'job_starts' }),
      job({ stale: true, last_ok_at: 'T0', last_outcome: 'error', last_error_class: '57014' }),
      job({ job: 'v2_import', streak: 4, failures: 4, last_error_class: 'TypeError' }),
      job({ job: 'push_delivery', totals: { claimed: 40, sent: 5, noToken: 30, failed: 5 } })
    ]).map((s) => `${s.level}: ${s.text}`);
    expect(t).toHaveLength(3);
    expect(t[0]).toMatch(/^problem: Server job projection has not run successfully since T0 .* \(57014\)/);
    expect(t[1]).toBe('problem: Server job v2_import failed its last 4 runs (TypeError).');
    expect(t[2]).toBe('watch: Push delivery sent 5 of 40 notifications it claimed (30 with no push token, 5 failed).');
  });
});

describe('server jobs doing part of their work', () => {
  const job = (over: Partial<JobStat>): JobStat => ({
    job: 'fold_canary', every: '1 day', runs: 10, failures: 0, partials: 2, streak: 0, last_at: 'T', last_outcome: 'partial',
    last_error_class: 'no_snapshot', last_ok_at: 'T', p95_ms: null, totals: null, orgs: null, stale: false, ...over
  });
  it('says when a job did only part of its work run after run, sooner for a daily one, and not for the request tally', () => {
    expect(jobSignals([job({ partial_streak: 2 })]).map((s) => `${s.level}: ${s.text}`))
      .toEqual(['watch: Server job fold_canary did only part of its work in its last 2 runs (no_snapshot).']);
    expect(jobSignals([job({ every: '00:05:00', runs: 100, partial_streak: 2 })])).toEqual([]);
    expect(jobSignals([job({ every: '00:05:00', runs: 100, partial_streak: 3 })])).toHaveLength(1);
    expect(jobSignals([job({ job: 'worker_requests', every: '00:05:00', runs: 100, partial_streak: 9 })])).toEqual([]);
    // An older database has no streak to read.
    expect(jobSignals([job({})])).toEqual([]);
  });
});

describe('slow RPCs', () => {
  const rpc = (name: string, calls: number, mean: number) => ({ rpc: name, calls, mean_ms: mean, max_ms: mean, total_s: 0, rows_per_call: 1 });

  it('counts only RPCs people wait on, over enough calls', () => {
    expect(slowRpcs([rpc('pull_events', 40, 812), rpc('put_snapshot', 2082, 798), rpc('v2_welcome', 3, 2371), rpc('stream_heads', 900, 5)]).map((r) => r.rpc))
      .toEqual(['pull_events']);
  });

  it('calls an RPC background only when no signed-in person can call it', () => {
    // The last grant of each in the migrations must leave it to service_role alone.
    const sql = readdirSync('supabase/migrations').sort().map((f) => readFileSync(`supabase/migrations/${f}`, 'utf8')).join('\n');
    for (const name of BACKGROUND_RPCS) {
      const grants = [...sql.matchAll(new RegExp(`(grant|revoke)[^;]*on function public\\.${name}\\b[^;]*;`, 'gi'))].map((m) => m[0]);
      expect(grants.some((g) => /^revoke/i.test(g) && /\bauthenticated\b/.test(g)), name).toBe(true);
      expect(grants.filter((g) => /^grant/i.test(g)).every((g) => !/\b(authenticated|anon|public)\b(?!\.)/i.test(g.replace(/on function public\.\w+/i, ''))), name).toBe(true);
    }
  });
});

describe('which build a phone ran', () => {
  const phone = { os: 'ios', runtimeVersion: '492c168b1f2e3d4c', updateId: '01a1827c-5d2e-4f6a-9b1c-2d3e4f5a6b7c', channel: 'production' };

  it('names the store build and the OTA update it runs, as the app shows the update', () => {
    expect(buildLabel({ ...phone, appVersion: '2026.1030.1319 (48)', embedded: 'no' })).toBe('build 48 (2026.1030.1319) · OTA update 01a1827 (production)');
  });

  it('says when a phone runs the store build\'s own code', () => {
    expect(buildLabel({ ...phone, appVersion: '2026.1026.1817 (45)', embedded: 'yes' })).toBe('build 45 (2026.1026.1817) · no OTA update (production)');
  });

  it('shows the runtime for a phone that sent no store build, and never guesses one', () => {
    expect(buildLabel({ ...phone, runtimeVersion: 'fede04f0aa', embedded: 'no' })).toBe('build ? (runtime fede04f0) · OTA update 01a1827 (production)');
    expect(buildLabel({ os: 'android', appVersion: '1.0.0' })).toBe('build ? (1.0.0) · OTA update ?');
  });

  it('names a browser by the commit it loaded', () => {
    expect(buildLabel({ os: 'web', runtimeVersion: '4df4afdeaf0f9b8c7d6e', channel: 'web' })).toBe('web build 4df4afdeaf0f');
  });
});
