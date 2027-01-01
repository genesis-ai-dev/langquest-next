import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { findingsOf } from '../apps/admin/map/checks';
import { copyOf, isMap, type Stage, type StageMap } from '../apps/admin/map/model';
import { FLOW_LIMITS } from '../server/flow';
import { SETTING_DEFAULTS, SETTING_LIMITS, SETTING_STAGE, type SettingKey } from '../server/tutorialStages';
import { FLOW as SAMPLE } from './testFlow';
import { codeNeeds, decide, flowFaults, goesTo, LIMITS, limitOf, LINES, numberIn, RULES, TOLD, videoTries, walk, withRules } from './flow-code.mjs';
import { agentIssuesToAdd, claudeTakes, whoFacts } from './user-issues-text.mjs';
import { notesForClaude, orderForClaude } from './user-issues-fix.mjs';

vi.mock('./flow.mjs', () => import('./testFlow'));

/**
 * The approved flow (docs/stage-map.md, "The flow runs the agents"): scripts/flow.json is what the map draws and what
 * the agents' scripts follow. "The flow on main" holds that file to what the code can do; a person changes it with no
 * code, so no test here knows its numbers. The other tests use a flow that stays as it is (testFlow.ts).
 */

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const map = SAMPLE as unknown as StageMap;
const change = (to: (stage: (id: string) => Stage, map: StageMap) => void): StageMap => {
  const next = copyOf(map);
  to((id) => next.stages.find((s) => s.id === id)!, next);
  return next;
};
const needs = (to: (stage: (id: string) => Stage, map: StageMap) => void) => codeNeeds(map, withRules(map, change(to)));

describe('the flow on main', () => {
  const map = JSON.parse(read('scripts/flow.json')) as StageMap;

  it('is a map with no fault, and the code can do all of it', () => {
    expect(isMap(map)).toBe(true);
    expect(findingsOf(map).filter((f) => f.bad)).toEqual([]);
    expect(flowFaults(map)).toEqual([]);
    // Every rule of a check that code decides names a rule the code knows, under an exit it may stand under.
    for (const [id, rules] of Object.entries(RULES)) {
      const groups = map.stages.find((s) => s.id === id)?.rules ?? [];
      for (const g of groups) for (const r of g.any) expect(rules[r.is ?? ''], `${id}: ${r.text}`).toContain(g.to);
    }
  });

  it('names stages, exits and settings that are there', () => {
    const has = (id: string) => map.stages.some((s) => s.id === id);
    for (const [id, exits] of Object.entries(LINES)) for (const [exit, to] of Object.entries(exits)) if (has(id)) expect(to, `${id}/${exit}`).toContain(goesTo(map, id, exit));
    for (const [id, keys] of Object.entries(LIMITS)) for (const key of Object.keys(keys)) expect(limitOf(map, id, key)).toBeGreaterThanOrEqual(0);
    expect(TOLD.every(has)).toBe(true);
    expect(FLOW_LIMITS).toEqual({ tries: limitOf(map, 'fix', 'tries'), issues: limitOf(map, 'fix', 'max'), checks: limitOf(map, 'gone', 'max'), changes: videoTries(map) });
    expect(SETTING_DEFAULTS).toEqual({ lookFilms: limitOf(map, 'look', 'max'), filmLanguages: limitOf(map, 'film', 'max'), fixChanges: limitOf(map, 'change', 'max') });
    // The table of what an admin set takes no number out of these (migration *_tutorial_stage_settings.sql).
    for (const [key, id] of Object.entries(SETTING_STAGE)) expect(LIMITS[id]!['max']).toEqual(SETTING_LIMITS[key as SettingKey]);
  });

  it('keeps each number of the process in one place: no script or page writes it again', () => {
    for (const f of ['scripts/agent-team.mjs', 'scripts/user-issues-fix.mjs', 'scripts/merge-checks.mjs', 'scripts/tutorial-review.mjs', 'scripts/tutorial-review-fix.mjs', 'scripts/watch-model.mjs', 'server/tutorialStages.ts', 'server/userIssues.ts', 'apps/admin/src/pageIssues.ts', 'apps/admin/src/pageStart.ts']) {
      expect(read(f), f).not.toMatch(/const (TRIES|PLAN_TRIES|MERGE_TRIES|OPEN_HOURS|FIX_MAX|FIX_ROOM|FIX_TRIES) = \d/);
    }
  });

  it('is copied with the script that reads it, before Claude runs', () => {
    for (const wf of readdirSync(new URL('../.github/workflows/', import.meta.url))) {
      for (const line of read(`.github/workflows/${wf}`).split('\n').filter((l) => /cp .*scripts\/[\w-]+\.mjs .*RUNNER_TEMP/.test(l))) {
        if (/scripts\/flow\.mjs/.test(line)) expect(line, wf).toContain('scripts/flow.json');
        // A script that is copied without one that reads the flow would stop at its import.
        for (const [, file] of line.matchAll(/scripts\/([\w-]+\.mjs)/g)) if (/^import .*from '\.\/flow\.mjs'/m.test(read(`scripts/${file}`))) expect(line, `${wf}: ${file}`).toContain('scripts/flow.mjs');
      }
    }
  });
});

describe('what a check decides', () => {
  it('takes the first true rule from the top, else the exit for all other work', () => {
    expect(decide(map, 'may', { paths: true, film: true })).toEqual({ stage: 'may', exit: 'person', rule: 'paths', to: 'yes' });
    expect(decide(map, 'may', { film: true })).toMatchObject({ exit: 'alone', to: 'merge' });
    expect(decide(map, 'may', {})).toMatchObject({ exit: 'person', rule: null });
    expect(walk(map, 'tests', { tests: { good: true }, may: { film: true } }).map((s) => s.to)).toEqual(['may', 'merge']);
    expect(walk(map, 'tests', { tests: { tried: true } }).at(-1)!.to).toBe('yes');
  });

  it('gives an issue to Claude or to a person by where it came from', () => {
    for (const facts of [{ told: true }, { told: true, worked: true }, { watch: true }, { film: true }, { research: true }, { nightly: true }, { found: true }]) expect(claudeTakes({ ...facts, ...('told' in facts ? { worked: false } : {}) }), JSON.stringify(facts)).toBe(true);
    expect(claudeTakes({ found: true, worked: true })).toBe(false);
    expect(claudeTakes({})).toBe(false);
    expect(whoFacts({ from: 'research' })).toEqual({ research: true });
    expect(whoFacts({ from: 'untried', families: ['nightly'] })).toEqual({ nightly: true, found: false, watch: false });
    expect(whoFacts({ from: 'untried' })).toMatchObject({ watch: true });
    const order = [{ issue: 'LAN-1', from: 'untried', families: ['found'] }, { issue: 'LAN-2', from: 'back', families: ['error', 'found'] }, { issue: 'LAN-3', from: 'plan', families: ['found'] }, { issue: 'LAN-4', from: 'research' }];
    expect(orderForClaude(order)).toEqual(order);
    // One rule moves to the person: only the issues of that kind stay with a person. An issue in work goes on.
    const found = change((stage) => { const who = stage('who').rules!; const claude = who.find((g) => g.to === 'claude')!; who.find((g) => g.to === 'person')!.any.push(claude.any.find((r) => r.is === 'found')!); claude.any = claude.any.filter((r) => r.is !== 'found'); });
    expect(orderForClaude(order, found).map((o) => o.issue)).toEqual(['LAN-3', 'LAN-4']);
    const issue = { identifier: 'LAN-9', title: 'A bug', labels: ['Found by Claude'], state: 'Backlog', stateType: 'backlog', createdAt: '2026-12-10T00:00:00Z' };
    expect(agentIssuesToAdd([issue], [])).toHaveLength(1);
    expect(agentIssuesToAdd([issue], [], Date.now(), found)).toHaveLength(0);
    const noFilm = change((stage) => { const claude = stage('who').rules!.find((g) => g.to === 'claude')!; claude.any = claude.any.filter((r) => r.is !== 'film'); });
    expect(notesForClaude([{ issue: 'LAN-1', claude: true }, { issue: 'LAN-2' }], noFilm).map((n) => n.issue)).toEqual(['LAN-2']);
  });
});

describe('what a change of the flow needs', () => {
  it('needs no code for what the code reads: limits, lines, known rules, words for Claude, places', () => {
    expect(needs((stage) => {
      Object.assign(stage('fix').settings, { max: '5 issues', tries: '2', limit: '2 hours or 120 minutes'.replace('2 hours or ', ''), job: 'Prove the cause first.' });
      stage('merge').settings.limit = '48 hours';
      stage('tests').exits.find((e) => e.id === 'no')!.to = 'yes';
      stage('may').otherwise = 'alone';
      const may = stage('may').rules!;
      may[1]!.any.push(may[0]!.any.pop()!);
      stage('real').rules![0]!.any.push({ text: 'It is about an app that we do not make' });
      Object.assign(stage('youtube'), { name: 'Up', x: 5, line: 'x', note: ['a', 'b'] });
    })).toEqual([]);
    expect(needs((stage, m) => { stage('tests').exits.find((e) => e.id === 'yes')!.to = 'yes'; m.stages = m.stages.filter((s) => s.id !== 'may'); })).toEqual([]);
  });

  it('leaves out a setting that no code reads any more, which a draft from before still names', () => {
    expect(needs((stage) => { Object.assign(stage('fix').settings, { pauseMax: '10', pauseAt: 'yes' }); })).toEqual([]);
    expect(withRules(map, change((stage) => { stage('fix').settings.pauseMax = '10'; })).stages.find((s) => s.id === 'fix')!.settings).toEqual(map.stages.find((s) => s.id === 'fix')!.settings);
  });

  it('needs none for the videos either: how many, how often, how long, what Claude reads, and who has a change that failed', () => {
    const next = change((stage) => {
      stage('look').settings.max = '60 films';
      stage('look').settings.question = 'Which part made the film stop?';
      stage('look').rules![1]!.any.push({ text: 'A picture is too dark' });
      stage('film').settings.max = '8 languages together';
      Object.assign(stage('change').settings, { max: '6 videos', tries: '5', limit: '60 minutes', job: 'Correct one problem.' });
      stage('vmerge').settings.limit = '48 hours';
    });
    expect(codeNeeds(map, withRules(map, next))).toEqual([]);
    expect(flowFaults(next)).toEqual([]);
    expect(videoTries(next)).toBe(5);
    const toPerson = change((stage) => { stage('passed').exits.find((e) => e.id === 'no')!.to = 'vperson'; });
    expect(codeNeeds(map, withRules(map, toPerson))).toEqual([]);
    expect(videoTries(toPerson)).toBe(1);
  });

  it('says what no code does yet', () => {
    expect(codeNeeds(map, map)).toEqual([]);
    const one = (to: Parameters<typeof needs>[0], words: string) => expect(needs(to).join('\n')).toContain(words);
    one((_, m) => m.stages.push({ ...copyOf(m.stages[0]!), id: 'n1', name: 'Ask twice' }), '"Ask twice" is a new stage. No code does its work yet.');
    one((_, m) => { m.stages = m.stages.filter((s) => s.id !== 's-night'); }, '"Nightly tests" is not in the draft. Code must stop its work.');
    one((stage) => { stage('merge').exits.find((e) => e.id === 'stop')!.to = 'fix'; }, 'no code takes work from "failed 3 times"');
    one((stage) => { stage('may').rules![1]!.any.push({ text: 'It is a small change' }); }, 'no code knows if this rule is true: "It is a small change"');
    one((stage) => { stage('film').settings.when = 'Every hour'; }, 'does not read the setting "when"');
    one((stage) => { stage('passed').rules!.pop(); }, 'does not read these rules');
    one((stage) => { stage('who').otherwise = 'claude'; }, 'no code sends all other work to "Claude takes it"');
    // A rule with other words is another rule until Claude read it.
    one((stage) => { stage('may').rules![0]!.any.find((r) => r.is === 'claimed')!.text = 'A developer looked at the issue'; }, 'no code knows if this rule is true: "A developer looked at the issue"');
  });

  it('refuses a flow that is not safe', () => {
    expect(flowFaults(change((stage) => { stage('fix').settings.tries = '300'; }))).toEqual(['"Claude finds the cause and writes the fix": the setting "tries" must have a number from 1 to 10.']);
    expect(flowFaults(change((stage) => { stage('fix').settings.max = 'some'; }))).toHaveLength(1);
    expect(flowFaults(change((stage) => { stage('tests').rules = stage('tests').rules!.filter((g) => g.to !== 'stop'); }))[0]).toContain('must keep its rule');
    expect([numberIn('3 issues'), numberIn('at most 1,200'), numberIn(''), numberIn('0')]).toEqual([3, 1200, null, 0]);
  });
});
