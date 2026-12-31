// What a team did, as counts (scripts/app-agents/team-followers.mjs, docs/app-agents.md). Pure: it takes the answers of
// team-followers-read.mjs, which hold ids, and gives numbers, dates, steps, app versions, platforms and codes. Nothing
// else reaches Claude: factFaults refuses a fact that could be a name, an email or a person's words, and the team it is
// about is a letter. It also chooses which teams to follow this week.
import { DID } from './team-followers-read.mjs';

const DAY = 86_400_000, WEEK = 7 * DAY;
/** The weeks Claude reads, beside the one that is not over yet. */
export const WEEKS = 8;
/** The most teams that get a session of their own in one week, and the most of them that are one person alone. */
export const MAX_TEAMS = 8, MAX_ALONE = 2;
/** An account with more phones and browsers than this belongs to no person in the field: it is a machine that tests. */
export const MOST_PHONES = 25;

const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
/** Monday 00:00 UTC of the week that holds `ms`, as the dashboard's weeks are. */
export const mondayOf = (ms) => { const d = Math.floor(ms / DAY) * DAY; return d - ((new Date(d).getUTCDay() + 6) % 7) * DAY; };
const middle = (ns) => (ns.length ? [...ns].sort((a, b) => a - b)[Math.floor((ns.length - 1) / 2)] : null);
const sum = (ns) => ns.reduce((a, b) => a + b, 0);
const known = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));

// Letters with no vowel, so that a longer one is never a word.
const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';
/** The letter of the n-th organization, the oldest first: "B", "C" ... "Z", "BB". A team keeps it from week to week. */
export function letterOf(n) {
  let out = '';
  for (let i = n + 1; i > 0; i = Math.floor((i - 1) / LETTERS.length)) out = LETTERS[(i - 1) % LETTERS.length] + out;
  return out;
}

/** The names of the roles that every organization has. One that a team made has a name of its own: it is "own role". */
const ROLES = { org_admin: 'admin', coordinator: 'coordinator', translator: 'translator', reviewer: 'reviewer', viewer: 'viewer' };
const PLATFORMS = { ios: 'iPhone', android: 'Android', web: 'browser' };
const VERSION = /^\d{1,4}(\.\d{1,5}){1,3}( \(\d{1,6}\))?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** The code of a failure: 42501, PGRST002, http504, ERR_DF1, no_answer, ServerError. A plain word is none. */
const CODE = /^(?:[0-9][0-9A-Z]{4}|[A-Z]{2,10}\d{2,6}|http\dxx|http\d{3}|[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+|[a-z][a-z0-9]*(?:_[a-z0-9]+)+|[A-Z][A-Za-z]{0,30}(?:Error|Exception))$/;
/** Words of the phones' fixed lists that look like no code (packages/sync/src/diagnostics.ts). */
const PLAIN_CODES = new Set(['offline', 'unrenewed', 'refused', 'other']);

/** The words that this file writes itself, and the letter of a team. */
const WORDS = new Set([...Object.values(ROLES), 'own role', ...Object.values(PLATFORMS), 'other platform', ...PLAIN_CODES, 'no code',
  'Christmas', 'New Year', 'stopped', 'fell', 'never started', 'going', 'no language', 'no content chosen', 'set up', 'studied', 'recorded', 'finished',
  'draft', 'check', 'after a check', 'error', 'handled', 'sync', 'audio', 'transfer', 'somewhere']);

/**
 * Pure: why these facts must not go to Claude, one line each, or []. Every text in them is a date, a version, the code of
 * a failure, or one of our own words; `places` are the names that our code gives to a place where something can fail.
 * A line says where the fault is and never what it holds: the log is public.
 */
export function factFaults(facts, places = new Set()) {
  const out = [];
  const look = (v, at) => {
    if (v === null || typeof v === 'boolean') return;
    if (typeof v === 'number') { if (!Number.isFinite(v)) out.push(`${at}: is no number`); return; }
    if (typeof v === 'string') {
      const ok = WORDS.has(v) || DATE.test(v) || VERSION.test(v) || CODE.test(v) || /^Team [BCDFGHJKLMNPQRSTVWXZ]{1,3}$/.test(v) || (at.endsWith('.place') && places.has(v));
      if (!ok) out.push(`${at}: holds a text that is no date, version, code or word of ours`);
      return;
    }
    if (Array.isArray(v)) { for (const x of v) look(x, `${at}[]`); return; }
    for (const [k, x] of Object.entries(v)) {
      // A key is a word of this file. A role, a name or an id as a key would be data.
      if (!/^[a-z][A-Za-z0-9]{1,30}$/.test(k) || !KEYS.has(k)) out.push(`${at}: has a key that is not ours`);
      else look(x, `${at}.${k}`);
    }
  };
  look(facts, 'facts');
  return [...new Set(out)];
}
const KEYS = new Set(`team today made why reason since fresh reached people withAccount ours neverSignedIn left leftOn alsoInOtherTeams byRole role lastUsed in7Days in8To28Days longerAgo never
  joined openedALanguage studied recorded finished asked checked answered noted setUp languages withoutContent withoutReviewSteps oldLangQuest recordings lastDay inTheseWeeks
  weeks week over holiday newPeople openedTheApp worked passagesDone recordedInOldLangQuest syncsOffline syncsFailed syncsRefused syncsNoSignIn days day before
  passages total notStarted draft waitForCheck waitForAnswer done deletedAgain requestsOpen missingFiles waits at newestDays middleDays longestDays
  steps language step gate waiting invites forOnePerson forGroups used neverUsed peopleJoined lastMade phones platform version newest
  failures kind place code times uploads files oldestDays lostFiles toldUs daysToFirstRecording quietDays
  all teams onePerson morePeople going gotTo madeInvites`.split(/\s+/));

const holidayOf = (monday) => {
  const days = Array.from({ length: 7 }, (_, i) => dayOf(monday + i * DAY).slice(5));
  return days.includes('12-25') ? 'Christmas' : days.includes('01-01') ? 'New Year' : null;
};

/** What a team did, one entry for each act of a person of the team: { what, by, at, stream, command }. */
export function actsOf(raw, own) {
  return raw.did.filter(([type, , by]) => DID[type] && !own.has(by))
    // An event's id is its command and its place in it ("<command>:0"); what the command made is named "take:<command>".
    .map(([type, id, by, at, stream]) => ({ what: DID[type], by, at: at * 1000, stream, command: id.replace(/:\d+$/, '') }));
}
const WORK = new Set(['studied', 'recorded', 'finished', 'asked', 'checked', 'answered', 'noted']);

/** Whether most of a team's work is our own accounts': then it is our test, and no real team. */
export function isOurTest(raw, own) {
  const ours = raw.did.filter(([, , by]) => own.has(by)).length;
  return ours > 0 && ours >= raw.did.length - ours;
}

/**
 * The people of a team who are not ours: each with an account, when they joined (`at`), and whether they left. Old
 * LangQuest's people carry the day they joined there: here they joined when the team came, or with their first phone.
 */
export function peopleOf(raw, own, made = null) {
  const phones = new Map(), first = new Map();
  for (const { p, from } of raw.phones) {
    phones.set(p, (phones.get(p) ?? 0) + 1);
    if (from) first.set(p, Math.min(first.get(p) ?? Infinity, from * 1000));
  }
  const out = new Map();
  for (const m of raw.members) {
    if (!m.account || own.has(m.p) || (phones.get(m.p) ?? 0) > MOST_PHONES) continue;
    const at = Number(m.at) || null;
    const was = out.get(m.p);
    out.set(m.p, { p: m.p, at: Math.min(at ?? Infinity, was?.at ?? Infinity), left: (was?.left ?? true) && m.removed, gone: Math.max(was?.gone ?? 0, Number(m.gone) || 0), roles: [...(was?.roles ?? []), ...(m.removed ? [] : [m.role])] });
  }
  return [...out.values()].map((p) => ({ ...p, at: Math.max(Number.isFinite(p.at) ? p.at : 0, made ? Date.parse(made) : 0, first.get(p.p) ?? 0) }));
}

/** The most work a person of the team can be said to do, for the role that counts them once. */
const ROLE_ORDER = ['org_admin', 'coordinator', 'reviewer', 'translator', 'viewer'];
const roleOf = (roles) => ROLES[ROLE_ORDER.find((r) => roles.includes(r))] ?? 'own role';

/**
 * Why a team is worth a look at `now`, by its acts alone:
 *   never started   people joined two weeks ago or more, and nobody recorded a passage;
 *   stopped         they recorded, and nobody did any work for two weeks;
 *   fell            the work of the last two weeks is less than half of the usual two weeks before;
 *   going           none of these.
 * `gotTo`: the furthest step of a team that never recorded.
 */
export function reasonOf({ acts, people, languages }, now) {
  const seen = acts.filter((a) => a.at <= now), work = seen.filter((a) => WORK.has(a.what));
  const joined = Math.min(...people.map((p) => p.at), ...seen.map((a) => a.at));
  if (!work.some((a) => a.what === 'recorded')) {
    const has = (what) => seen.some((a) => a.what === what);
    const gotTo = has('studied') ? 'studied' : !languages.length ? 'no language' : has('template') || languages.some((l) => (l.total ?? 0) > 0) ? 'set up' : 'no content chosen';
    return Number.isFinite(joined) && now - joined >= 2 * WEEK ? { reason: 'never started', gotTo, since: dayOf(joined) } : { reason: 'going', gotTo };
  }
  const last = Math.max(...work.map((a) => a.at));
  if (now - last >= 2 * WEEK) return { reason: 'stopped', since: dayOf(last), quietDays: Math.floor((now - last) / DAY) };
  const between = (from, to) => work.filter((a) => a.at > now - from && a.at <= now - to).length;
  const usual = between(6 * WEEK, 2 * WEEK) / 2;
  return usual >= 10 && between(2 * WEEK, 0) < usual / 2 ? { reason: 'fell', since: dayOf(now - 2 * WEEK) } : { reason: 'going' };
}

/**
 * Which teams to follow this week, at most `max`. First those whose reason is new since last week, the most people
 * first. Then the others in turn, each at most every fourth week, so that a quiet team is not looked at each week with
 * nothing new. People who are alone in their organization come last and few: the lead has the counts of all of them. `teams`: [{ letter, n, people, reason, was }] with `n` the team's place in the list of organizations.
 */
export function chooseTeams(teams, now, max = MAX_TEAMS) {
  const week = Math.floor(mondayOf(now) / WEEK);
  const need = teams.filter((t) => t.reason !== 'going').sort((a, b) => b.people - a.people || a.n - b.n);
  const fresh = need.filter((t) => t.reason !== t.was);
  const turn = need.filter((t) => t.reason === t.was && t.n % 4 === week % 4);
  const all = [...fresh.map((t) => ({ ...t, fresh: true })), ...turn.map((t) => ({ ...t, fresh: false }))];
  return [...all.filter((t) => t.people > 1), ...all.filter((t) => t.people <= 1).slice(0, MAX_ALONE)].slice(0, max);
}

const cleanCode = (c) => (c && (CODE.test(c) || PLAIN_CODES.has(c)) ? c : null);
const versionOf = (v) => (VERSION.test(v ?? '') ? v : null);
/** The number of a build, "(122)" in "2026.1215.37 (122)": a later build has a higher one. */
const buildOf = (v) => Number(/\((\d+)\)$/.exec(v)?.[1] ?? 0);

/** The newest app version that any phone of the teams runs, by platform. */
export function newestVersions(raws) {
  const newest = new Map();
  for (const { os, version, channel } of raws.flatMap((r) => r.phones)) {
    if (channel !== 'production' || !versionOf(version) || !PLATFORMS[os]) continue;
    if (buildOf(version) > buildOf(newest.get(os) ?? '')) newest.set(os, version);
  }
  return [...newest].map(([os, version]) => ({ platform: PLATFORMS[os], version }));
}

/** One team's facts, for Claude. */
export function factsOf({ letter, made, raw, own, newest = [], places = new Set(), elsewhere = new Set() }, now) {
  const acts = actsOf(raw, own), people = peopleOf(raw, own, made), here = people.filter((p) => !p.left);
  const mine = new Set(people.map((p) => p.p));
  // The last weeks, and none from before the team was made: what its people's phones did then is about another team.
  const thisWeek = mondayOf(now), first = Math.max(thisWeek - WEEKS * WEEK, made ? mondayOf(Date.parse(made)) : 0);
  const rows = (list) => list.filter(([p]) => mine.has(p));
  const old = raw.old ?? {};
  const count = (list, what) => list.filter((a) => a.what === what).length;
  const who = (list) => new Set(list.map((a) => a.by)).size;
  const done = new Map();
  for (const [day, , n] of raw.languages.flatMap((l) => l.days ?? [])) { const w = dayOf(mondayOf(Date.parse(day))); done.set(w, (done.get(w) ?? 0) + n); }

  const weeks = Array.from({ length: (thisWeek - first) / WEEK + 1 }, (_, i) => {
    const from = first + i * WEEK, week = dayOf(from);
    const a = acts.filter((x) => x.at >= from && x.at < from + WEEK), opened = rows(raw.opened).filter((x) => x[1] === week), syncs = rows(raw.syncs).filter((x) => x[1] === week);
    const outcome = (o) => sum(syncs.filter((x) => x[2] === o).map((x) => x[5]));
    return known({ week, over: from + WEEK <= now, holiday: holidayOf(from), newPeople: people.filter((p) => p.at >= from && p.at < from + WEEK).length,
      openedTheApp: new Set([...opened.map((x) => x[0]), ...a.map((x) => x.by)]).size, openedALanguage: opened.filter((x) => x[2] > 0).length, worked: who(a.filter((x) => WORK.has(x.what))),
      setUp: count(a, 'language') + count(a, 'template') + count(a, 'flow'),
      studied: count(a, 'studied'), recorded: count(a, 'recorded'), finished: count(a, 'finished'), asked: count(a, 'asked'), checked: count(a, 'checked'), answered: count(a, 'answered'), noted: count(a, 'noted'),
      passagesDone: done.get(week) ?? 0, recordedInOldLangQuest: sum((old.weeks ?? []).filter(([w]) => w === week).map(([, n]) => n)),
      syncsOffline: outcome('offline'), syncsRefused: outcome('refused') + outcome('too_old'), syncsFailed: outcome('error'), syncsNoSignIn: outcome('unrenewed') });
  });
  const byDay = new Map();
  for (const a of acts.filter((x) => WORK.has(x.what) || x.at >= first)) byDay.set(dayOf(a.at), [...(byDay.get(dayOf(a.at)) ?? []), a]);
  const days = [...byDay].sort(([a], [b]) => (a < b ? 1 : -1)).slice(0, 20).map(([day, a]) => ({ day, people: who(a), setUp: count(a, 'language') + count(a, 'template') + count(a, 'flow'),
    studied: count(a, 'studied'), recorded: count(a, 'recorded'), finished: count(a, 'finished'), asked: count(a, 'asked'), checked: count(a, 'checked'), answered: count(a, 'answered'), noted: count(a, 'noted') }));
  const earlier = acts.filter((a) => a.at < first);

  // Where each passage is that someone recorded in this app: what happened to it last, and when.
  const at = new Map(acts.map((a) => [a.command, a.at]));
  const passages = new Map();
  for (const [kind, id, unit] of raw.units) {
    const when = at.get(id.replace(/^[a-z]+:/, '')) ?? at.get(id);
    if (!when || !unit) continue;
    const p = passages.get(unit) ?? {};
    p[kind] = Math.max(p[kind] ?? 0, when);
    passages.set(unit, p);
  }
  const all = [...passages.values()], age = (ms) => Math.floor((now - ms) / DAY);
  const work = (k) => sum(raw.languages.map((l) => l.work?.[k] ?? 0));
  // The report says how many passages stand at a step today: what was deleted since is in the history and not there.
  const standing = work('drafting') + work('in_review') + work('feedback'), waitsHere = work('in_review') + work('feedback');
  const waits = [['draft', all.filter((p) => p.take && !p.submission).map((p) => age(p.take)), work('drafting')],
    ['check', all.filter((p) => p.submission && !(p.review > p.submission)).map((p) => age(p.submission)), waitsHere],
    ['after a check', all.filter((p) => p.submission && p.review > p.submission).map((p) => age(p.review)), waitsHere]]
    .filter(([, d, here]) => d.length && here).map(([step, d]) => ({ at: step, passages: d.length, newestDays: Math.min(...d), middleDays: middle(d), longestDays: Math.max(...d) }));

  const roles = new Map();
  for (const p of here) roles.set(roleOf(p.roles), (roles.get(roleOf(p.roles)) ?? 0) + 1);
  const lastSeen = (p) => Math.max(0, ...raw.phones.filter((x) => x.p === p.p).map((x) => x.seen * 1000), ...acts.filter((a) => a.by === p.p).map((a) => a.at));
  const ago = here.map((p) => (lastSeen(p) ? age(lastSeen(p)) : null));
  const did = (what) => new Set(acts.filter((a) => a.what === what && mine.has(a.by)).map((a) => a.by)).size;
  const firstTake = people.map((p) => [p.at, Math.min(...acts.filter((a) => a.by === p.p && a.what === 'recorded').map((a) => a.at))]).filter(([j, t]) => Number.isFinite(j) && Number.isFinite(t)).map(([j, t]) => Math.max(0, Math.floor((t - j) / DAY)));

  const phones = new Map();
  for (const x of raw.phones.filter((y) => mine.has(y.p) && y.seen * 1000 >= first)) {
    const key = `${PLATFORMS[x.os] ?? 'other platform'}|${x.os === 'web' ? '' : versionOf(x.version) ?? ''}`;
    phones.set(key, (phones.get(key) ?? new Set()).add(x.p));
  }
  const waiting = raw.phones.filter((x) => mine.has(x.p) && Number(x.waiting) > 0);

  // What failed, by week. `place` is a name from our own code, `code` the failure's code: never its message.
  const failures = new Map();
  const failed = (week, kind, place, code, p, n) => {
    if (week < dayOf(first)) return;
    const f = known({ week, kind, place: places.has(place) ? place : place ? 'somewhere' : null, code: cleanCode(code) ?? 'no code' }), key = JSON.stringify(f);
    const was = failures.get(key) ?? { ...f, times: 0, who: new Set() };
    failures.set(key, { ...was, times: was.times + Number(n), who: was.who.add(p) });
  };
  for (const [p, week, kind, place, code, name, n] of rows(raw.faults)) {
    // A small read with no connection fails all day on a phone in the field, and the person sees nothing of it.
    if (kind === 'expected' && ['offline', 'unrenewed', 'no_answer'].includes(code)) continue;
    failed(week, kind === 'error' ? 'error' : 'handled', place, cleanCode(code) ?? name, p, n);
  }
  for (const [p, week, outcome, code, name, n] of rows(raw.syncs)) if (outcome === 'error' || outcome === 'refused' || outcome === 'too_old') failed(week, 'sync', null, cleanCode(code) ?? cleanCode(name) ?? outcome, p, n);
  for (const [p, week, key, n] of rows(raw.measured)) if (/fail|refused/i.test(key) && key !== 'failOffline') failed(week, /^fail/.test(key) ? 'transfer' : 'audio', null, key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`), p, n);
  // Small reads in the background fail in every team: only the most frequent say something.
  const quiet = [...failures].filter(([, f]) => f.kind === 'handled').sort(([, a], [, b]) => b.times - a.times).slice(5);
  for (const [key] of quiet) failures.delete(key);
  const worst = { error: 0, sync: 1, audio: 2, transfer: 3, handled: 4 };

  const told = rows(raw.told).filter(([, day]) => day >= dayOf(first));
  const invites = raw.invites, gone = invites.filter((i) => i.used === 0);
  const inUse = raw.languages.filter((l) => (l.steps ?? []).some((s) => s.waiting > 0)).slice(0, 8);
  return {
    team: `Team ${letter}`, today: dayOf(now), ...(made ? { made } : {}),
    people: known({
      withAccount: here.length, left: people.length - here.length,
      leftOn: [...new Set(people.filter((p) => p.left && p.gone).map((p) => dayOf(p.gone)))].sort().reverse().slice(0, 5), ours: new Set(raw.members.filter((m) => !m.removed && own.has(m.p)).map((m) => m.p)).size,
      // Old LangQuest's people, brought here by name, who have not signed in here.
      neverSignedIn: new Set(raw.members.filter((m) => !m.removed && !m.account).map((m) => m.p)).size,
      alsoInOtherTeams: here.filter((p) => elsewhere.has(p.p)).length,
      byRole: [...roles].map(([role, n]) => ({ role, people: n })),
      lastUsed: { in7Days: ago.filter((d) => d !== null && d < 7).length, in8To28Days: ago.filter((d) => d !== null && d >= 7 && d <= 28).length, longerAgo: ago.filter((d) => d > 28).length, never: ago.filter((d) => d === null).length },
      reached: { joined: people.length, openedALanguage: new Set([...rows(raw.opened).filter((x) => x[2] > 0).map((x) => x[0]), ...acts.filter((a) => WORK.has(a.what)).map((a) => a.by)]).size, studied: did('studied'), recorded: did('recorded'), finished: did('finished'), asked: did('asked'), checked: did('checked'), answered: did('answered') },
      daysToFirstRecording: middle(firstTake)
    }),
    setUp: { languages: raw.languages.length, withoutContent: raw.languages.filter((l) => !(l.total > 0)).length, withoutReviewSteps: raw.languages.filter((l) => l.total > 0 && !(l.steps ?? []).length).length },
    ...(old.recordings ? { oldLangQuest: known({ recordings: old.recordings, lastDay: old.lastDay, inTheseWeeks: sum((old.weeks ?? []).filter(([w]) => w >= dayOf(first)).map(([, n]) => n)) }) } : {}),
    weeks, days,
    before: { people: who(earlier.filter((a) => WORK.has(a.what))), studied: count(earlier, 'studied'), recorded: count(earlier, 'recorded'), finished: count(earlier, 'finished'), checked: count(earlier, 'checked') },
    passages: { total: sum(raw.languages.map((l) => l.total ?? 0)), notStarted: work('not_started'), draft: work('drafting'), waitForCheck: work('in_review'), waitForAnswer: work('feedback'), done: work('done'),
      deletedAgain: Math.max(0, all.length - standing - work('done')), requestsOpen: sum(raw.languages.map((l) => l.requests ?? 0)), missingFiles: sum(raw.languages.map((l) => l.missing ?? 0)) },
    waits,
    steps: inUse.flatMap((l, i) => l.steps.map((s, n) => ({ language: i + 1, step: n + 1, gate: s.gate === true, waiting: s.waiting }))),
    invites: known({ total: invites.length, forOnePerson: invites.filter((i) => !i.group).length, forGroups: invites.filter((i) => i.group).length, used: invites.length - gone.length, neverUsed: gone.length,
      over: gone.filter((i) => i.over).length, peopleJoined: sum(invites.map((i) => i.used)), lastMade: invites.length ? dayOf(Math.max(...invites.map((i) => i.at)) * 1000) : null }),
    phones: [...phones].map(([key, p]) => { const [platform, version] = key.split('|'); return { platform, ...(version ? { version } : {}), people: p.size }; }), newest,
    failures: [...failures.values()].sort((a, b) => worst[a.kind] - worst[b.kind] || b.times - a.times).slice(0, 15).map(({ who: w, ...f }) => ({ ...f, people: w.size })),
    uploads: { phones: waiting.length, files: sum(waiting.map((x) => Number(x.waiting))), oldestDays: Math.floor(Math.max(0, ...waiting.map((x) => Number(x.oldestMin) || 0)) / 1440), lostFiles: sum(raw.phones.filter((x) => mine.has(x.p)).map((x) => Number(x.lost) || 0)) },
    // How often someone wrote to us from the app's help, and on which days: what they wrote is for our staff to read.
    toldUs: { times: told.length, people: new Set(told.map(([p]) => p)).size, days: [...new Set(told.map(([, day]) => day))].sort().reverse().slice(0, 5) }
  };
}

/** All teams together, for the lead: a team that never started is often one person, and many of them say more than one. */
export function overview(teams) {
  const tell = (list) => ({ teams: list.length, going: list.filter((t) => t.reason === 'going').length,
    reached: ['never started', 'stopped', 'fell'].map((reason) => ({ reason, teams: list.filter((t) => t.reason === reason).length })),
    gotTo: ['no language', 'no content chosen', 'set up', 'studied'].map((step) => ({ at: step, teams: list.filter((t) => t.reason === 'never started' && t.gotTo === step).length })),
    madeInvites: list.filter((t) => t.reason === 'never started' && t.invites > 0).length });
  return { onePerson: tell(teams.filter((t) => t.people === 1)), morePeople: tell(teams.filter((t) => t.people > 1)) };
}
