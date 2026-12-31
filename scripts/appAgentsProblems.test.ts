import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
// @ts-expect-error plain JS, run by the job without a build
import * as model from './app-agents/problem-makers-model.mjs';
// @ts-expect-error plain JS, run by the job without a build
import * as prompts from './app-agents/problem-makers-prompts.mjs';
// @ts-expect-error plain JS, run by the job without a build
import * as room from './app-agents/problem-makers-room.mjs';
// @ts-expect-error plain JS, run by the job without a build
import { problemMakers, triedBefore } from './app-agents/problem-makers.mjs';

/**
 * The problem makers (scripts/app-agents/problem-makers.mjs): what code decides, never Claude. Which areas a week
 * looks at, when a failing test proves that work is lost, that a test Claude wrote can change nothing on this machine,
 * and what goes out. The room's tests need Linux with root or sudo, as CI has.
 */
const { AREAS, areasOf, boxesOf, chosen, jsonOf, judged, levelOfFile, pictureHtml, proofOf, recordOfTry, rowsOf, runShows, sameFailure, situationsOf, slugOf, tellMaker, testFileProblems, testPath, themeOf, wordProblems } = model;
const FILE = testPath('sync', 1);

const situation = (over = {}) => ({ name: 'The phone is full at the last write', area: 'full-phone', who: 'A translator in a village', goal: 'Record one verse', does: 'Records a verse', wrong: 'No room at the last write',
  possible: 'Family videos fill the phone', mustStayTrue: 'The verse is on a list', suspect: 'x.ts', where: ['a.ts'], startFrom: ['b.test.ts'], level: 'sync', ...over });

/** A vitest report with one control and one situation; `fails` is the situation's failure message, or none. */
const report = (fails: string | null, { control = true, title = 'SITUATION: it stops' } = {}) => ({ report: { testResults: [{ assertionResults: [
  { title: 'CONTROL: it goes on', status: control ? 'passed' : 'failed', failureMessages: control ? [] : ['AssertionError: WORK LOST: x\n  at /mnt/app/packages/sync/test/problem1.test.ts:9:1'] },
  { title, status: fails ? 'failed' : 'passed', failureMessages: fails ? [fails] : [] }
] }] }, output: '', timedOut: false });
const lost = (id = 'c0a8f7de-1111-4222-8333-444455556666', line = 20) => `AssertionError: WORK LOST: take ${id} is gone: expected 0 to be 1\n    at /mnt/app/packages/sync/test/problem1.test.ts:${line}:5`;

describe('the areas of a week', () => {
  it('are four, the same all week, and all of them come by before one comes back', () => {
    const monday = new Date('2027-01-04T00:00:00Z');
    const week = (n: number, day = 0) => areasOf(new Date(monday.getTime() + (n * 7 + day) * 86_400_000)).map((a: { key: string }) => a.key);
    expect(week(0)).toHaveLength(4);
    expect(week(0, 6)).toEqual(week(0));
    expect(week(1)).not.toEqual(week(0));
    const all = Array.from({ length: AREAS.length / 4 }, (_, n) => week(n)).flat();
    expect(new Set(all).size).toBe(AREAS.length);
    expect(week(-1, 6)).not.toEqual(week(0));
  });

  it('name each area once', () => { expect(new Set(AREAS.map((a: { key: string }) => a.key)).size).toBe(AREAS.length); });
});

describe('what a session answers', () => {
  it('is its last JSON object, in a block or bare', () => {
    expect(jsonOf('first\n```json\n{"a":1}\n```\nthen\n```json\n{"a":2}\n```')).toEqual({ a: 2 });
    expect(jsonOf('so {not json} and {"answer":"holds","x":{"y":1}}')).toEqual({ answer: 'holds', x: { y: 1 } });
    for (const none of ['', null, 'no', '[1]', '{']) expect(jsonOf(none)).toBeNull();
  });

  it('gives only whole situations that could happen to a real team, and never one about the hidden look', () => {
    const got = situationsOf({ situations: [situation(), situation({ possible: '' }), situation({ wrong: null }), situation({ does: 'Opens the calculator' }), situation({ level: 'ui' }), situation({ level: '__proto__' })] });
    expect(got.map((s: { n: number; level: string }) => [s.n, s.level])).toEqual([[1, 'sync'], [2, 'app'], [3, 'app']]);
    expect(got[0].slug).toBe('1-the-phone-is-full-at-the-last-write');
    expect(situationsOf({ situations: [situation({ level: 'ui' })] }, { ui: true })[0].level).toBe('ui');
    expect(situationsOf({ situations: Array.from({ length: 9 }, () => situation()) }, { max: 6 })).toHaveLength(6);
    expect(situationsOf(null)).toEqual([]);
  });

  it('names files after whole words, and keeps the week\'s theme short', () => {
    expect(slugOf('All uploaded, while another language\'s take waits in the journal', 2)).toBe('2-all-uploaded-while-another-languages-take-waits-in');
    expect(slugOf('!!', 3)).toBe('3-situation');
    expect(themeOf({ theme: 'x'.repeat(700) })).toHaveLength(600);
    expect(themeOf({ theme: 'The calculator' })).toBeNull();
    expect(themeOf(null)).toBeNull();
  });

  it('names a maker\'s file by code alone', () => {
    expect(levelOfFile('apps/mobile/test/problem12.test.ts')).toBe('app');
    for (const f of ['apps/mobile/test/problem.test.ts', 'apps/mobile/test/problem1xtest.ts', 'apps/mobile/src/problem1.test.ts', 'e2e/ui/problem1.test.ts']) expect(levelOfFile(f)).toBeNull();
  });
});

describe('the form of a maker\'s test', () => {
  const good = `it('CONTROL: a', () => {});\nit('SITUATION: b', () => { expect(1, 'WORK LOST: c').toBe(1); });`;
  it('has a control, one situation and a check that says what is lost', () => {
    expect(testFileProblems(good)).toEqual([]);
    expect(testFileProblems('')).toHaveLength(1);
    expect(testFileProblems(good.replace('CONTROL', 'Control'))[0]).toMatch(/CONTROL/);
    expect(testFileProblems(`${good}\n${good}`)[0]).toMatch(/exactly one/);
    expect(testFileProblems(good.replace('WORK LOST', 'lost'))[0]).toMatch(/WORK LOST/);
    expect(testFileProblems(`${good}\nit.fails('x', () => {});`)[0]).toMatch(/skip/);
    expect(testFileProblems(`${good}\n// ${'x'.repeat(30_000)}`)[0]).toMatch(/characters/);
    expect(testFileProblems(`${good}\n// the notepad`)[0]).toMatch(/leaves alone/);
  });
});

describe('the proof that work is lost', () => {
  it('is two runs that fail on the same check, whatever ids they made', () => {
    const p = proofOf([report(lost()), report(lost('d1b9a8ef-2222-4333-8444-555566667777'))], FILE);
    expect(p).toMatchObject({ proven: true, failure: { line: 20 } });
    expect(proofOf([report(lost()), report(lost(undefined, 31))], FILE)).toMatchObject({ proven: false, why: 'The two runs fail in different ways.' });
    expect(proofOf([report(lost()), report(null)], FILE)).toMatchObject({ proven: false, why: 'The test passes in a clean copy.' });
    expect(proofOf([report(lost())], FILE).proven).toBe(false);
    expect(sameFailure(null, null)).toBe(false);
  });

  it('is never a crash, a time that ran out, a set-up that is wrong or a fake with a part missing', () => {
    const at = '\n    at /mnt/app/packages/sync/test/problem1.test.ts:20:5';
    const no = (run: unknown) => expect(runShows(run, FILE).shows, JSON.stringify(run)).toBeNull();
    no(report(`TypeError: Cannot read properties of undefined (reading 'x')${at}`));
    no(report(`Error: Test timed out in 30000ms.${at}`));
    no(report(`AssertionError: expected 1 to be 2${at}`));
    no(report(`Error: WORK LOST: thrown by hand${at}`));
    no(report(lost(), { control: false }));
    no(report(lost(), { title: 'it stops' }));
    no({ ...report(lost()), output: 'Error: [vitest] No "File" export is defined on the "expo-file-system" mock.' });
    no({ ...report(lost()), timedOut: true });
    no({ report: null, output: '', timedOut: false });
    no({ report: { testResults: [{ assertionResults: [], message: 'Failed to load' }] }, output: '', timedOut: false });
    expect(runShows(report(null), FILE).shows).toBe('holds');
    expect(tellMaker(report(lost()), FILE)).toMatch(/counts as "breaks"/);
  });

  it('reads a browser test\'s report, with its picture', () => {
    const ui = testPath('ui', 1);
    const spec = (title: string, errors: { message: string; location?: { line: number } }[]) => ({ title, ok: !errors.length, tests: [{ results: [{ status: errors.length ? 'failed' : 'passed', errors, attachments: errors.length ? [{ contentType: 'image/png', path: '/mnt/out/results/a.png' }] : [] }] }] });
    const run = (message: string) => ({ report: { suites: [{ suites: [{ specs: [spec('CONTROL: a', []), spec('SITUATION: b', [{ message, location: { line: 7 } }])] }] }] }, output: '', timedOut: false });
    const words = '\u001b[31mError: UNTRUE WORDS: it says Sent\n\nexpect(locator).toBeHidden() failed';
    expect(proofOf([run(words), run(words)], ui)).toMatchObject({ proven: true, picture: '/mnt/out/results/a.png', failure: { line: 7 } });
    expect(runShows(run('Error: locator.click: Timeout 20000ms exceeded.'), ui).shows).toBeNull();
  });
});

const answer = (over = {}) => ({ real: true, why: 'Read x.ts:1.', cause: 'x.ts:save', title: 'Translators lose a verse when the phone is full', problem: 'A translator records a verse on a full phone. The verse is gone after the next start.',
  shows: 'x.ts:10 drops it.', change: 'Keep the verse on the list until the save ends.', perYear: 40, priority: 1, steps: ['Record'], boxes: [{ text: 'A translator records a verse' }, { text: 'The verse is gone', broken: true }], ...over });

describe('the second look', () => {
  it('lets through only what is real and whole', () => {
    expect(judged(answer()).finding).toMatchObject({ priority: 1, cause: 'x.ts:save' });
    expect(judged(answer({ real: false }))).toEqual({ finding: null, why: 'Read x.ts:1.' });
    expect(judged(answer({ steps: [] })).finding).toBeNull();
    expect(judged(answer({ shows: 'The disguise' })).finding).toBeNull();
    expect(judged(null).finding).toBeNull();
    expect(judged(answer({ priority: 9 })).finding.priority).toBe(2);
    expect(wordProblems(judged(answer()).finding)).toEqual([]);
    expect(wordProblems(judged(answer({ title: 'saveTake() fails' })).finding).length).toBeGreaterThan(0);
  });

  it('sends the worst three, lost work first, one for each cause', () => {
    const f = (cause: string, priority: number, isLost: boolean) => ({ cause, priority, lost: isLost });
    const got = chosen([f('a', 3, true), f('b', 2, false), f('c', 2, true), f('C', 4, true), f('d', 1, false), f('', 4, true)]);
    expect(got.map((g: { cause: string }) => g.cause)).toEqual(['d', 'c', 'b']);
    expect(chosen([{ ...f('a', 2, true), perYear: 3 }, { ...f('b', 2, true), perYear: 200 }]).map((g: { cause: string }) => g.cause)).toEqual(['b', 'a']);
  });

  it('draws two to six steps, the broken one in red, and no page code from Claude\'s words', () => {
    expect(boxesOf([{ text: 'one' }])).toBeNull();
    expect(boxesOf([{ text: 'one' }, { text: 'two' }]).map((b: { broken: boolean }) => b.broken)).toEqual([false, true]);
    expect(rowsOf([1, 2, 3, 4]).map((r: number[]) => r.length)).toEqual([2, 2]);
    expect(rowsOf([1, 2, 3, 4, 5]).map((r: number[]) => r.length)).toEqual([3, 2]);
    const html = pictureHtml('<img src=x>', [{ text: 'a & b', broken: false }, { text: '<script>', broken: true }]);
    expect(html).not.toMatch(/<script>|<img/);
    expect(html).toContain('a &amp; b');
    expect(html.match(/class="box broken"/g)).toHaveLength(1);
  });
});

describe('the record of a session on the ops dashboard', () => {
  const s = { who: 'A translator', goal: 'Record a verse', slug: '1-a' };
  const t = (end: string, did?: string) => recordOfTry({ s, end, turns: 9, minutes: 3, answer: { did } });
  it('says done when the work was safe, stopped when it was lost, failed when nobody knows', () => {
    expect(['holds', 'breaks, but not real', 'found', 'breaks', 'not proven', 'could not try', 'dropped', 'failed', 'not started'].map((e) => t(e).ended))
      .toEqual(['done', 'done', 'stopped', 'stopped', 'failed', 'failed', 'failed', 'failed', 'failed']);
  });
  it('takes the maker\'s words only when they keep the standard and code agrees with the end', () => {
    expect(t('holds', 'The phone turned off during a save. The app kept both parts.').did).toMatch(/both parts/);
    expect(t('holds', 'The app called saveTake().').did).toBe('The agent played this in a test. The app kept the work.');
    expect(t('holds', 'I closed the app. The app kept both parts.').did).toMatch(/^The agent/);
    expect(t('not proven', 'The app lost the verse.').did).toMatch(/no clear answer|not get a clear answer/);
    expect(t('breaks, but not real', 'The app lost the verse.').did).toMatch(/second look/);
    expect(recordOfTry({ s, end: 'found', turns: 1, minutes: 1, answer: {} }, 0, 'pictures/1-a.jpg')).toMatchObject({ finding: 0, picture: 'pictures/1-a.jpg' });
  });
});

describe('the words of the sessions', () => {
  it('ask for what the code reads', () => {
    const s = situationsOf({ situations: [situation()] })[0];
    const maker = prompts.makerPrompt({ situation: s, command: 'node try.mjs', ui: false, minutes: 20 });
    expect(maker).toContain(testPath('sync', 1));
    expect(maker).not.toContain('e2e/ui');
    for (const w of ['CONTROL: ', 'SITUATION: ', 'WORK LOST: ', 'UNTRUE WORDS: ', s.possible]) expect(maker).toContain(w);
    const planner = prompts.plannerPrompt({ areas: areasOf(new Date()), count: 6, ui: true, known: '/k' });
    for (const k of Object.keys(situation())) expect(planner).toContain(`"${k}"`);
    const judge = prompts.judgePrompt({ situation: s, answer: {}, file: FILE, failure: { first: 'x' }, known: '/k' });
    for (const k of Object.keys(answer())) expect(judge).toContain(`"${k}"`);
  });
});

const closes: boolean = room.canClose();
const work: string | null = closes ? room.makeWork() : null;
afterAll(() => { if (work) room.removeTree(work); });

describe.skipIf(!closes)('the closed room', { timeout: 120_000 }, () => {
  it('lets a test change neither the packages nor the copy, and reach no network', async () => {
    const copy = room.makeCopy(join(work!, 'copy')), before = room.filesOf(copy);
    const mark = join(room.REPO, 'node_modules', 'problem-makers-mark');
    const r = await room.inRoom({ copy, out: mkdtempSync(join(work!, 'o-')), tools: join(work!, 'tools'), command: ['sh', '-c',
      'id -u; for f in node_modules/problem-makers-mark node_modules/vitest/package.json apps/mobile/node_modules/x packages/x package.json /etc/x; do (echo x >> $f) 2>/dev/null && echo "changed $f"; done; '
      + 'rm -rf node_modules/vitest 2>/dev/null; ls node_modules/vitest/package.json; node -e "fetch(\'http://1.1.1.1\').then(() => console.log(\'network\'), () => console.log(\'no network\'))"'] });
    expect(r.output.trim().split('\n')).toEqual(['65534', 'node_modules/vitest/package.json', 'no network']);
    expect(existsSync(mark)).toBe(false);
    expect(room.changedFiles(before, room.filesOf(copy))).toEqual([]);
    expect(existsSync(join(copy, '.git'))).toBe(false);
  });

  it('takes the whole way from situations to findings, and drops a maker that changed other files', async () => {
    const runs = mkdtempSync(join(tmpdir(), 'problem-makers-out-')), out = join(runs, 'one');
    const file = (n: number, body: string) => ({ path: testPath('sync', n), text: `// A try.\nimport { MemoryStore } from '../src/index';\nconst kept = async (n: number) => { const s = new MemoryStore(); if (n) await s.setMeta('take', 'x'); return (await s.meta('take')) ? 1 : 0; };\n`
      + `it('CONTROL: it goes on', async () => { expect(await kept(1), 'WORK LOST: the take is gone').toBe(1); });\nit('SITUATION: it stops', async () => { ${body} });\n` });
    const asked: string[] = [];
    // The sessions' part, by hand: each maker writes what Claude would.
    const run = async (o: { label: string; cwd: string; tools: string[]; env?: Record<string, string> }) => {
      asked.push(o.label);
      const [who, no] = o.label.split(' '), n = Number(no);
      let text = '';
      if (who === 'planner') text = JSON.stringify({ theme: 'Phones that stop.', situations: [situation(), situation({ name: 'It holds' }), situation({ name: 'It changes the app' })] });
      if (who === 'maker') {
        expect(o.tools.filter((t) => t.startsWith('Bash('))).toHaveLength(1);
        expect(o.tools.filter((t) => /^(?:Write|Edit)\(/.test(t)).every((t) => /\/problem\d+\.(?:test|spec)\.ts\)$/.test(t))).toBe(true);
        const f = file(n, n === 2 ? `expect(await kept(1), 'WORK LOST: the take is gone').toBe(1);` : `expect(await kept(0), 'WORK LOST: the take is gone').toBe(1);`);
        writeFileSync(join(o.cwd, f.path), f.text);
        if (n === 3) writeFileSync(join(o.cwd, 'packages/sync/src/index.ts'), '');
        const said = await (await fetch(o.env!['PROBLEM_DOOR']!, { method: 'POST' })).text();
        if (n < 3) expect(said).toContain(n === 1 ? 'counts as "breaks"' : 'counts as "holds"');
        text = JSON.stringify({ answer: n === 2 ? 'holds' : 'breaks', happened: 'It ran.' });
      }
      if (who === 'judge') { expect(o.tools.every((t) => /^(?:Read|Glob|Grep)\(/.test(t))).toBe(true); text = JSON.stringify(answer()); }
      return { ok: true, timedOut: false, minutes: 1, turns: 2, text, used: null };
    };
    const lines: string[] = [];
    try {
      await problemMakers({ out, run, log: (l: string) => lines.push(l), count: 3, small: false, browser: false });
      expect(asked.filter((l) => l.startsWith('judge'))).toEqual(['judge 1']);
      const found = JSON.parse(readFileSync(join(out, 'findings.json'), 'utf8'));
      expect(found.group).toBe('problem-makers');
      expect(found.situation).toBe('Phones that stop.');
      expect(found.ran.map((r: { ended: string; finding: number | null }) => [r.ended, r.finding])).toEqual([['stopped', 0], ['done', null], ['failed', null]]);
      expect(triedBefore(join(out, '..')).filter((l: string) => l.includes('It holds'))).toHaveLength(1);
      expect(found.findings).toHaveLength(1);
      expect(found.findings[0]).toMatchObject({ priority: 1, proof: { kind: 'test', file: 'tests/1-the-phone-is-full-at-the-last-write.test.ts' } });
      expect(readFileSync(join(out, found.findings[0].proof.file), 'utf8')).toContain('SITUATION: it stops');
      expect(JSON.parse(readFileSync(join(out, 'holds.json'), 'utf8'))).toMatchObject([{ situation: 'It holds', test: 'holds/2-it-holds.test.ts' }]);
      expect(JSON.parse(readFileSync(join(out, 'tried.json'), 'utf8')).map((t: { ended: string }) => t.ended)).toEqual(['found', 'holds', 'dropped']);
      // The public log: counts and names of steps, none of the situations' words.
      expect(lines.join('\n')).not.toMatch(/phone is full|translator/i);
    } finally {
      rmSync(runs, { recursive: true, force: true });
    }
  });

  it('tries the second look in a small run in which nothing broke', async () => {
    const out = mkdtempSync(join(tmpdir(), 'problem-makers-out-')), asked: string[] = [];
    const run = async (o: { label: string; cwd: string }) => {
      asked.push(o.label);
      const text = o.label === 'planner' ? { situations: [situation(), situation()] } : o.label === 'maker 1' ? { answer: 'holds' } : { real: false, why: 'It does not fail.' };
      if (o.label === 'maker 1') writeFileSync(join(o.cwd, testPath('app', 1)), `it('CONTROL: a', () => {});\nit('SITUATION: b', () => { expect(1, 'WORK LOST: c').toBe(1); });\n`);
      return { ok: true, timedOut: false, minutes: 1, turns: 1, text: JSON.stringify(text), used: null };
    };
    try {
      const r = await problemMakers({ out, run, log: () => {}, small: true, browser: false });
      expect(asked).toEqual(['planner', 'maker 1', 'judge 1']);
      expect(r).toMatchObject({ findings: [], worked: true });
      expect(JSON.parse(readFileSync(join(out, 'findings.json'), 'utf8')).ran).toMatchObject([{ ended: 'done', finding: null }]);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});
