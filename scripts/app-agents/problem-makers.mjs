#!/usr/bin/env node
// The problem makers (docs/app-agents.md, group 4): agents invent hard situations that a real team could meet (a full
// phone, a wrong date, the app closed while recording, weeks offline) and look for work that can be lost, or for words
// that say work is safe when it is not.
//
//   node scripts/app-agents/problem-makers.mjs <out> [--count n] [--situations file.json] [--keep]
//
// 1. Code picks the week's areas; one planner session reads the code and what is known, and makes the situations.
// 2. One maker session for each situation writes one test in a copy of the repository that is thrown away
//    (problem-makers-room.mjs) and plays the situation against the real code.
// 3. Code, not Claude, takes the proof: the test alone, in a clean copy, twice, with the same failure on a check about
//    work or words, while the same steps without the trouble pass (problem-makers-model.mjs proofOf).
// 4. A fresh session, the judge, tries to show that it is wrong. What stands becomes a finding, at most MAX_FINDINGS.
//
// <out>: findings.json; tests/ and pictures/ of the findings; holds.json and holds/, what the app does right; tried.json,
// every situation and how it ended, with the tests of the rest in other/. All of it is public, and so is the log, which
// says only counts and names of steps.
//
// APP_AGENTS_SMALL=1 does one situation in 15 minutes or less, to prove the chain. The planner leaves out what is known:
// APP_AGENTS_OPEN_ISSUES names a text file of the open issues' titles, and APP_AGENTS_EARLIER a folder with the outputs
// of earlier runs (each run's tried.json, at any depth of two folders).
// `--situations` skips the planner; `--keep` keeps the copies. Needs Linux with root or sudo (canClose).
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sumRecords } from '../claude-usage.mjs';
import { areasOf, boxesOf, chosen, jsonOf, judged, levelOfFile, LEVELS, pictureHtml, proofOf, recordOfTry, runShows, SITUATIONS, situationsOf, testFileProblems, testPath, themeOf, touchesHidden, wordProblems } from './problem-makers-model.mjs';
import { MAX_FINDINGS } from './groups.mjs';
import { judgePrompt, makerPrompt, plannerPrompt, wordsPrompt } from './problem-makers-prompts.mjs';
import { canClose, changedFiles, filesOf, makeCopy, makeWork, openDoor, plainText, removeTree, REPO, runTest, stackHere, turns } from './problem-makers-room.mjs';
import { atMost, claudeSession } from './session.mjs';

const AGENT = 'app agents: problem makers';
/** Minutes: of each session, and until when a new maker or judge may still start. The whole stays under 90. */
const FULL = { planner: 15, maker: 20, judge: 12, words: 3, makersUntil: 45, judgesUntil: 72, together: 3 };
const SMALL = { planner: 4, maker: 6, judge: 4, words: 2, makersUntil: 6, judgesUntil: 12, together: 1 };

const read = (path) => readFileSync(path, 'utf8');
const saveJson = (path, v) => writeFileSync(path, `${JSON.stringify(v, null, 2)}\n`);
const oneLine = (s, max = 300) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Writes what is known into `dir`: the titles of the tests and of the decisions, and the lists the job was given. */
export function writeKnown(dir, repo = REPO, env = process.env) {
  mkdirSync(dir, { recursive: true });
  const files = (d, end) => readdirSync(join(repo, d)).filter((f) => f.endsWith(end) && !touchesHidden(f)).sort().map((f) => `${d}/${f}`);
  const titles = (f) => [...read(join(repo, f)).matchAll(/^\s*(?:describe|it|test)(?:\.each\([^\n]*?\))?\(\s*(['"`])(.+?)\1\s*,/gm)].map((m) => `  - ${m[2]}`).filter((l) => !touchesHidden(l));
  const tests = ['packages/core/test', 'packages/sync/test', 'apps/mobile/test', 'e2e/ui'].flatMap((d) => [...files(d, '.test.ts'), ...files(d, '.spec.ts')]);
  writeFileSync(join(dir, 'tests.txt'), [...tests.map((f) => [f, ...titles(f)].join('\n')),
    ...files('scripts/fleet/scenarios', '.ts').map((f) => `${f}\n  - ${/summary: '((?:[^'\\]|\\.)+)'/.exec(read(join(repo, f)))?.[1] ?? 'helpers'}`)].join('\n'));
  writeFileSync(join(dir, 'decisions.txt'), files('docs/decisions', '.md').map((f) => `${f}: ${/^#\s+(.+)$/m.exec(read(join(repo, f)))?.[1] ?? ''}`).join('\n'));
  if (env.APP_AGENTS_OPEN_ISSUES && existsSync(env.APP_AGENTS_OPEN_ISSUES)) copyFileSync(env.APP_AGENTS_OPEN_ISSUES, join(dir, 'open-issues.txt'));
  const tried = triedBefore(env.APP_AGENTS_EARLIER);
  if (tried.length) writeFileSync(join(dir, 'tried.txt'), tried.join('\n'));
}

/** The situations of the earlier runs whose outputs are in `dir`, one line each: how it ended, and what was tried. */
export function triedBefore(dir) {
  const under = (d) => { try { return readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => join(d, e.name)); } catch { return []; } };
  const lines = dir ? [dir, ...under(dir), ...under(dir).flatMap(under)].flatMap((d) => {
    try { return JSON.parse(plainText(join(d, 'tried.json')) ?? '[]').map((t) => oneLine(`- ${t?.ended}: ${t?.situation?.name}. ${t?.situation?.wrong}`, 500)); } catch { return []; }
  }) : [];
  return [...new Set(lines)].filter((l) => !touchesHidden(l));
}

/** A picture of a page, as a JPEG that is clear on a phone. */
export async function photograph(html, file) {
  const { chromium } = createRequire(import.meta.url)('playwright');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 780, height: 400 }, deviceScaleFactor: 1.5 });
    await page.setContent(html, { waitUntil: 'load' });
    await page.screenshot({ path: file, type: 'jpeg', quality: 82, fullPage: true });
  } finally {
    await browser.close();
  }
  if (statSync(file).size > 1_000_000) throw new Error('the picture is over 1 MB');
}

export async function problemMakers({ out, run = claudeSession, log = console.log, now = new Date(), small = Boolean(process.env.APP_AGENTS_SMALL), count = small ? 1 : SITUATIONS, given = null, keep = false, browser = true }) {
  const time = small ? SMALL : FULL, started = Date.now(), minutes = () => (Date.now() - started) / 60_000;
  mkdirSync(out, { recursive: true });
  for (const f of ['findings.json', 'holds.json', 'tried.json', 'tests', 'holds', 'other', 'pictures']) rmSync(join(out, f), { recursive: true, force: true });
  const work = makeWork(), used = [];
  const known = join(work, 'known');
  const session = async (o) => { const r = await run({ agent: AGENT, log, ...o }); if (r.used) used.push(r.used); return r; };
  // Reading only, and only the copy it works in and what is known.
  const reads = (...dirs) => dirs.flatMap((d) => ['Read', 'Glob', 'Grep'].map((t) => `${t}(/${d}/**)`));
  let door = null, stack = null;
  try {
    // ---- 1. the situations
    const base = makeCopy(join(work, 'base'));
    writeKnown(known);
    stack = await stackHere(work);
    let situations = given, theme = null;
    if (!situations) {
      const areas = areasOf(now).slice(0, small ? 1 : undefined);
      log(`areas: ${areas.map((a) => a.key).join(', ')}; browser tests: ${stack ? 'yes' : 'no'}`);
      const r = await session({ label: 'planner', model: 'opus', effort: small ? 'low' : 'medium', minutes: time.planner, cwd: base, addDirs: [known], tools: reads(base, known), prompt: plannerPrompt({ areas, count, ui: !!stack, known }) });
      const plan = jsonOf(r.text);
      situations = situationsOf(plan, { max: count, ui: !!stack });
      theme = themeOf(plan);
    }
    log(`situations: ${situations.length}`);
    if (!situations.length) throw new Error('the planner gave no situation');

    // ---- 2. the makers
    const tries = situations.map((s) => ({ s, copy: join(work, `maker-${s.n}`), end: 'not started', why: '', answer: {}, turns: 0, minutes: 0 }));
    const turn = turns(2);
    door = await openDoor({ makers: tries.map(({ s, copy }) => ({ n: s.n, copy })), work, stack, turn });
    const command = `node ${join(work, 'tools/problem-makers-try.mjs')}`;
    await atMost(time.together, tries.map((t) => async () => {
      if (minutes() > time.makersUntil) { t.why = 'There was no time left.'; return; }
      const { s, copy } = t;
      makeCopy(copy);
      const before = filesOf(copy);
      const mine = Object.keys(LEVELS).filter((l) => stack || l !== 'ui').map((l) => testPath(l, s.n));
      const r = await session({
        label: `maker ${s.n}`, model: 'sonnet', effort: small ? 'medium' : 'high', minutes: time.maker, cwd: copy,
        // One file to write, one command to run it: Claude Code refuses everything else (dontAsk).
        tools: [...reads(copy), ...mine.flatMap((f) => [`Write(/${copy}/${f})`, `Edit(/${copy}/${f})`]), `Bash(${command}:*)`],
        env: { PROBLEM_DOOR: door.of(s.n), BASH_DEFAULT_TIMEOUT_MS: '600000', BASH_MAX_TIMEOUT_MS: '600000' },
        prompt: makerPrompt({ situation: s, command, ui: !!stack, minutes: time.maker })
      });
      Object.assign(t, { turns: r.turns, minutes: r.minutes, answer: jsonOf(r.text) ?? {}, end: r.ok || r.timedOut ? 'tried' : 'failed', why: r.timedOut ? 'Its time ran out.' : '' });
      // Whatever Claude Code was allowed: a copy with another change is no evidence.
      const changed = changedFiles(before, filesOf(copy));
      const wrote = mine.filter((f) => changed.includes(f));
      if (changed.some((f) => !mine.includes(f))) Object.assign(t, { end: 'dropped', why: 'It changed other files than its test.' });
      else if (wrote.length === 1) t.file = wrote[0];
      else if (t.end === 'tried') Object.assign(t, { end: 'could not try', why: t.why || oneLine(t.answer.happened) || 'It left no test.' });
      if (t.file) { t.text = plainText(join(copy, t.file)); t.lacks = testFileProblems(t.text); }
      if (!keep) removeTree(copy);
      log(`maker ${s.n}: ${t.end}, ${t.answer.answer ?? 'no answer'}, ${door.runs(s.n)} runs, ${r.minutes} minutes`);
    }));

    // ---- 3. the proof
    await Promise.all(tries.filter((t) => t.end !== 'dropped' && t.file).map(async (t) => {
      const said = t.answer.answer;
      if (t.lacks.length) return Object.assign(t, { end: 'could not try', why: t.lacks[0] });
      if (said === 'could not try') return Object.assign(t, { end: 'could not try', why: oneLine(t.answer.happened) });
      t.clean = makeCopy(join(work, `clean-${t.s.n}`));
      writeFileSync(join(t.clean, t.file), t.text);
      const runs = [await turn(() => runTest({ copy: t.clean, file: t.file, work, stack }))];
      const shows = runShows(runs[0], t.file);
      if (shows.shows === 'holds') return Object.assign(t, said === 'breaks' ? { end: 'not proven', why: 'The test passes in a clean copy.' } : { end: 'holds', why: oneLine(t.answer.happened, 900) });
      if (shows.shows === 'fails') runs.push(await turn(() => runTest({ copy: t.clean, file: t.file, work, stack })));
      const proof = proofOf(runs, t.file);
      if (!proof.proven || said === 'holds') return Object.assign(t, { end: 'not proven', why: proof.why || 'The maker says that it holds, but the test fails.' });
      Object.assign(t, { end: 'breaks', proof, shot: proof.picture ? join(runs[1].results, proof.picture.replace(/^\/mnt\/(?:app\/e2e|out)\//, '')) : null });
    }));
    log(`proof: ${tries.filter((t) => t.end === 'breaks').length} break, ${tries.filter((t) => t.end === 'holds').length} hold, ${tries.filter((t) => t.end === 'not proven').length} not proven`);

    // ---- 4. the judge
    const judge = (t, failure) => session({ label: `judge ${t.s.n}`, model: 'opus', effort: small ? 'low' : 'medium', minutes: time.judge, cwd: t.clean, addDirs: [known], tools: reads(t.clean, known), prompt: judgePrompt({ situation: t.s, answer: t.answer, file: t.file, failure, known }) });
    const found = [];
    // Lost work first, then as the planner ordered them. No more looks once enough findings stand: they would not go out.
    const lost = (t) => t.proof.failure.first.includes('WORK LOST');
    await atMost(MAX_FINDINGS, tries.filter((t) => t.end === 'breaks').sort((a, b) => Number(lost(b)) - Number(lost(a))).map((t) => async () => {
      if (found.length >= MAX_FINDINGS) { t.why = 'No second look: enough findings stand this week.'; return; }
      if (minutes() > time.judgesUntil) { t.why = 'There was no time left for the second look.'; return; }
      const { finding, why } = judged(jsonOf((await judge(t, t.proof.failure)).text));
      t.why = why;
      if (!finding) { t.end = 'breaks, but not real'; return; }
      for (let i = 0; i < 2 && wordProblems(finding).length; i++) {
        const mended = jsonOf((await session({ label: `words ${t.s.n}`, model: 'sonnet', effort: 'low', minutes: time.words, cwd: known, tools: [], prompt: wordsPrompt(finding, wordProblems(finding)) })).text);
        const next = { ...finding, ...Object.fromEntries(['title', 'problem', 'change'].filter((k) => typeof mended?.[k] === 'string' && mended[k].trim()).map((k) => [k, mended[k].trim()])), boxes: boxesOf(mended?.boxes) ?? finding.boxes };
        if (!touchesHidden(next) && wordProblems(next).length < wordProblems(finding).length) Object.assign(finding, next);
      }
      t.end = 'found';
      found.push({ ...finding, lost: lost(t), t });
    }));
    if (small && !tries.some((t) => t.end === 'breaks' || t.end === 'found' || t.end === 'breaks, but not real') && tries.some((t) => t.clean)) {
      // The small run proves the chain, so the second look and the picture are tried although nothing broke.
      const r = await judge(tries.find((t) => t.clean), { first: '(It does not fail: nothing broke in this small run, and this only tries the second look.)' });
      log(`second look, tried on a test that does not fail: ${jsonOf(r.text)?.real === false ? 'says not real' : 'no clear answer'}`);
      if (browser) await photograph(pictureHtml('A try', [{ text: 'One' }, { text: 'Two', broken: true }]), join(work, 'try.jpg')).then(() => log('picture: works'), () => log('picture: does not work'));
    }

    // ---- 5. what goes out
    const findings = [];
    for (const f of chosen(found)) {
      const { t } = f, end = LEVELS[levelOfFile(t.file)].end, test = `tests/${t.s.slug}${end}`, picture = `pictures/${t.s.slug}.jpg`;
      mkdirSync(join(out, 'tests'), { recursive: true });
      mkdirSync(join(out, 'pictures'), { recursive: true });
      writeFileSync(join(out, test), t.text);
      const shot = t.shot && existsSync(t.shot) ? `<body style="margin:0"><img style="display:block;margin:auto" src="data:image/png;base64,${readFileSync(t.shot).toString('base64')}">` : null;
      const html = shot ?? (f.boxes ? pictureHtml(f.title, f.boxes) : null);
      if (html && browser) await photograph(html, join(out, picture)).catch((e) => { log(`picture ${t.s.n}: ${oneLine(e.message, 120)}`); rmSync(join(out, picture), { force: true }); });
      const to = t.file.replace(/problem\d+/, t.s.slug.replace(/^\d+-/, ''));
      findings.push({ title: f.title, problem: f.problem, change: f.change, priority: f.priority, seen: 1, steps: f.steps,
        // The filing keeps 2000 characters of it (findings.mjs).
        shows: `${f.shows} The test failed twice, the same way, in clean copies of the code, and the same steps without the trouble passed: "${oneLine(t.proof.failure.first, 350)}" How this can happen to a real team: ${oneLine(t.s.possible)}${f.perYear ? ` Claude guesses that it happens about ${f.perYear} times a year to 1,000 phones.` : ''}`,
        pictures: existsSync(join(out, picture)) ? [picture] : [],
        proof: { kind: 'test', file: test, command: end === '.spec.ts' ? `Save it as ${to}, then: npm run test:ui:web -- ${to}` : `Save it as ${to}, then: npx vitest run ${to}` } });
    }
    const holds = tries.filter((t) => t.end === 'holds').map((t) => {
      const test = `holds/${t.s.slug}${LEVELS[levelOfFile(t.file)].end}`;
      mkdirSync(join(out, 'holds'), { recursive: true });
      writeFileSync(join(out, test), t.text);
      return { situation: t.s.name, area: t.s.area, who: t.s.who, wrong: t.s.wrong, possible: t.s.possible, appDoes: t.why, notPlayed: oneLine(t.answer.notPlayed, 900), test };
    });
    for (const t of tries.filter((t) => t.text && t.end !== 'found' && t.end !== 'holds' && !touchesHidden(t.text))) {
      mkdirSync(join(out, 'other'), { recursive: true });
      writeFileSync(join(out, 'other', `${t.s.slug}${LEVELS[levelOfFile(t.file)].end}`), t.text);
    }
    const shown = (t) => !touchesHidden([t.why, t.answer]);
    saveJson(join(out, 'holds.json'), holds.filter((h) => !touchesHidden(h)));
    saveJson(join(out, 'tried.json'), tries.filter(shown).map((t) => ({ situation: t.s, ended: t.end, why: t.why, answer: t.answer, runs: door.runs(t.s.n), minutes: t.minutes })));
    saveJson(join(out, 'findings.json'), { group: 'problem-makers', situation: theme, ran: tries.map((t) => {
      const i = findings.findIndex((f) => f.proof.file.startsWith(`tests/${t.s.slug}.`));
      return recordOfTry(t, i >= 0 ? i : null, findings[i]?.pictures[0] ?? null);
    }), findings });
    const sum = sumRecords(used);
    log(`findings: ${findings.length} of ${found.length}; ${Math.round(minutes())} minutes; $${(sum?.usd ?? 0).toFixed(2)} at list price in ${used.length} sessions`);
    return { findings, holds, tries, usd: sum?.usd ?? null, worked: tries.some((t) => t.end !== 'failed' && t.end !== 'not started') };
  } finally {
    door?.close();
    stack?.close();
    if (keep) log('the copies stay'); else removeTree(work);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [dir, ...rest] = process.argv.slice(2);
  const value = (name) => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : null; };
  if (!dir || dir.startsWith('--')) { console.error('usage: node scripts/app-agents/problem-makers.mjs <out-dir> [--count n] [--situations file.json] [--keep]'); process.exit(2); }
  if (!canClose()) { console.error('The tests that Claude writes run in a closed room, which needs Linux with root, or sudo without a password.'); process.exit(1); }
  const file = value('--situations');
  try {
    const r = await problemMakers({ out: resolve(dir), keep: rest.includes('--keep'), ...(value('--count') ? { count: Math.max(1, Number(value('--count')) || 1) } : {}),
      ...(file ? { given: situationsOf(JSON.parse(read(file)), { ui: true }) } : {}) });
    process.exit(r.worked ? 0 : 1);
  } catch (e) {
    console.error(`The problem makers stopped: ${oneLine(e.message)}`);
    process.exit(1);
  }
}
