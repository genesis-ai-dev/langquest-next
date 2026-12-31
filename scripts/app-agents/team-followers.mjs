#!/usr/bin/env node
// The team followers (docs/app-agents.md): each week one Claude looks at the counts of one real team that stopped, slowed
// or never started, and says why and what we can do. Run by .github/workflows/app-agents.yml:
//
//   node scripts/app-agents/team-followers.mjs <out-dir> [--teams <n>] [--only <letters>] [--keep <dir>]
//
//   For a try by hand: --teams follows at most n teams, --only these letters ("K,NS"), whatever the choice of the week,
//   and --keep leaves what the sessions read and wrote in that folder.
//
// Code reads the facts (team-followers-read.mjs) and makes counts of them (team-followers-facts.mjs); a team is a letter
// to Claude. Which organization a letter is stays in this process, and only its id goes into findings.json, in the
// address of its page on the ops dashboard, which our staff alone can open: never its name, because the fix team writes
// public pull requests from an issue. The log is public too: it says how many teams were read, followed and found.
//
// A session reads and writes in its own folder only: a rule with the folder's path, because the plain name of a tool lets
// it read any file of the machine. It gets no shell, no web and none of this job's secrets (session.mjs sessionEnv).
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { foundFixProblems, cardWordProblems } from '../card-words.mjs';
import { findingOf, groupLabel } from './findings.mjs';
import { MAX_FINDINGS } from './groups.mjs';
import { atMost, claudeSession } from './session.mjs';
import { chartHtml, MEASURES, photograph } from './team-followers-chart.mjs';
import { actsOf, chooseTeams, factFaults, factsOf, isOurTest, letterOf, MAX_TEAMS, newestVersions, overview, peopleOf, reasonOf } from './team-followers-facts.mjs';
import { ORGS_SQL, OWN_SQL, read, TEAM_SQL, TOLD_SQL } from './team-followers-read.mjs';
import { GUIDE, leadPrompt, mendPrompt, secondPrompt, teamPrompt } from './team-followers-words.mjs';

const GROUP = 'team-followers';
const WEEK = 7 * 86_400_000;
/** The most findings the lead proposes, before the second look. */
const MAX_PROPOSED = 5;
const root = fileURLToPath(new URL('../..', import.meta.url));

/** The names our own code gives to places where something can fail, of those in `asked`: text from the app's source. */
export function placesIn(asked, dirs = ['apps/mobile/src', 'packages/core/src', 'packages/sync/src'].map((d) => join(root, d))) {
  const left = new Set(asked), found = new Set();
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (!left.size) return;
      if (e.isDirectory()) walk(join(dir, e.name));
      else if (/\.tsx?$/.test(e.name)) {
        const text = readFileSync(join(dir, e.name), 'utf8');
        for (const p of left) if ([`'${p}'`, `"${p}"`, `\`${p}\``].some((q) => text.includes(q))) { left.delete(p); found.add(p); }
      }
    }
  };
  for (const d of dirs) if (existsSync(d)) walk(d);
  return found;
}

/** What each screen shows and its main button, from docs/ux/screen-path.md: the parts that a team's work goes through. */
export function screensOf(text) {
  return text.split(/^(?=## )/m).filter((part) => /^## (?:Doing the work|Finding a passage|Running the organization|Getting in)\n/.test(part)).join('');
}

/** The rules of a session's tools: its own folder and nothing else. */
export const toolsIn = (dir) => [`Read(/${dir}/**)`, `Write(/${dir}/**)`, `Edit(/${dir}/**)`];

/** Makes a session's folder with its files: { name: text or JSON }. A session can run as another Linux user. */
function folder(dir, files) {
  mkdirSync(dir, { recursive: true });
  chmodSync(dir, 0o777);
  for (const [name, v] of Object.entries(files)) {
    writeFileSync(join(dir, name), typeof v === 'string' ? v : JSON.stringify(v, null, 1));
    chmodSync(join(dir, name), 0o666);
  }
  return dir;
}

/** What a session wrote, or null: a file that is missing or no JSON stops only that session's part. */
function wrote(dir, name) {
  try { return JSON.parse(readFileSync(join(dir, name), 'utf8').replace(/^\s*```(?:json)?|```\s*$/g, '')); } catch { return null; }
}

const texts = (f) => [f.title, f.problem, f.shows, f.change, f.picture?.says].map((t) => String(t ?? ''));

/** The whole numbers of a proposal that stand nowhere in the facts of its teams: for the second look to check first. */
export function numbersNotIn(proposal, facts) {
  const have = new Set();
  const look = (v) => { if (typeof v === 'number') have.add(v); else if (v && typeof v === 'object') Object.values(v).forEach(look); };
  look(facts);
  const said = texts(proposal).join(' ').replace(/\d{4}-\d{2}-\d{2}|\d+(?:\.\d+)+(?: \(\d+\))?|\b\d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\w*(?: \d{4})?|\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\w* \d{1,2}(?:, \d{4})?/g, ' ');
  return [...new Set((said.match(/\d+/g) ?? []).map(Number))].filter((n) => !have.has(n));
}

/** Pure: a proposal as this script takes it, or null. `letters` are the teams that were followed. */
export function proposalOf(raw, letters) {
  if (!raw || typeof raw !== 'object') return null;
  const teams = [...new Set((Array.isArray(raw.teams) ? raw.teams : []).map((t) => String(t).replace(/^team\s+/i, '')))].filter((t) => letters.has(t));
  const text = (v) => (typeof v === 'string' ? v.trim() : '');
  if (!teams.length || !['app', 'help'].includes(raw.act) || !text(raw.title) || !text(raw.problem) || !text(raw.shows) || !text(raw.change)) return null;
  const p = raw.picture && MEASURES[raw.picture.measure] ? { team: teams.includes(String(raw.picture.team).replace(/^team\s+/i, '')) ? raw.picture.team.replace(/^team\s+/i, '') : teams[0], measure: raw.picture.measure, says: text(raw.picture.says) } : null;
  return { teams, act: raw.act, title: text(raw.title), problem: text(raw.problem), shows: text(raw.shows), change: text(raw.change),
    priority: [2, 3, 4].includes(raw.priority) ? raw.priority : 3, certainty: ['sure', 'likely', 'guess'].includes(raw.certainty) ? raw.certainty : 'guess', picture: p };
}

/** What in a finding's words must be mended before it goes out. The filing refuses a title or a problem that breaks them. */
export function wordFaults(p) {
  const out = foundFixProblems({ title: p.title, problem: p.problem });
  if (p.picture) out.push(...cardWordProblems(p.picture.says, { max: 16 }).map((x) => `picture.says: ${x}`), ...(/\bteams? [B-DF-HJ-NP-TV-XZ]{1,3}\b/i.test(p.picture.says) ? ['picture.says: Names the letter of a team. Say "the team".'] : []), ...(p.picture.says ? [] : ['picture.says: Missing.']));
  if (/[^\s@]+@[^\s@]+\.[a-z]{2,}|https?:/i.test(texts(p).join(' '))) out.push('Holds an address. Take it out.');
  return out;
}

/** The address of a team's page on the ops dashboard, or '' when its id is made of words, which could be its name. */
export const pageOf = (org) => (/^org-(?:v2-)?[0-9a-f-]{8,}$/.test(org) ? `https://app.langquest.org/ops-dashboard/org/${org}` : '');

/** A finding as findings.mjs files it. `orgOf` gives the organization of a letter: this is the one place that uses it. */
export function filed(p, { orgOf, picture = null }) {
  const pages = p.teams.slice(0, 8).map((t) => `Team ${t}: ${pageOf(orgOf(t)) || 'its address holds a name, so it is not written here'}`);
  return {
    title: p.title, problem: p.problem,
    shows: `${p.shows} How sure: ${p.certainty}. Our staff see which team it is on the ops dashboard. ${pages.join(' · ')}`,
    change: p.change, priority: p.priority, act: p.act === 'help' ? 'person' : 'fix', seen: 1, steps: [],
    pictures: picture ? [picture] : [], proof: { kind: 'counts', file: null, command: null }
  };
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
/**
 * What the dashboard's record of a session says that a team did: the session's own words when each number in them stands
 * in the facts, else a sentence from the counts.
 */
export function didOf(said, facts) {
  const text = typeof said === 'string' ? said.replace(/\s+/g, ' ').trim() : '';
  if (text && text.length <= 300 && !/[^\s@]+@[^\s@]+\.[a-z]{2,}|https?:/i.test(text) && !numbersNotIn({ problem: text }, facts).length) return text;
  const r = facts.people.reached, last = facts.days.find((d) => d.studied + d.recorded + d.finished + d.checked + d.asked + d.answered + d.noted > 0);
  return `${plural(r.joined, 'person', 'people')} joined, ${r.openedALanguage} opened a language, ${r.studied} studied and ${r.recorded} recorded. ${last ? `The last day with work was ${last.day}.` : 'Nobody did any work yet.'}`;
}

const WHY = {
  'never started': (r) => `people joined it since ${r.since} and nobody has recorded a passage in this app; its furthest step is "${r.gotTo}"`,
  stopped: (r) => `its people recorded before, and nobody has studied, recorded or checked anything for ${r.quietDays} days`,
  fell: () => 'the work of the last two weeks is less than half of what was usual in the four weeks before'
};

async function main(argv) {
  const flag = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
  const out = argv[0] && !argv[0].startsWith('--') ? resolve(argv[0]) : null;
  if (!out) throw new Error('usage: node scripts/app-agents/team-followers.mjs <out-dir> [--teams <n>] [--only <letters>] [--keep <dir>]');
  // A small run proves that the group works, with one team.
  const now = Date.now(), max = process.env.APP_AGENTS_SMALL ? 1 : Math.min(MAX_TEAMS, Number(flag('--teams')) || MAX_TEAMS);
  mkdirSync(join(out, 'pictures'), { recursive: true });
  const finish = (situation, ran, findings) => writeFileSync(join(out, 'findings.json'), JSON.stringify({ group: GROUP, situation, ran, findings }, null, 2));

  // 1. What each team did. One team that the gate refuses, or whose facts hold a text, is left out.
  const own = new Set(await read(OWN_SQL)), orgs = await read(ORGS_SQL);
  const told = await read(TOLD_SQL, [groupLabel(GROUP)]);
  const raws = [], failed = [];
  const tests = orgs.filter((o) => o.real && o.test).length;
  for (const [n, o] of orgs.entries()) {
    if (!o.real || o.test) continue;
    try {
      const raw = await read(TEAM_SQL, [o.org]);
      if (!isOurTest(raw, own) && peopleOf(raw, own).some((p) => !p.left)) raws.push({ ...o, n, letter: letterOf(n), raw });
    } catch (e) { failed.push(e instanceof Error ? e.message : String(e)); }
  }
  if (!raws.length) throw new Error(`no team could be read (${failed[0] ?? 'the gate names none'})`);
  const newest = newestVersions(raws.map((r) => r.raw));
  const places = placesIn(new Set(raws.flatMap((r) => r.raw.faults.map((f) => f[3]).filter(Boolean))));
  const inTeams = new Map();
  for (const r of raws) for (const p of peopleOf(r.raw, own)) if (!p.left) inTeams.set(p.p, (inTeams.get(p.p) ?? 0) + 1);
  const elsewhere = new Set([...inTeams].filter(([, n]) => n > 1).map(([p]) => p));
  const teams = raws.map((r) => {
    const acts = actsOf(r.raw, own), people = peopleOf(r.raw, own, r.made).filter((p) => !p.left);
    const is = reasonOf({ acts, people, languages: r.raw.languages }, now), was = reasonOf({ acts, people, languages: r.raw.languages }, now - WEEK);
    return { ...r, ...is, was: was.reason, people: people.length, invites: r.raw.invites.length };
  });
  const only = flag('--only')?.split(',');
  const chosen = only ? teams.filter((t) => only.includes(t.letter) && t.reason !== 'going').slice(0, max) : chooseTeams(teams, now, max);
  let refused = 0;
  const followed = chosen.flatMap((t) => {
    const facts = { ...factsOf({ letter: t.letter, made: t.made, raw: t.raw, own, newest, places, elsewhere }, now), why: t.reason };
    const faults = factFaults(facts, places);
    if (faults.length) { refused++; console.log(`x the facts of one team hold what must not go to Claude, and are left out: ${faults[0]}`); return []; }
    return [{ ...t, facts, because: WHY[t.reason](t) }];
  });
  const all = overview(teams);
  console.log(`${teams.length} teams read${failed.length ? ` (${failed.length} could not be read)` : ''}: ${teams.filter((t) => t.reason === 'going').length} go on, ${followed.length} followed${refused ? `, ${refused} refused` : ''}.`);
  const count = (reason) => teams.filter((t) => t.reason === reason).length;
  const situation = `Claude read the counts of ${plural(teams.length, 'real team', 'real teams')}. ${count('going')} go on, ${count('fell')} do less than before, ${count('stopped')} stopped, and ${count('never started')} joined and never recorded. ${followed.length} of them got a look this week.${tests ? ` ${plural(tests, 'organization is a test', 'organizations are tests')} by name, and nobody follows them.` : ''}`;
  if (!followed.length) { finish(situation, [], []); return; }

  // 2. One session for each team, in a folder that holds only its counts.
  const work = flag('--keep') ? resolve(flag('--keep')) : mkdtempSync(join(tmpdir(), 'followers-'));
  mkdirSync(work, { recursive: true });
  chmodSync(work, 0o755);
  try {
    const session = (label, dir, prompt, model, effort, minutes) => claudeSession({ agent: GROUP, label, prompt, model, effort, minutes, tools: toolsIn(dir), cwd: dir });
    const answers = await atMost(4, followed.map((t) => async () => {
      const dir = folder(join(work, `team-${t.letter}`), { 'guide.md': GUIDE, 'facts.json': t.facts });
      const s = await session('one team', dir, teamPrompt(t.letter, t.because), 'sonnet', 'medium', 10);
      return { t, s, answer: wrote(dir, 'answer.json') };
    }));
    // The dashboard's short record of each look. Only our staff see it, and this file leaves the machine for nowhere else.
    const ran = (kept = []) => answers.map(({ t, s, answer }) => {
      const finding = kept.findIndex(({ p }) => p.teams.includes(t.letter)), look = pageOf(t.org);
      return { who: `Team ${t.letter}`, goal: 'Find why the team stopped, and how we can help', ended: answer ? 'done' : 'failed', steps: s.turns, minutes: s.minutes,
        did: didOf(answer?.did, t.facts), finding: finding < 0 ? null : finding, ...(look ? { look } : {}) };
    });
    const good = answers.filter((a) => a.answer);
    if (!good.length) throw new Error('no session answered');

    // 3. The lead joins the causes; then a fresh session that sees no reasons tries to show that each is wrong.
    const letters = new Map(good.map(({ t }) => [t.letter, t])), names = [...letters.keys()];
    const screens = screensOf(readFileSync(join(root, 'docs/ux/screen-path.md'), 'utf8'));
    const withTeams = (dir, files, more = () => ({})) => {
      folder(dir, { 'guide.md': GUIDE, 'screens.md': screens, 'teams.json': all, ...files });
      for (const a of good) folder(join(dir, `team-${a.t.letter}`), { 'facts.json': a.t.facts, ...more(a) });
      return dir;
    };
    const lead = withTeams(join(work, 'lead'), { 'told.json': told }, ({ answer }) => ({ 'answer.json': answer }));
    const led = await session('lead', lead, leadPrompt(MAX_PROPOSED, names), 'opus', 'high', 15);
    const raw = wrote(lead, 'proposals.json');
    if (!Array.isArray(raw)) throw new Error(`the lead wrote no list of findings${led.timedOut ? ' in time' : ''}`);
    const proposed = raw.map((p) => proposalOf(p, letters)).filter(Boolean).slice(0, MAX_PROPOSED);
    const factsFor = (p) => [all, ...p.teams.map((t) => letters.get(t).facts)];
    let kept = [];
    if (proposed.length) {
      const second = withTeams(join(work, 'second'), { 'proposals.json': proposed.map((p, i) => ({ n: i + 1, ...p, teams: p.teams.map((t) => `Team ${t}`), certainty: undefined, numbersOurCodeDidNotFindInTheFacts: numbersNotIn(p, factsFor(p)) })) });
      await session('second look', second, secondPrompt(names), 'opus', 'high', 15);
      const verdicts = wrote(second, 'verdicts.json');
      // With no second look there is no finding.
      if (!Array.isArray(verdicts)) throw new Error('the second look wrote no verdicts');
      kept = proposed.map((p, i) => ({ p, v: verdicts.find((x) => x?.n === i + 1) })).filter(({ v }) => v?.holds === true).slice(0, MAX_FINDINGS);
    }
    const survived = kept.length;

    // 4. The words: what the second look corrects, and what the filing would refuse.
    let todo = kept.map(({ p, v }) => [...(String(v.mend ?? '').trim() ? [String(v.mend)] : []), ...wordFaults(p)]);
    for (let tries = 0; tries < 2 && todo.some((x) => x.length); tries++) {
      const dir = withTeams(join(work, `mend-${tries + 1}`), { 'findings.json': kept.map(({ p }) => ({ ...p, teams: p.teams.map((t) => `Team ${t}`) })), 'mend.json': todo.flatMap((x, i) => (x.length ? [{ n: i + 1, mend: x }] : [])) });
      await session('mend the words', dir, mendPrompt(names), 'sonnet', 'medium', 8);
      const mended = wrote(dir, 'findings.json');
      if (!Array.isArray(mended) || mended.length !== kept.length) break;
      kept = kept.map((k, i) => ({ ...k, p: proposalOf(mended[i], letters) ?? k.p }));
      todo = kept.map(({ p }) => wordFaults(p));
    }
    kept = kept.filter(({ p }, i) => !todo[i].length && !findingOf(filed(p, { orgOf: () => '' })).refused).sort((a, b) => a.p.priority - b.p.priority);

    // 5. A picture for each finding, and the file.
    const charts = kept.flatMap(({ p }, i) => (p.picture ? [{ i, path: `pictures/weeks-${i + 1}.jpg`, html: chartHtml({ ...p.picture, weeks: letters.get(p.picture.team).facts.weeks }) }] : []));
    try { await photograph(charts.map((c) => ({ html: c.html, path: join(out, c.path) }))); } catch (e) {
      console.log(`x the pictures were not taken (${String(e instanceof Error ? e.message : e).split('\n')[0].slice(0, 120)})`);
    }
    const findings = kept.map(({ p }, i) => {
      const chart = charts.find((c) => c.i === i);
      return filed(p, { orgOf: (t) => letters.get(t).org, picture: chart && existsSync(join(out, chart.path)) ? chart.path : null });
    });
    finish(situation, ran(kept), findings);
    console.log(`${good.length} of ${followed.length} teams answered, ${proposed.length} findings proposed, ${survived} left after the second look, ${findings.length} written.`);
  } finally {
    // Counts and letters only: one that another Linux user made and that stays is no reason to lose the findings.
    try { if (!flag('--keep')) rmSync(work, { recursive: true, force: true }); } catch { console.log('x the working folder could not be deleted whole.'); }
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main(process.argv.slice(2)).catch((e) => { console.error(`x ${e instanceof Error ? e.message : e}`); process.exit(1); });
}
