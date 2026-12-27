// The scorecard of a real test of Share nearby with several phones (docs/nearby-stability-plan.md, section 3): what the
// phones' own records say of it, in the measures the room simulator gives (`npm run fleet:room`), so a test on real
// phones and a simulated one read the same way, and two real tests can be compared. Pure, so it is tested.

/** One `nearby` record of kind `session`, as `diag.timeline` gives it. */
export interface RoomRecord {
  at: string;
  n: Record<string, number> | null;
  t: Record<string, string> | null;
}

export interface RoomPhoneRecords {
  install: string;
  label: string;
  records: readonly RoomRecord[];
}

export interface RoomPhoneScore {
  install: string;
  label: string;
  /** Sessions that brought it anything, and times a teammate's phone answered that it is busy. */
  sessionsThatBrought: number;
  busyHeard: number;
  filesGot: number;
  filesGiven: number;
  mbGot: number;
  /** Seconds a file took it, over the sessions that brought it many; null where none did. */
  secondsAFile: number | null;
  /** When its first and last things came. */
  firstAt: string | null;
  lastAt: string | null;
  /**
   * The longest it went with nothing arriving, between the first and the last thing that did, in ms: until the last came
   * there was something here for it, or a teammate made it meanwhile. `givingMs`: how much of that it spent giving files.
   */
  longestWaitMs: number;
  waitFrom: string | null;
  givingMs: number;
}

export interface RoomScore {
  phones: RoomPhoneScore[];
  /** From the first session's start to the last thing any phone got. */
  wholeMs: number;
  busyAnswers: number;
}

/** A session that brings this many files says what one costs; a few say only what the session costs. */
const MANY_FILES = 50;

interface Span { from: number; to: number }

const count = (r: RoomRecord, ...keys: string[]) => keys.reduce((n, k) => n + (r.n?.[k] ?? 0), 0);
const spanOf = (r: RoomRecord): Span => ({ from: Date.parse(r.at) - count(r, 'ms'), to: Date.parse(r.at) });

function scoreOf(p: RoomPhoneRecords, from: number, to: number): RoomPhoneScore & { began: number | null } {
  const sessions = p.records
    .filter((r) => r.t?.['event'] === 'session' && Date.parse(r.at) >= from && Date.parse(r.at) <= to)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const brought = sessions.filter((r) => count(r, 'files', 'libGot', 'events', 'docsKept') > 0);
  const gave = sessions.filter((r) => count(r, 'served', 'libServed') > 0).map(spanOf);
  let longest: Span = { from: 0, to: 0 };
  for (const [i, r] of brought.entries()) {
    const before = brought[i - 1];
    if (!before) continue;
    const gap = { from: spanOf(before).to, to: spanOf(r).from };
    if (gap.to - gap.from > longest.to - longest.from) longest = gap;
  }
  const many = brought.filter((r) => count(r, 'files', 'libGot') >= MANY_FILES);
  const manyFiles = many.reduce((n, r) => n + count(r, 'files', 'libGot'), 0);
  const last = brought.at(-1);
  return {
    install: p.install, label: p.label, sessionsThatBrought: brought.length,
    busyHeard: sessions.filter((r) => r.t?.['end'] === 'heard' && r.t['bye'] === 'busy').length,
    filesGot: sessions.reduce((n, r) => n + count(r, 'files', 'libGot'), 0),
    filesGiven: sessions.reduce((n, r) => n + count(r, 'served', 'libServed'), 0),
    mbGot: Math.round(sessions.reduce((n, r) => n + count(r, 'filesInKb'), 0) / 1000),
    secondsAFile: manyFiles > 0 ? many.reduce((n, r) => n + count(r, 'filesMs'), 0) / manyFiles / 1000 : null,
    firstAt: brought[0] ? new Date(spanOf(brought[0]).from).toISOString() : null, lastAt: last?.at ?? null,
    longestWaitMs: longest.to - longest.from, waitFrom: longest.to > longest.from ? new Date(longest.from).toISOString() : null,
    givingMs: gave.reduce((n, g) => n + Math.max(0, Math.min(g.to, longest.to) - Math.max(g.from, longest.from)), 0),
    began: sessions[0] ? spanOf(sessions[0]).from : null
  };
}

/** The test between two moments. A phone with no session then is left out. */
export function roomScore(phones: readonly RoomPhoneRecords[], from: number, to: number): RoomScore {
  const scored = phones.map((p) => scoreOf(p, from, to)).filter((p) => p.began !== null);
  const began = Math.min(...scored.map((p) => p.began!));
  const ended = Math.max(...scored.flatMap((p) => (p.lastAt ? [Date.parse(p.lastAt)] : [])));
  return {
    phones: scored.map(({ began: _began, ...p }) => p),
    wholeMs: Number.isFinite(began) && Number.isFinite(ended) ? Math.max(0, ended - began) : 0,
    busyAnswers: scored.reduce((n, p) => n + p.busyHeard, 0)
  };
}

/** Nobody waits longer than this with nothing arriving (docs/nearby-stability-plan.md, section 2). */
export const ROOM_WAIT_GOAL_MS = 5 * 60_000;

const min = (ms: number) => (ms / 60_000).toFixed(1);
const clock = (iso: string | null) => (iso ? iso.slice(11, 19) : 'never');

export function roomScoreLines(s: RoomScore): string[] {
  if (s.phones.length === 0) return ['No phone recorded a nearby session then. Records come once a phone is online with diagnostics on.'];
  const waited = s.phones.filter((p) => p.longestWaitMs > ROOM_WAIT_GOAL_MS).length;
  return [
    `${s.phones.length} phones; from the first session to the last thing that came: ${min(s.wholeMs)} min; told "busy" ${s.busyAnswers} times`,
    `${waited} of ${s.phones.length} went over ${ROOM_WAIT_GOAL_MS / 60_000} min with nothing arriving`,
    ...s.phones.map((p) => `- ${p.label}: got ${p.filesGot} files (${p.mbGot} MB${p.secondsAFile === null ? '' : `, ${p.secondsAFile.toFixed(2)} s a file`}) in ${p.sessionsThatBrought} sessions, `
      + `gave ${p.filesGiven}; first ${clock(p.firstAt)}, last ${clock(p.lastAt)} UTC; longest wait ${min(p.longestWaitMs)} min${p.waitFrom ? ` from ${clock(p.waitFrom)}` : ''}`
      + `${p.givingMs > 0 ? ` (${min(p.givingMs)} of it giving files)` : ''}; told "busy" ${p.busyHeard} times`)
  ];
}
