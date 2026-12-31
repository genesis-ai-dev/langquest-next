import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findingOf } from './app-agents/findings.mjs';
import { sessionArgs } from './app-agents/session.mjs';
import { fullTeam, linkIn, phonesOf, playTurns, storyText } from './app-agents/full-team.mjs';
import { cameTrue, namesOf, planProblems, readPlan, readyTurns, repairOf, SIZES, spareRaw } from './app-agents/full-team-plan.mjs';
import { earlierSituations, makePlan } from './app-agents/full-team-planner.mjs';
import { earlierRuns, itemsOf, slowerSteps, slowFinding, WALK } from './app-agents/full-team-speed.mjs';
import { FEATURES, usedBefore } from './app-agents/people-features.mjs';
import { personPrompt } from './app-agents/people-prompts.mjs';
import { activityText, MORE, overLimit, supervisor } from './app-agents/people-supervisor.mjs';

// Group 2 of the agents that use the app (docs/app-agents.md): the rules that code holds on a story that a planner
// invents, the order of the turns, what is true after each one, and when the app counts as slower.

type Json = Record<string, unknown>;
type Raw = { orgs: Json; people: Json[]; turns: Json[]; situation: string } & Json;
const folder = () => mkdtempSync(join(tmpdir(), 'team-'));
const spare = (small = false) => structuredClone(spareRaw(small)) as unknown as Raw;
const problems = (change: (r: Raw) => void, opts: { small?: boolean; count?: Record<string, number> } = {}) => {
  const r = spare(opts.small);
  change(r);
  return planProblems(readPlan(r), opts) as { hard: string[]; soft: string[] };
};
const turn = (r: Raw, id: string) => r.turns.find((t) => t.id === id)!;
const quiet = () => undefined;

describe('a story', () => {
  it('that is always there can be played, in both sizes, and says none of the app\'s words', () => {
    for (const small of [false, true]) expect(planProblems(readPlan(spareRaw(small)), { small })).toEqual({ hard: [], soft: [] });
  });

  it('stays within two organizations, and one in a small run', () => {
    expect(problems((r) => { r.orgs.three = 'A third one'; }).hard.join()).toContain('more than 2 organizations');
    expect(problems((r) => { r.orgs.two = 'A second one'; }).hard).toEqual([]);
    expect(problems((r) => { r.orgs.two = 'A second one'; }, { small: true }).hard.join()).toContain('more than 1 organization.');
    expect(problems((r) => { r.people[2]!.language = 'C'; }).hard.join()).toContain('second organization');
  });

  it('is sent back when a person does what their role cannot do, or who is not there', () => {
    expect(problems((r) => { turn(r, '2').features = ['record-passage']; }).hard.join()).toContain('REV cannot do record-passage');
    expect(problems((r) => { turn(r, '2').who = 'nobody'; }).hard.join()).toContain('nobody is nobody');
    expect(problems((r) => { turn(r, '5').message = null; }).hard.join()).toContain('come in by a message');
    expect(problems((r) => { turn(r, '2').after = ['11']; }).hard.join()).toContain('no earlier turn');
    expect(problems((r) => { r.people[1]!.account = 'TRANS'; }).hard.join()).toContain('same account');
    expect(problems((r) => { turn(r, '1').features = ['fly']; }).hard.join()).toContain('no feature fly');
    expect(planProblems(readPlan('no'), {}).hard).toHaveLength(1);
  });

  it('is sent back when it touches the part of the app that agents leave alone, and mended when it gives the way away', () => {
    expect(problems((r) => { r.situation += ' The calculator helps them.'; }).hard.join()).toContain('leave alone');
    const { hard, soft } = problems((r) => { turn(r, '1').wish = 'Open My Work and publish it.'; });
    expect([hard, soft.length]).toEqual([[], 1]);
  });

  it('takes most of its features from those that the earlier runs used least', () => {
    const used = new Set(spare().turns.flatMap((t) => t.features as string[]));
    const count = Object.fromEntries((FEATURES as { id: string }[]).map((f) => [f.id, used.has(f.id) ? 5 : 0]));
    expect(problems(() => undefined, { count }).hard.join()).toContain('used often before');
  });

  it('gives its names to the made-up world, each name once', () => {
    const names = namesOf(readPlan(spareRaw(false))) as { org: string; people: Record<string, string> };
    expect(names.people.TRANS).toBe('Amina');
    expect(new Set(Object.values(names.people)).size).toBe(Object.keys(names.people).length);
  });
});

describe('the turns', () => {
  const plan = readPlan(spareRaw(false))!;
  it('wait for what they need, and one phone does one at a time', () => {
    const ids = (ended: string[], busy: string[] = []) => readyTurns(plan, new Set(ended), new Set(busy)).map((t: { id: string }) => t.id);
    expect(ids([])).toEqual(['1', '3', '9']);
    expect(ids(['1'], ['3'])).toEqual(['2', '9']);
    expect(ids(['1', '2', '3'], ['4'])).toEqual(['6', '7', '9']);
  });

  it('are all played, never more than three at a time, and stop when the time is over', async () => {
    let now = 0, most = 0, at = 0;
    const play = async (t: { id: string }) => { most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 2)); now--; at++; return { turn: t.id }; };
    const done = await playTurns(plan, { turn: play, log: quiet });
    expect(done.map((s: { turn: string }) => s.turn)).toEqual(plan.turns.map((t: { id: string }) => t.id));
    expect(most).toBeLessThanOrEqual(3);
    at = 0;
    expect((await playTurns(plan, { turn: play, until: 1, now: () => at, log: quiet })).length).toBeLessThan(plan.turns.length);
  });

  it('get a phone each, and code gets its own to look at', () => {
    const phones = phonesOf(plan) as { id: string; start: unknown; locale: string }[];
    expect(phones.find((p) => p.id === 'yusuf')).toMatchObject({ start: 'new', locale: 'ar' });
    expect(phones.filter((p) => p.id.startsWith('code-')).map((p) => p.id).sort()).toEqual(['code-rev', 'code-trans', 'code-trev']);
    const shared = spare();
    shared.people[5]!.shares = 'amina';
    expect((phonesOf(readPlan(shared)) as { id: string }[]).some((p) => p.id === 'yusuf')).toBe(false);
    expect(storyText(plan, ['12'])).toContain('Not played, as the time was over: 12');
  });

  it('hand on the link that a phone copied last', () => {
    expect(linkIn([{ said: ['Join us: http://localhost:8787/invite#org=o&token=t'] }, { said: ['bye'] }, {}])).toBe('http://localhost:8787/invite#org=o&token=t');
    expect(linkIn([{}])).toBeNull();
  });
});

describe('what is true after a turn', () => {
  const plan = readPlan(spareRaw(false))!;
  const facts = (over: Json = {}) => ({ passages: { 'P-NEW': { versions: [], reviews: [], asks: [], done: false, ...over } }, members: [{ name: 'Daniel', org: plan.orgs.one, role: 'Coordinator', level: 'org' }], languages: [1] });
  const at = (id: string) => plan.turns.find((t: { id: string }) => t.id === id)!;
  it('is read on the server, against what was there before', () => {
    expect(cameTrue(at('1'), plan, facts({ versions: [{ by: 'Amina' }] }), facts())).toBe(true);
    expect(cameTrue(at('1'), plan, facts({ versions: [{ by: 'Amina' }] }), facts({ versions: [{ by: 'Amina' }] }))).toBe(false);
    expect(cameTrue(at('2'), plan, facts({ reviews: [{ by: 'Samuel', says: 'looks_good' }] }), facts())).toBe(false);
    expect(cameTrue(at('2'), plan, facts({ reviews: [{ by: 'Samuel', says: 'needs_changes' }] }), facts())).toBe(true);
    expect(cameTrue(at('9'), plan, facts(), facts())).toBeNull();
  });

  it('counts anybody who came in as new under a name of their own', () => {
    const t = { ...at('8'), leaves: { kind: 'told', passage: 'P-NEW' } };
    expect(cameTrue(t, plan, facts({ versions: [{ by: 'Yusuf the driver' }] }), facts())).toBe(true);
    expect(cameTrue(t, plan, facts({ versions: [{ by: 'Amina' }] }), facts())).toBe(false);
  });

  it('is made by code when a person did not manage it, so that the next one has work', () => {
    expect(repairOf(at('1'), plan)).toEqual({ act: 'record', as: 'TRANS', passage: 'P-NEW' });
    expect(repairOf(at('2'), plan)).toMatchObject({ act: 'review', as: 'REV', says: 'needs_changes' });
    expect(repairOf(at('3'), plan)).toMatchObject({ act: 'ask', as: 'COORD', to: 'TREV' });
    expect(repairOf(at('8'), plan)).toMatchObject({ act: 'record', as: 'TRANS' });
    expect(repairOf(at('12'), plan)).toBeNull();
  });
});

describe('the planner', () => {
  const claude = (answers: Record<string, unknown[]>, prompts: string[] = []) => async (o: { label: string; prompt: string; tools: string[] }) => {
    sessionArgs(o);
    prompts.push(o.prompt);
    const a = answers[o.label]?.shift();
    return { ok: true, text: a === undefined ? '' : JSON.stringify(a), used: { usd: 1 } };
  };
  const used = usedBefore(join(tmpdir(), 'no-such-folder'));

  it('hears what the earlier runs were, and its plan stands when a real team could be in it', async () => {
    const prompts: string[] = [];
    const { by, plan, usd } = await makePlan({ out: folder(), small: true, used, earlier: ['A team by a lake.'], run: claude({ plan: [spareRaw(true)], 'could it be real': [{ possible: true }] }, prompts), log: quiet });
    expect([by, plan.turns.length, usd]).toEqual(['planner', 2, 2]);
    expect(prompts[0]).toContain('- A team by a lake.');
  });

  it('gets its plan back with what is wrong, and the spare story runs when none stands', async () => {
    const prompts: string[] = [], bad = spare(true);
    bad.orgs.two = 'Another one';
    const second = await makePlan({ out: folder(), small: true, used, run: claude({ plan: [bad, spareRaw(true)], 'could it be real': [{ possible: true }] }, prompts), log: quiet });
    expect(second.by).toBe('planner');
    expect(prompts[1]).toContain('more than 1 organization');
    const none = await makePlan({ out: folder(), small: true, used, run: claude({ plan: [spareRaw(true), spareRaw(true), spareRaw(true)], 'could it be real': [{ possible: false, why: 'A film plot.' }] }), log: quiet });
    expect(none.by).toBe('spare');
  });

  it('reads the situations of the earlier runs from their files', () => {
    const dir = folder();
    mkdirSync(join(dir, '7'));
    writeFileSync(join(dir, '7', 'plan.json'), JSON.stringify({ situation: 'A team by a lake.' }));
    expect(earlierSituations(dir)).toEqual(['A team by a lake.']);
    expect(earlierSituations(null)).toEqual([]);
  });
});

describe('the speed', () => {
  const runs = (...ms: number[]) => ms.map((m) => ({ steps: { 'open the map': m } }));
  const slow = (now: number, before: number[], again?: number) => slowerSteps(runs(now)[0], runs(...before), again === undefined ? null : runs(again)[0]);

  it('is a finding when a step was slower in each of the last three runs', () => {
    expect(slow(1500, [1000, 1000, 1000, 1500, 1400])).toMatchObject([{ kind: 'steady', usual: 1000, ms: 1500 }]);
    expect(slow(1500, [1000, 1000, 1000, 1000, 1400])).toEqual([]);
    // A quarter more, but less than a person feels.
    expect(slow(150, [100, 100, 100, 150, 150])).toEqual([]);
    expect(slow(1500, [1000, 1500, 1400])).toEqual([]);
  });

  it('is a finding when it is twice as slow at once, and a second measure says so too', () => {
    expect(slow(2500, [1000, 1100, 900])).toMatchObject([{ kind: 'check' }]);
    expect(slow(2500, [1000, 1100, 900], 2400)).toMatchObject([{ kind: 'jump', ms: 2400, usual: 1000 }]);
    expect(slow(2500, [1000, 1100, 900], 1000)).toEqual([]);
    expect(slow(2500, [1000, 1100])).toEqual([]);
  });

  it('says it in words that the issues door takes', () => {
    for (const { step } of WALK as { step: string }[]) {
      const f = slowFinding([{ step, ms: 3000, usual: 1200, kind: 'steady', runs: 5 }]);
      expect(findingOf(f), step).toMatchObject({ priority: 3, proof: { kind: 'timing' } });
    }
    expect(slowFinding([])).toBeNull();
  });

  it('reads the earlier runs in their order, and leaves out the small ones', () => {
    const dir = folder();
    for (const [name, r] of Object.entries({ b: { at: '2027-01-02', steps: { a: 2 } }, a: { at: '2027-01-01', steps: { a: 1 } }, c: { at: '2027-01-03', small: true, steps: { a: 9 } }, d: { at: '2027-01-04', steps: {} } })) {
      mkdirSync(join(dir, name));
      writeFileSync(join(dir, name, 'speed.json'), JSON.stringify(r));
    }
    expect(earlierRuns(dir).map((r: { steps: { a: number } }) => r.steps.a)).toEqual([1, 2]);
    expect(earlierRuns('')).toEqual([]);
  });

  it('finds what to touch in the phone\'s list', () => {
    expect(itemsOf('You look.\n1. title "Luke"\n12. button "Luke 1:1–4 · Not started"')).toEqual([{ n: 1, kind: 'title', words: 'Luke' }, { n: 12, kind: 'button', words: 'Luke 1:1–4 · Not started' }]);
  });
});

describe('the supervisor', () => {
  const plan = readPlan(spareRaw(true))!;
  const facts = (organizations = 2, languages = 3, members = 9) => ({ organizations, languages: Array(languages).fill({}), members: Array(members).fill({}), passages: {} });
  const session = (turn = '1', person = 'amina') => ({ id: `turn-${turn}-${person}`, turn, week: 1, person, who: person, wish: 'Tell it.', news: null, steps: [{ n: 1, action: 'type', target: '3. field ← "Buy my goats"', screen: 'Record' }], answer: { did: 'Amina wrote it.' } });
  const watch = (answers: unknown[], more: Json = {}) => {
    const asked: string[] = [];
    const run = async (o: { prompt: string; tools: string[] }) => { sessionArgs({ ...o, label: 'x' } as never); asked.push(o.prompt); const a = answers.shift(); return { ok: true, text: a === undefined ? '' : JSON.stringify(a), minutes: 0.2, used: { usd: 0.1 } }; };
    return { asked, w: supervisor({ plan, start: facts(), out: folder(), run, log: quiet, ...more } as never) };
  };

  it('reads all that a person wrote, and lets the work go on', async () => {
    const { w, asked } = watch([{ verdict: 'go', why: 'Amina told the story.', counts: true }]);
    expect(await w.read(session(), facts(), facts(2, 4))).toMatchObject({ verdict: 'go' });
    expect(asked[0]).toContain('Buy my goats');
    expect(asked[0]).toContain('languages: 3 before, 4 now');
    expect([w.stopped, w.leftOut(), w.word('amina')]).toEqual([null, [], '']);
    expect(w.record()).toMatchObject({ who: 'Supervisor', ended: 'done', did: 'It read 1 turn, and all could go on.' });
  });

  it('says a word to a person before the next turn, and never shows the way in the app', async () => {
    const { w, asked } = watch([
      { verdict: 'correct', why: 'Amina wrote about goats.', counts: false, tell: [{ who: 'amina', words: 'Write only about the story.' }, { who: 'nobody', words: 'x' }] },
      { verdict: 'correct', why: 'Samuel did it too.', tell: [{ who: 'samuel', words: 'Open My Work and publish it.' }] }
    ]);
    await w.read(session(), facts(), facts());
    await w.read(session('2', 'samuel'), facts(), facts());
    expect(w.word('amina')).toBe('Write only about the story.');
    expect(w.word('samuel')).not.toContain('My Work');
    expect(asked[1]).toContain('Amina wrote about goats.');
    expect(w.leftOut()).toEqual(['turn-1-amina']);
    expect(personPrompt({ wish: 'Go on.', word: w.word('amina') })).toMatch(/^Before you start, from the one who leads this trial: Write only/);
    expect((w.record() as { did: string }).did).toContain('It corrected Amina after turn 1');
  });

  it('stops the run, ends the phones in use, and reads no more', async () => {
    let ended = 0;
    const { w, asked } = watch([{ verdict: 'stop', why: 'Amina insulted Samuel.', counts: false }], { onStop: () => { ended++; } });
    await w.read(session(), facts(), facts());
    expect(await w.read(session('2', 'samuel'), facts(), facts())).toMatchObject({ verdict: 'stop' });
    expect([w.stopped, ended, asked.length]).toEqual(['Amina insulted Samuel.', 1, 1]);
    expect(w.leftOut()).toEqual(['turn-1-amina', 'turn-2-samuel']);
    expect(w.record()).toMatchObject({ ended: 'stopped' });
    const played = await playTurns(readPlan(spareRaw(false)), { turn: async (t: { id: string }) => ({ turn: t.id }), stopped: () => true, log: quiet });
    expect(played).toEqual([]);
  });

  it('is stopped by code, and asks no Claude, when the team makes too much or nobody can say what it made', async () => {
    expect(MORE.organizations).toBe(0);
    expect(overLimit(facts(), facts(3))).toContain('organizations');
    expect(overLimit(facts(), facts(2, 9, 21))).toBeNull();
    expect(overLimit(facts(), facts(2, 10))).toContain('languages');
    for (const after of [facts(3), null]) {
      const { w, asked } = watch([{ verdict: 'go' }]);
      expect(await w.read(session(), facts(), after)).toMatchObject({ verdict: 'stop' });
      expect(asked).toEqual([]);
    }
    // With no look at the start, what was there before the first turn counts.
    const { w } = watch([{ verdict: 'go', why: '' }], { start: null });
    expect(await w.read(session(), facts(), facts())).toMatchObject({ verdict: 'go' });
  });

  it('stops the run when it gives no answer twice, for then nothing has gone through it', async () => {
    const { w, asked } = watch([{ verdict: 'fine' }]);
    expect(await w.read(session(), facts(), facts())).toMatchObject({ verdict: 'stop' });
    expect(asked).toHaveLength(2);
    expect(await watch([]).w.read({ ...session(), steps: [] }, facts(), facts())).toMatchObject({ verdict: 'go' });
  });

  it('shows the lead why turns were not played', () => {
    expect(storyText(plan, ['2'], 'Amina insulted Samuel.')).toContain('as the supervisor stopped the run (Amina insulted Samuel.): 2');
    expect(activityText(session(), facts(), facts())).toContain('nothing of this kind');
  });
});

describe('a run of the full team', () => {
  it('writes its files also when no turn could be played', async () => {
    const out = folder();
    const phones = { url: 'http://127.0.0.1:1', cli: join(out, 'none.mjs'), world: { accounts: {} }, people: {}, trail: () => [], control: async () => { throw new Error('no phone'); }, stop: async () => undefined };
    const run = async () => ({ ok: false, text: '', used: null });
    const { sessions } = await fullTeam({ out, small: true, earlier: null, plan: readPlan(spareRaw(true)), startPhones: async () => phones, run, log: quiet });
    expect(sessions.map((s: { ended: string }) => s.ended)).toEqual(['failed', 'failed']);
    const file = JSON.parse(readFileSync(join(out, 'findings.json'), 'utf8'));
    expect(file.ran.map((r: { who: string }) => r.who)).toEqual(['Supervisor', 'Amina, translator', 'Samuel, reviewer']);
    expect(file.situation.length).toBeLessThanOrEqual(600);
    expect(JSON.parse(readFileSync(join(out, 'features.json'), 'utf8')).planned).toContain('record-passage');
    expect(SIZES.full.orgs).toBe(2);
  });
});
