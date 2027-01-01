#!/usr/bin/env node
// The findings of the agents that use the app (docs/app-agents.md): checked here by code, then filed as issues with the
// label "Found by Claude", which the watch gives to the fix team (docs/agent-team.md, "Issues other agents found").
// Plain Node, no packages: the job that files holds the OIDC token, and runs no Claude.
//
//   node scripts/app-agents/findings.mjs file <dir>   <dir> has one folder for each group, named by its id, with its
//                                                     findings.json and pictures. --dry-run prints what it would file.
//
// The rules that code holds, whatever an agent wrote:
//   - at most MAX_FINDINGS for each group in one week, counted with what the group filed in the 6 days before;
//   - the words start from the person (scripts/card-words.mjs); a finding whose words do not is not filed;
//   - a finding that an open issue has already, by its title, is not filed again;
//   - a picture is a real JPEG or PNG inside the group's folder, and small;
//   - nothing about the app's hidden look: this is a public repository, and people's safety depends on it.
//
// It leaves <dir>/filed.json (FILED_FILE), which says the issue of each finding, for sessions.mjs beside it.
import { appendFileSync, existsSync, lstatSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { foundFixProblems } from '../card-words.mjs';
import { issuesDoor } from '../issues-door.mjs';
import { FOUND_LABEL } from '../watch-model.mjs';
import { GROUPS, MAX_FINDINGS, PRIORITIES } from './groups.mjs';

const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const line = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const MAX_PICTURES = 3;
const MAX_PICTURE_BYTES = 1_500_000;
const MAX_TEST_CHARS = 24_000;
/** The week a group's limit counts: a run is weekly, and a run by hand must not add three more the next day. */
const WEEK_MS = 6 * 86_400_000;
/** Words of the app's hidden look, which no public place and no issue of an agent may explain. */
const HIDDEN = /\b(disguis\w*|calculator|notepad)\b/i;
/** Whether an agent's words are about that part, which no record of it may keep. */
export const leftAlone = (v) => HIDDEN.test(typeof v === 'string' ? v : JSON.stringify(v ?? null));

/** What this leaves for sessions.mjs, beside the groups' folders: { "<group>": ["LAN-12", null] }, by each finding's place. */
export const FILED_FILE = 'filed.json';

/** The label that names a group on its issues, beside FOUND_LABEL. */
export const groupLabel = (group) => `Agents: ${GROUPS[group].name}`;

/** The label of a finding that only a person can act on (a call to a team): the fix team does not take it. */
export const PERSON_LABEL = 'For a person';

/**
 * A few words more than the standard allows ("Has 71 words. Use 70 or fewer"): the group had its tries to mend them, and
 * a true problem of a person is worth more than one word. In the first full run two findings were lost by one word each.
 */
const aFewTooMany = (problem) => {
  const [, has, most] = /\bhas (\d+) words\. Use (\d+)/i.exec(problem) ?? [];
  return has !== undefined && Number(has) <= Number(most) * 1.4;
};

/** One finding as the filing takes it, or { refused: why }. */
export function findingOf(raw) {
  if (!isObj(raw)) return { refused: 'is not an object' };
  const f = {
    title: line(raw.title, 200), problem: line(raw.problem, 1200), shows: line(raw.shows, 2000), change: line(raw.change, 800),
    priority: PRIORITIES.includes(raw.priority) ? raw.priority : 3,
    act: raw.act === 'person' ? 'person' : 'fix',
    seen: Number.isInteger(raw.seen) && raw.seen > 0 ? raw.seen : null,
    steps: (Array.isArray(raw.steps) ? raw.steps : []).map((s) => line(s, 300)).filter(Boolean).slice(0, 25),
    pictures: (Array.isArray(raw.pictures) ? raw.pictures : []).filter((p) => typeof p === 'string').slice(0, MAX_PICTURES),
    proof: isObj(raw.proof) ? { kind: line(raw.proof.kind, 20), file: typeof raw.proof.file === 'string' ? raw.proof.file : null, command: line(raw.proof.command, 300) || null } : null
  };
  if (!f.shows) return { refused: 'says nothing that shows the problem' };
  if (leftAlone(f)) return { refused: 'is about a part of the app that agents leave alone' };
  const words = foundFixProblems({ title: f.title, problem: f.problem }).filter((p) => !aFewTooMany(p));
  if (words.length) return { refused: `breaks the words' standard: ${words[0]}` };
  return f;
}

/** The findings of one group's file: those to file, the most important first (`at`: its place in the file), and why each other one is left out. */
export function findingsOf(raw) {
  const all = isObj(raw) && Array.isArray(raw.findings) ? raw.findings : [];
  const read = all.map((f, at) => ({ ...findingOf(f), at }));
  const good = read.filter((f) => !f.refused).map((f, i) => [f, i]).sort(([a, i], [b, j]) => a.priority - b.priority || i - j).map(([f]) => f);
  return { good, refused: read.filter((f) => f.refused).map((f) => f.refused) };
}

/** What two titles share, so that the same problem in the same words but one is not filed twice. */
export function sameTitle(a, b) {
  const words = (t) => new Set(String(t).toLowerCase().replace(/^(research|nightly): /, '').match(/[\p{L}\p{N}]{3,}/gu) ?? []);
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return false;
  // Two teams can have the same problem, and their findings differ by the team's letters alone.
  const team = (t) => /\b[Tt]eam ([A-Z]{1,3})\b/.exec(String(t))?.[1] ?? '';
  if (team(a) !== team(b)) return false;
  const both = [...x].filter((w) => y.has(w)).length;
  return both / Math.max(x.size, y.size) >= 0.8;
}

/** A file inside `dir`, with no link out of it, or null. */
function inside(dir, name) {
  const path = resolve(dir, name);
  if (!path.startsWith(resolve(dir) + sep) || !existsSync(path) || !lstatSync(path).isFile()) return null;
  return realpathSync(path).startsWith(realpathSync(dir) + sep) ? path : null;
}

/** A picture's bytes and type, or null when it is not a small JPEG or PNG of the group's folder. */
export function pictureOf(dir, name) {
  const path = inside(dir, name);
  if (!path || lstatSync(path).size > MAX_PICTURE_BYTES) return null;
  const bytes = readFileSync(path);
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return { bytes, type: 'image/jpeg' };
  if (bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return { bytes, type: 'image/png' };
  return null;
}

/** The issue's text. `pictures` are the addresses the door gave; `test` is the text of the test that shows it. */
export function descriptionOf(group, f, { pictures = [], test = null, run = '' } = {}) {
  const g = GROUPS[group];
  return [
    f.problem,
    ...pictures.map((p, i) => `![What the agent saw, picture ${i + 1}](${p})`),
    `**What shows it:** ${f.shows}${f.seen && f.seen > 1 ? ` ${f.seen} agents met it.` : ''}`,
    f.steps.length ? `**Steps:**\n\n${f.steps.map((s, i) => `${i + 1}. ${s.replace(/^\d+[.)]\s*/, '')}`).join('\n')}` : '',
    f.change ? `**What we recommend:** ${f.change}` : '',
    test ? `**The test that shows it**${f.proof?.command ? ` (\`${f.proof.command.replace(/`/g, '')}\`)` : ''}:\n\n~~~ts\n${test}\n~~~` : '',
    `Claude found this in the weekly run of the group "${g.name}" (docs/app-agents.md). ${g.does}${group === 'team-followers' ? '' : ' These agents are not real users.'} ${f.act === 'person' ? 'A person of our staff does this: the fix team does not take it.' : 'The fix team takes it as an issue Claude never tried.'}${run ? `\n\n${run}` : ''}`
  ].filter(Boolean).join('\n\n');
}

/**
 * Files one group's findings. `open` are the open issues, and `room` how many the group may still file this week.
 * Returns what it did, one line each, and `issues`: for each finding of the file, in its order, the issue it became or
 * that had it already, or null. A refusal of the door leaves that finding out and never the others.
 */
export async function fileGroup({ group, dir, raw, door, open, room, run = '' }) {
  const { good, refused } = findingsOf(raw);
  const said = refused.map((why) => `left out: a finding that ${why}`), filed = [];
  const issues = Array.from({ length: Array.isArray(raw?.findings) ? raw.findings.length : 0 }, () => null);
  for (const f of good) {
    // First what an open issue has: a job that is run again finds its own issues here, and the record keeps their ids.
    const known = open.find((i) => sameTitle(i.title, f.title));
    if (known) { said.push(`left out: ${known.issue} has it already`); issues[f.at] = known.issue; continue; }
    if (filed.length >= room) { said.push(`left out: the group files at most ${MAX_FINDINGS} a week`); continue; }
    try {
      const pictures = [];
      for (const [n, name] of f.pictures.entries()) {
        const p = pictureOf(dir, name);
        if (p) pictures.push(await door.file(`${group}-${n + 1}.${p.type === 'image/png' ? 'png' : 'jpg'}`, p.type, p.bytes));
      }
      const testPath = f.proof?.kind === 'test' && f.proof.file ? inside(dir, f.proof.file) : null;
      const test = testPath ? readFileSync(testPath, 'utf8').slice(0, MAX_TEST_CHARS) : null;
      const made = await door.create({ title: f.title, priority: f.priority, labels: [f.act === 'person' ? PERSON_LABEL : FOUND_LABEL, groupLabel(group)], description: descriptionOf(group, f, { pictures, test, run }) });
      filed.push(made.issue);
      issues[f.at] = made.issue;
      open.push({ issue: made.issue, title: f.title });
    } catch (e) {
      said.push(`left out: the issues door refused it (${String(e instanceof Error ? e.message : e).slice(0, 160)})`);
    }
  }
  return { filed, said, issues };
}

/** How many more a group may file: MAX_FINDINGS less its issues of the last days, open or closed. */
export const roomOf = (group, recent, now = Date.now()) =>
  Math.max(0, MAX_FINDINGS - recent.filter((i) => (i.labels ?? []).includes(groupLabel(group)) && now - Date.parse(i.createdAt) < WEEK_MS).length);

/** A door that files nothing, for a try. */
const dryDoor = () => {
  let n = 0;
  return {
    list: async () => [],
    file: async (name) => `issue-file:dry/${name}`,
    create: async (issue) => { console.log(`\n# ${issue.title}\npriority ${issue.priority} · ${issue.labels.join(', ')}\n\n${issue.description}\n`); return { issue: `NEW-${++n}` }; }
  };
};

/**
 * GitHub's download gives each group's artifact a folder of its name, which app-agents.yml moves into `dir`. The files of
 * a run's only artifact (one group alone) it puts straight into `found`, beside `dir`: then findings.json there names the
 * group, and its files move to the group's folder, for sessions.mjs too (LAN-759).
 */
function placeOnlyGroup(dir) {
  const found = join(dir, '..', 'found');
  let group = null;
  try { group = JSON.parse(readFileSync(join(found, 'findings.json'), 'utf8'))?.group; } catch { /* more than one group, or none */ }
  if (typeof group === 'string' && Object.hasOwn(GROUPS, group) && !existsSync(join(dir, group))) renameSync(found, join(dir, group));
}

async function main([step, dir, ...rest]) {
  if (step !== 'file' || !dir) throw new Error('usage: node scripts/app-agents/findings.mjs file <dir> [--dry-run]');
  placeOnlyGroup(dir);
  const dry = rest.includes('--dry-run');
  const door = dry ? dryDoor() : issuesDoor({ workflow: 'app-agents.yml', as: 'Claude (agents that use the app)' });
  const { GITHUB_SERVER_URL: at, GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: id, GITHUB_STEP_SUMMARY: summary } = process.env;
  const run = id ? `${at}/${repo}/actions/runs/${id}` : '';
  const groups = Object.keys(GROUPS).filter((g) => existsSync(join(dir, g, 'findings.json')));
  const open = await door.list({ open: true, limit: 2000 });
  const lines = [], became = {};
  for (const group of groups) {
    const folder = join(dir, group);
    let raw = null;
    try { raw = JSON.parse(readFileSync(join(folder, 'findings.json'), 'utf8')); } catch { /* said below */ }
    if (!raw) { lines.push(`${GROUPS[group].name}: findings.json could not be read.`); continue; }
    const recent = await door.list({ label: groupLabel(group), since: new Date(Date.now() - WEEK_MS).toISOString(), limit: 100 });
    const { filed, said, issues } = await fileGroup({ group, dir: folder, raw, door, open, room: roomOf(group, recent), run });
    became[group] = issues;
    const ran = Array.isArray(raw.ran) ? raw.ran : [];
    const done = ran.filter((r) => r?.ended === 'done').length;
    // A problem maker's goal is to play its situation, whatever the app then does.
    const reached = group === 'problem-makers' ? 'played' : 'reached the goal';
    lines.push(`${GROUPS[group].name}: ${ran.length ? `${done} of ${ran.length} ${reached}, ` : ''}${filed.length} filed${filed.length ? ` (${filed.join(', ')})` : ''}.`, ...said.map((s) => `- ${s}`));
  }
  if (!groups.length) lines.push(`No group left findings in ${readdirSync(dir).length} folders.`);
  if (!dry) writeFileSync(join(dir, FILED_FILE), JSON.stringify(became));
  console.log(lines.join('\n'));
  if (summary) appendFileSync(summary, `${lines.join('\n')}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
