// The research team that looks ahead (docs/research-team.md,
// docs/decisions/2026-11-21-a-research-team-looks-ahead.md). Plain Node, no packages.
//
// One time each week, in the job `research` of .github/workflows/user-issues.yml, a team for each topic of the
// week looks at where a person can lose work, where private data can show, and where a stranger can get in
// (scripts/research-topics.mjs). Code collects the facts first (this file), so the agents spend their
// time on judgment. scripts/research-run.mjs runs each topic team and waits for it: the topic's lead plans,
// its scouts work side by side, the lead checks each claim; then an editor joins the topics' reports.
// scripts/agent-research.mjs checks the day's report here (checkTeamReport), files each recommended item in
// Linear and tells the Worker.
//
//   facts ──▶ for each topic, side by side: lead plans ──▶ scouts ──▶ lead checks ──┐
//                                                                                   ├─▶ editor ──▶ report.json
//         ──▶ checked here ──▶ Linear, the Research page                            ┘
//
// The search for the same mistake in other places (the beat `twins`) is the older part of the team: its
// own step and checks (agent-research.mjs checkReport, the user-issues skill). The report lists it too.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { codeMapMarkdown, repoCodeMap } from './research-codemap.mjs';
import { BEATS } from './research-topics.mjs';

export { BEATS };
export const BEAT_IDS = Object.keys(BEATS);
/** The older search for the same mistake in other places: its own step, with each run (docs/agent-team.md). */
export const TWINS = { id: 'twins', title: 'Same mistake in other places', every: 'sun', model: 'opus' };
const inTurn = (of) => BEAT_IDS.filter(of).map((id) => ({ id, title: BEATS[id].title, every: BEATS[id].every, model: BEATS[id].model }));
/** The whole team, as the Research page draws it: what runs each week first, then every two weeks, then what a person starts. */
export const TEAM = [
  ...inTurn((b) => !BEATS[b].every.includes('-') && BEATS[b].every !== 'asked'),
  TWINS,
  ...inTurn((b) => BEATS[b].every.includes('-')),
  ...inTurn((b) => BEATS[b].every === 'asked')
];
/**
 * At most this many topic teams in one run: the two of each week and the three of its even or odd week. The teams
 * work side by side, so a fifth adds Claude usage but no time.
 */
export const MAX_TEAMS = 5;
/** The old name: at most this many topics in one run. */
export const MAX_SCOUTS = MAX_TEAMS;
/**
 * Each topic team's lead (Opus): it plans the topic's day, then checks its scouts' notes. The editor (Opus) joins
 * the topics' reports into the day's report. Minutes at most; scripts/research-run.mjs holds them.
 */
export const LEAD = { model: 'opus', plan: { effort: 'medium', minutes: 5 }, check: { effort: 'high', minutes: 12 } };
export const EDITOR = { model: 'opus', effort: 'medium', minutes: 8 };
/** The whole team step may take this many minutes; the workflow step stops at 65. */
export const TEAM_MINUTES = 58;
/** At most this many scouts in one topic team. */
export const MAX_PARTS = 3;

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/** The ISO week number of a date (UTC). */
export function isoWeek(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  return Math.ceil(((d.getTime() - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86_400_000 + 1) / 7);
}

/** Does a beat run on this day (UTC)? A day ('sun'), or a day of even or odd ISO weeks ('sun-even'); never 'asked'. */
export function beatDue(beat, date) {
  const every = BEATS[beat]?.every;
  if (!every) return false;
  const [day, weeks] = String(every).split('-');
  if (DAYS[date.getUTCDay()] !== day) return false;
  if (!weeks) return true;
  return weeks === (isoWeek(date) % 2 === 0 ? 'even' : 'odd');
}

/**
 * The beats of one run: the day's schedule, or the ones a person asked for ("security,platform"), at
 * most MAX_TEAMS, the ones of each week first. Unknown names are dropped.
 * @returns {string[]}
 */
export function beatsFor(date, asked = '') {
  const want = String(asked || '').split(/[\s,]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const list = want.length ? BEAT_IDS.filter((b) => want.includes(b)) : BEAT_IDS.filter((b) => beatDue(b, date));
  return list.sort((a, b) => Number(BEATS[a].every.includes('-')) - Number(BEATS[b].every.includes('-'))).slice(0, MAX_TEAMS);
}

// ------------------------------------------------------------------------------------------ the report

export const KINDS = ['vulnerability', 'upgrade', 'replace', 'bug', 'risk', 'cost', 'deadline', 'other'];
export const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'];
export const DECISIONS = ['recommend', 'watch', 'reject'];
export const ACTIONS = ['fix', 'ask', 'none'];
export const RESULTS = ['clear', 'found', 'failed', 'skipped'];
export const TEAM_LIMITS = { items: 40, title: 200, found: 600, why: 600, places: 8, links: 6, headline: 200, summary: 5, line: 300, checked: 400 };
/** Linear's priority for a recommended item, by how bad it is: 1 urgent, 2 high, 3 medium, 4 low. */
export const PRIORITY = { critical: 1, high: 2, medium: 3, low: 4, info: 4 };

const TAG = /^[a-z0-9][a-z0-9-]{2,59}$/;
const PLACE = /^([A-Za-z0-9_@.()[\]/-]{1,200}?)(:[0-9]{1,6})?$/;
const LINK = /^https:\/\/[^\s<>"'`]{4,295}$/;
const PACKAGE = /^(@[a-z0-9._-]{1,100}\/)?[a-z0-9._-]{1,100}$/;
const VERSION = /^[0-9A-Za-z.+-]{1,40}$/;
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Claude's words, cut to size, with no address. */
const said = (v, max) => (typeof v === 'string' ? v.replace(EMAIL, '[address]').replace(/\s+/g, ' ').trim().slice(0, max) : '');
/** A tag made from words: small letters, "-" for each run of other characters. */
export function slug(s) {
  return String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
}

/** A choice the team asks of a developer, checked; null when it is not one. */
export function askOf(raw) {
  if (!isObj(raw) || !Array.isArray(raw.choices)) return null;
  const why = said(raw.why, 300);
  const choices = raw.choices.filter(isObj).map((c) => ({ label: said(c.label, 80), then: said(c.then, 200) || null })).filter((c) => c.label).slice(0, 4);
  return why && choices.length >= 2 ? { why, choices } : null;
}

/**
 * One item of the lead's report (or a scout's notes), checked and cut to size; null when it is not
 * one. `isFile` says whether a path is a file of main. A recommended item keeps only places that are
 * files and links that are https; with neither left it is not proven, so it becomes "watch". A
 * "recommend" with no action becomes "ask" (a developer chooses).
 */
export function teamItem(x, beats, isFile) {
  if (!isObj(x)) return null;
  const title = said(x.title, TEAM_LIMITS.title), found = said(x.found, TEAM_LIMITS.found), why = said(x.why, TEAM_LIMITS.why);
  if (!title || !found || !why) return null;
  const tag = typeof x.tag === 'string' && TAG.test(x.tag) ? x.tag : slug(title);
  if (!TAG.test(tag)) return null;
  const places = [...new Set((Array.isArray(x.places) ? x.places : []).filter((p) => {
    const m = typeof p === 'string' && !p.includes('..') ? PLACE.exec(p) : null;
    return m !== null && isFile(m[1]);
  }))].slice(0, TEAM_LIMITS.places);
  const links = [...new Set((Array.isArray(x.links) ? x.links : []).filter((l) => typeof l === 'string' && LINK.test(l) && !EMAIL.test(l)))].slice(0, TEAM_LIMITS.links);
  let decision = DECISIONS.includes(x.decision) ? x.decision : 'watch';
  let action = ACTIONS.includes(x.action) ? x.action : 'none';
  if (decision !== 'recommend') action = 'none';
  else if (action === 'none') action = 'ask';
  if (decision === 'recommend' && !places.length && !links.length) (decision = 'watch'), (action = 'none');
  const plain = (v, re) => (typeof v === 'string' && re.test(v.trim()) ? v.trim() : null);
  const ask = action === 'ask' ? askOf(x.ask) : null;
  return {
    tag, title, like: null, found, why, places, steps: null, decision, action, issue: null,
    beat: beats.includes(x.beat) ? x.beat : beats[0] ?? null,
    kind: KINDS.includes(x.kind) ? x.kind : 'other',
    severity: SEVERITIES.includes(x.severity) ? x.severity : 'info',
    links, package: plain(x.package, PACKAGE), from: plain(x.from, VERSION), to: plain(x.to, VERSION),
    deadline: plain(x.deadline, /^\d{4}-\d{2}-\d{2}$/), ask
  };
}

/** The numbers at the top of a day's report. */
export function counts(items) {
  const n = (f) => items.filter(f).length;
  return {
    found: items.length, recommended: n((i) => i.decision === 'recommend'), rejected: n((i) => i.decision === 'reject'), watching: n((i) => i.decision === 'watch'),
    toFix: n((i) => i.decision === 'recommend' && i.action === 'fix'), toAsk: n((i) => i.decision === 'recommend' && i.action === 'ask')
  };
}

/**
 * The lead's report.json, checked: the headline, the summary, one line for each beat of the run and the
 * items, one for each tag. An item of an earlier run keeps its Linear issue (`known`: the items of
 * facts.json by tag). Null when it is not a report (no headline). `dropped` says why each item went.
 */
export function checkTeamReport(raw, { beats, isFile, known = new Map() }) {
  if (!isObj(raw)) return null;
  const headline = said(raw.headline, TEAM_LIMITS.headline);
  if (!headline) return null;
  const items = [], dropped = [], seen = new Set();
  // Past the limit, the recommended items stay first, then those to watch, then the rejected, and in each the topics
  // take turns, so no topic loses all its items (a day's 4 topic teams can find more than TEAM_LIMITS.items). n stays
  // each item's place in the lead's list.
  const rank = (x) => ({ recommend: 0, watch: 1, reject: 2 })[isObj(x) ? x.decision : ''] ?? 1;
  const turn = new Map();
  const ordered = (Array.isArray(raw.items) ? raw.items : []).map((x, n) => {
    const key = `${rank(x)} ${isObj(x) ? x.beat : ''}`;
    turn.set(key, (turn.get(key) ?? -1) + 1);
    return [n, x, turn.get(key)];
  }).sort((a, b) => rank(a[1]) - rank(b[1]) || a[2] - b[2] || a[0] - b[0]);
  for (const [n, x] of ordered) {
    const it = teamItem(x, beats, isFile);
    if (!it) { dropped.push(`items[${n}]: needs a title, found and why`); continue; }
    if (seen.has(it.tag)) { dropped.push(`items[${n}] ${it.tag}: the tag of another item`); continue; }
    if (items.length >= TEAM_LIMITS.items) { dropped.push(`items[${n}]: more than ${TEAM_LIMITS.items} items`); continue; }
    if (isObj(x) && x.decision === 'recommend' && it.decision === 'watch') dropped.push(`items[${n}] ${it.tag}: recommended with no file of main and no link; kept as watch`);
    const before = known.get(it.tag);
    if (typeof before?.issue === 'string' && /^[A-Z]{1,10}-[0-9]{1,7}$/.test(before.issue)) it.issue = before.issue;
    seen.add(it.tag);
    items.push(it);
  }
  const lines = new Map();
  for (const b of Array.isArray(raw.beats) ? raw.beats : []) {
    if (!isObj(b) || !beats.includes(b.id) || lines.has(b.id)) continue;
    lines.set(b.id, { checked: said(b.checked, TEAM_LIMITS.checked), result: RESULTS.includes(b.result) ? b.result : 'clear', note: said(b.note, TEAM_LIMITS.line) || null });
  }
  return {
    headline,
    summary: (Array.isArray(raw.summary) ? raw.summary : []).map((s) => said(s, TEAM_LIMITS.line)).filter(Boolean).slice(0, TEAM_LIMITS.summary),
    beats: beats.map((id) => ({ id, title: BEATS[id].title, model: BEATS[id].model, ...(lines.get(id) ?? { checked: '', result: 'skipped', note: 'The lead wrote nothing for this beat.' }) })),
    items, dropped
  };
}

/**
 * When the editor gives no report (it broke or ran out of time), each topic team's own report becomes the day's
 * report, with a headline that says so. `notes` are [beat, the topic's report (team/scouts/<beat>.json) or null].
 * A topic's report says whether its lead checked it (`lead: 'ok'`) or it is its scouts' notes alone.
 */
export function reportFromScouts(notes, { isFile, known = new Map() }) {
  const beats = notes.map(([b]) => b);
  const items = [];
  const lines = [];
  for (const [beat, raw] of notes) {
    const r = isObj(raw) ? raw : null;
    const its = r ? (Array.isArray(r.items) ? r.items : []).map((x) => teamItem(isObj(x) ? { ...x, beat } : x, [beat], isFile)).filter(Boolean) : [];
    for (const it of its) if (!items.some((i) => i.tag === it.tag) && items.length < TEAM_LIMITS.items) items.push(it);
    const result = !r ? 'failed' : RESULTS.includes(r.result) && r.result !== 'skipped' ? r.result : its.length ? 'found' : 'clear';
    const note = !r ? 'The topic team left no notes.' : r.lead === 'failed' ? 'The topic lead did not check these notes.' : said(r.note, TEAM_LIMITS.line) || null;
    lines.push({ id: beat, title: BEATS[beat].title, model: BEATS[beat].model, checked: r ? said(r.checked, TEAM_LIMITS.checked) : '', result, note });
  }
  for (const it of items) {
    const before = known.get(it.tag);
    if (typeof before?.issue === 'string') it.issue = before.issue;
  }
  return { headline: 'The editor did not finish today, so this report puts the topic teams\' own reports together, with no summary.', summary: [], beats: lines.filter((l) => beats.includes(l.id)), items, dropped: [] };
}

/** How long Claude's session took and how many turns, from claude-code-action's execution file; nulls when it cannot say. */
export function sessionOf(text) {
  try {
    const list = JSON.parse(String(text));
    const result = (Array.isArray(list) ? list : []).filter((m) => m?.type === 'result').pop();
    if (!result) return { minutes: null, turns: null };
    const ms = Number(result.duration_ms);
    const turns = Number(result.num_turns);
    return { minutes: Number.isFinite(ms) ? Math.round(ms / 6000) / 10 : null, turns: Number.isInteger(turns) ? turns : null };
  } catch {
    return { minutes: null, turns: null };
  }
}

/** The Linear issue of a recommended item: Claude's words about the code and public pages, nothing a person wrote. */
export function teamItemDescription(item, run) {
  // The people first: who it touches and what they would see or lose; the code last (docs/card-words.md,
  // "Start from the people"; Caleb Koster, 2026-12-14).
  return [
    `**What it means for people:** ${item.why}`,
    ...(item.deadline ? ['', `**Date that matters:** ${item.deadline}`] : []),
    ...(item.ask ? ['', `**Your choice:** ${item.ask.why}`, ...item.ask.choices.map((c, n) => `${n + 1}. ${c.label}${c.then ? `: ${c.then}` : ''}`), '', 'Choose on the ops dashboard (Research), or tell Claude there.'] : []),
    '',
    `**Recommended:** ${item.action === 'fix' ? 'the fix team writes the change. Its rule decides whether it merges without a person or waits for a developer.' : 'the fix team looks at it first. When the repair needs your choice, its card asks you.'}`,
    '',
    `**What Claude found in the code:** ${item.found}`,
    ...(item.package ? ['', `**Package:** \`${item.package}\`${item.from ? ` ${item.from}` : ''}${item.to ? ` → ${item.to}` : ''}`] : []),
    ...(item.places.length || item.links.length ? ['', '**Evidence:**', ...item.places.map((p) => `- \`${p}\``), ...item.links.map((l) => `- ${l}`)] : []),
    '',
    `Found by the research team's scout for **${BEATS[item.beat]?.title ?? 'research'}** (docs/research-team.md). [The run that found it](${run})`
  ].join('\n');
}

// ------------------------------------------------------------------------------------------ the facts

/** The workspaces' package.json files: the root, apps/*, packages/*. */
function manifests(root) {
  const out = [['(root)', join(root, 'package.json')]];
  for (const dir of ['apps', 'packages']) {
    if (!existsSync(join(root, dir))) continue;
    for (const name of readdirSync(join(root, dir))) if (existsSync(join(root, dir, name, 'package.json'))) out.push([`${dir}/${name}`, join(root, dir, name, 'package.json')]);
  }
  return out;
}

/** "uses: owner/repo@sha # v1.2.3" in the workflows: each Action, its pin and the version its comment names. */
export function actionsIn(texts) {
  const seen = new Map();
  for (const text of texts) {
    for (const m of String(text).matchAll(/uses:\s*([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)(?:\/[^@\s]*)?@([^\s#]+)(?:\s*#\s*(v?[0-9][^\s]*))?/g)) {
      const [, action, ref, comment] = m;
      if (!seen.has(action)) seen.set(action, { action, ref, version: comment ?? (/^v?\d/.test(ref) ? ref : null), pinned: /^[0-9a-f]{40}$/.test(ref) });
    }
  }
  return [...seen.values()].sort((a, b) => a.action.localeCompare(b.action));
}

/** A license that may not fit an app in the stores. */
export const ODD_LICENSE = (l) => !l || /\b(A?GPL|SSPL|BUSL|UNLICENSED|Commons-Clause)\b/i.test(String(l));

/**
 * What code finds out before any agent starts. Each source fails alone: a note says so and the rest goes
 * on. `fetch` and `run` are injected so a test can give its own.
 */
export async function gatherFacts({ root, githubToken = '', fetch: get = globalThis.fetch, run = (cmd, args) => execFileSync(cmd, args, { cwd: root, encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] }), log = () => {} }) {
  const notes = [];
  const soft = async (what, fn, fallback) => {
    try {
      return await fn();
    } catch (e) {
      notes.push(`${what}: ${e instanceof Error ? e.message.slice(0, 200) : e}`);
      return fallback;
    }
  };
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
  const entries = Object.entries(lock.packages ?? {}).filter(([k, p]) => k.includes('node_modules/') && !p.link);
  const nameOf = (k) => k.slice(k.lastIndexOf('node_modules/') + 'node_modules/'.length);

  // Direct dependencies of each workspace, with the version the lockfile holds.
  const direct = new Map();
  for (const [where, file] of manifests(root)) {
    const pkg = JSON.parse(readFileSync(file, 'utf8'));
    for (const field of ['dependencies', 'devDependencies']) {
      for (const [name, want] of Object.entries(pkg[field] ?? {})) {
        if (String(want).startsWith('file:') || String(want).startsWith('workspace:') || String(want) === '*') continue;
        const had = direct.get(name) ?? { name, want: String(want), installed: lock.packages?.[`node_modules/${name}`]?.version ?? null, dev: field === 'devDependencies', in: [] };
        had.in.push(where);
        if (field === 'dependencies') had.dev = false;
        direct.set(name, had);
      }
    }
  }

  // Known holes: npm audit on the lockfile, and OSV.dev for every package in it.
  const audit = await soft('npm audit', async () => {
    let text;
    try {
      text = run('npm', ['audit', '--package-lock-only', '--json']);
    } catch (e) {
      text = e?.stdout; // npm audit exits 1 when it finds holes
      if (!text) throw e;
    }
    const v = JSON.parse(text).vulnerabilities ?? {};
    return Object.values(v).map((x) => ({
      name: x.name, severity: x.severity, range: x.range,
      via: (x.via ?? []).map((y) => (typeof y === 'string' ? y : `${y.title ?? ''} ${y.url ?? ''}`.trim())).slice(0, 4),
      fix: x.fixAvailable === true ? 'yes' : isObj(x.fixAvailable) ? `${x.fixAvailable.name}@${x.fixAvailable.version}${x.fixAvailable.isSemVerMajor ? ' (major)' : ''}` : 'no'
    }));
  }, null);
  const osv = await soft('OSV.dev', async () => {
    const pkgs = [...new Map(entries.map(([k, p]) => [`${nameOf(k)}@${p.version}`, { name: nameOf(k), version: p.version }])).values()].filter((p) => p.version);
    const found = [];
    for (let i = 0; i < pkgs.length; i += 1000) {
      const part = pkgs.slice(i, i + 1000);
      const res = await get('https://api.osv.dev/v1/querybatch', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ queries: part.map((p) => ({ package: { name: p.name, ecosystem: 'npm' }, version: p.version })) }), signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`answered ${res.status}`);
      const body = await res.json();
      (body.results ?? []).forEach((r, n) => { for (const v of r?.vulns ?? []) found.push({ id: v.id, package: part[n].name, version: part[n].version }); });
    }
    return found;
  }, null);

  // The registry: the newest version of each direct dependency, whether it is deprecated, when it last changed.
  const outdated = [];
  const deprecated = [];
  await soft('the npm registry', async () => {
    const list = [...direct.values()];
    for (let i = 0; i < list.length; i += 12) {
      await Promise.all(list.slice(i, i + 12).map(async (d) => {
        const res = await get(`https://registry.npmjs.org/${d.name.replace('/', '%2F')}`, { headers: { accept: 'application/vnd.npm.install-v1+json' }, signal: AbortSignal.timeout(30_000) });
        if (!res.ok) return;
        const doc = await res.json();
        const latest = doc['dist-tags']?.latest ?? null;
        d.latest = latest;
        d.modified = doc.modified ?? null;
        if (latest && d.installed && latest !== d.installed) outdated.push({ name: d.name, installed: d.installed, latest, major: latest.split('.')[0] !== d.installed.split('.')[0], dev: d.dev });
        const dep = d.installed ? doc.versions?.[d.installed]?.deprecated : null;
        if (dep) deprecated.push({ name: d.name, version: d.installed, why: String(dep).slice(0, 200) });
      }));
    }
  }, null);

  // GitHub Actions in the workflows, and the newest release of each.
  const dir = join(root, '.github/workflows');
  const actions = actionsIn(existsSync(dir) ? readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).map((f) => readFileSync(join(dir, f), 'utf8')) : []);
  await soft('GitHub releases', async () => {
    await Promise.all(actions.map(async (a) => {
      const res = await get(`https://api.github.com/repos/${a.action}/releases/latest`, { headers: { accept: 'application/vnd.github+json', ...(githubToken ? { authorization: `Bearer ${githubToken}` } : {}) }, signal: AbortSignal.timeout(20_000) });
      if (res.ok) a.latest = (await res.json()).tag_name ?? null;
    }));
  }, null);

  const read = (f) => (existsSync(join(root, f)) ? readFileSync(join(root, f), 'utf8').trim() : null);
  const mobile = JSON.parse(read('apps/mobile/package.json') ?? '{}');
  const tools = {
    node: read('.node-version'),
    expo: mobile.dependencies?.expo ?? null,
    reactNative: mobile.dependencies?.['react-native'] ?? null,
    wrangler: lock.packages?.['node_modules/wrangler']?.version ?? null,
    supabase: lock.packages?.['node_modules/supabase']?.version ?? null
  };
  const scripts = entries.filter(([, p]) => p.hasInstallScript).map(([k, p]) => `${nameOf(k)}@${p.version}`).sort();
  const licenses = entries.filter(([, p]) => !p.dev && ODD_LICENSE(p.license)).map(([k, p]) => `${nameOf(k)}@${p.version} (${p.license ?? 'no license'})`).sort().slice(0, 40);
  const changed = await soft('git log', async () => run('git', ['log', '--since=15 days ago', '--name-only', '--format=--- %h %ad %s', '--date=short', '--no-merges']).split('\n').slice(0, 3000).join('\n'), '');

  const code = await soft('the code map', async () => repoCodeMap(root, run), null);
  log(`facts: ${direct.size} direct dependencies, ${entries.length} packages in the lockfile, ${audit?.length ?? '?'} audit rows, ${osv?.length ?? '?'} OSV ids, ${outdated.length} with a new version, ${actions.length} Actions`);
  return { direct: [...direct.values()], lockfile: entries.length, audit, osv, outdated, deprecated, actions, tools, scripts, licenses, changed, code, notes };
}

/** The facts as the agents read them (facts.md): short tables, the most useful first. */
export function factsMarkdown(f) {
  const L = ['# Facts code found today (no AI)', ''];
  const holes = [...(f.audit ?? []).map((a) => `- ${a.name} (${a.severity}, ${a.range}): ${a.via.join('; ')}. Fix: ${a.fix}.`), ...(f.osv ?? []).map((o) => `- ${o.id}: ${o.package}@${o.version}`)];
  L.push(`## Known holes (npm audit: ${f.audit ? f.audit.length : 'did not run'}; OSV.dev: ${f.osv ? f.osv.length : 'did not run'})`, '', ...(holes.length ? holes.slice(0, 120) : ['None.']), '');
  L.push(`## Packages with a new version (${f.outdated.length})`, '', ...(f.outdated.length ? f.outdated.map((o) => `- ${o.name}: ${o.installed} → ${o.latest}${o.major ? ' (new major)' : ''}${o.dev ? ' (dev)' : ''}`) : ['None.']), '');
  L.push(`## Deprecated (${f.deprecated.length})`, '', ...(f.deprecated.length ? f.deprecated.map((d) => `- ${d.name}@${d.version}: ${d.why}`) : ['None.']), '');
  L.push(`## Direct dependencies (${f.direct.length})`, '', ...f.direct.map((d) => `- ${d.name} ${d.installed ?? d.want}${d.latest && d.latest !== d.installed ? ` (newest ${d.latest})` : ''}${d.modified ? `, changed ${String(d.modified).slice(0, 10)}` : ''}${d.dev ? ', dev' : ''}: ${d.in.join(', ')}`), '');
  L.push(`## GitHub Actions (${f.actions.length})`, '', ...f.actions.map((a) => `- ${a.action}@${a.version ?? a.ref}${a.pinned ? ' (pinned to a commit)' : ' (NOT pinned to a commit)'}${a.latest ? `, newest ${a.latest}` : ''}`), '');
  L.push('## Tools', '', ...Object.entries(f.tools).map(([k, v]) => `- ${k}: ${v ?? '?'}`), '');
  L.push(`## Install scripts (${f.scripts.length})`, '', ...(f.scripts.length ? f.scripts.map((s) => `- ${s}`) : ['None.']), '');
  L.push(`## Licenses that may not fit (${f.licenses.length})`, '', ...(f.licenses.length ? f.licenses.map((s) => `- ${s}`) : ['None.']), '');
  L.push('## Changed in the last 15 days', '', '```', f.changed || '(nothing)', '```', '');
  L.push(...codeMapMarkdown(f.code));
  if (f.notes.length) L.push('## What code could not find out', '', ...f.notes.map((n) => `- ${n}`), '');
  return `${L.join('\n')}\n`;
}

/** What the team knows already (context.md), from the Worker's research context: open, fixed and rejected items, and the last headline. */
export function contextMarkdown(ctx) {
  const items = (Array.isArray(ctx?.items) ? ctx.items : []).filter((i) => isObj(i) && i.beat);
  const line = (i) => `- \`${i.tag}\` ${i.severity ?? ''} ${i.kind ?? ''}: ${said(i.title, 160)} (${i.decision}${i.action && i.action !== 'none' ? `, ${i.action}` : ''}${i.package ? `; ${i.package} ${i.from ?? '?'} → ${i.to ?? '?'}` : ''}${i.issue ? `; ${i.issue}` : ''}${i.fixed ? `; fixed in PR ${i.pr}` : i.pr ? `; PR ${i.pr} waits` : ''})`;
  const open = items.filter((i) => i.decision !== 'reject' && !i.fixed);
  const fixed = items.filter((i) => i.fixed);
  const rejected = items.filter((i) => i.decision === 'reject');
  return [
    '# What the team knows already', '',
    ...(ctx?.last?.headline ? [`Last report (${ctx.last.day}): ${said(ctx.last.headline, 200)}`, ''] : []),
    `## Open items (${open.length})`, '', ...(open.length ? open.slice(0, 60).map(line) : ['None.']), '',
    `## Fixed (${fixed.length})`, '', ...(fixed.length ? fixed.slice(0, 30).map(line) : ['None.']), '',
    `## Rejected before (${rejected.length}): do not recommend again unless something new happened`, '',
    ...(rejected.length ? rejected.slice(0, 60).map((i) => `${line(i)}. Why: ${said(i.why, 200)}`) : ['None.']), ''
  ].join('\n');
}

/** Today's topics with their questions, parts and briefs (beats.md), for every agent of the team to read. */
export function beatsMarkdown(beats) {
  return ['# Today\'s topic teams', '', ...beats.flatMap((b) => [
    `## ${b}: ${BEATS[b].title} (scouts: ${BEATS[b].model})`, '', `The question: ${BEATS[b].asks}`, '',
    'The parts, one scout each:', ...BEATS[b].parts.map((p, n) => `${n + 1}. ${p}`), '', 'The brief:', BEATS[b].brief, ''
  ])].join('\n');
}
