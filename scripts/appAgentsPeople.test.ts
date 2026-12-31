import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findingOf } from './app-agents/findings.mjs';
import { sessionArgs } from './app-agents/session.mjs';
import { chosenOf, newPeople, withDetours } from './app-agents/new-people.mjs';
import { APP_WORDS, appWordsIn, GOALS, GOALS_A_WEEK, mixOf, PEOPLE, PEOPLE_A_GOAL, weekNumber } from './app-agents/people.mjs';
import { FEATURE_IDS, FEATURES, featureLines, textsOf, usedBefore, usedIn } from './app-agents/people-features.mjs';
import { boxOf, cut, judge, MAX_PROPOSED, proposedOf, recordsOf, ringBox } from './app-agents/people-judge.mjs';
import { leadSystem, personPrompt, personSystem, STACK_ONLY } from './app-agents/people-prompts.mjs';
import { actsOf, detourOf, endedOf, median, stepsOf } from './app-agents/people-session.mjs';
import { SECOND_SYSTEM, secondPrompt, verdictOf } from './app-agents/second-look.mjs';

// Group 1 of the agents that use the app (docs/app-agents.md), and what groups 1 and 2 share: what code decides around
// the Claude sessions. Who tries what in a week, that nobody is told the way, and what becomes a finding.

type Json = Record<string, unknown>;
const folder = () => mkdtempSync(join(tmpdir(), 'people-'));
const goals = Object.entries(GOALS) as [string, { fits: string; features: string[]; known: number | null; say: (w: unknown) => string }][];
const people = PEOPLE as Record<string, { can: string[]; locale: string; life: string }>;
const world = { accounts: Object.fromEntries(['ADMIN', 'COORD', 'LADMIN', 'TRANS', 'REV', 'TREV', 'VIEW', 'KEPT'].map((k) => [k, { name: `Name${k[0]}` }])) };
const step = (n: number, over: Json = {}) => ({ n, action: 'tap', target: '1. button "Map"', name: 'Map', screen: 'My Work', picture: `pictures/a/${n}.jpg`, items: [], problems: [], ...over });
const session = (over: Json = {}) => ({ id: 's1', who: 'Neema, a farmer', wish: 'Say the story.', phone: 'phone', locale: 'en', ended: 'stopped', true: false, minutes: 2, steps: [step(1), step(2)], answer: { reached: false, did: 'Neema looked and stopped.' }, usd: 0.1, ok: true, ...over });

describe('the mix of a week', () => {
  it('is the same for the same week, another one the week after, and meets every goal in its turn', () => {
    expect(mixOf(2973)).toEqual(mixOf(2973));
    expect(mixOf(2974)).not.toEqual(mixOf(2973));
    const weeks = Math.ceil(goals.length / GOALS_A_WEEK);
    const met = new Set(Array.from({ length: weeks }, (_, i) => mixOf(3000 + i)).flat().map((s: { goal: string }) => s.goal));
    expect([...met].sort()).toEqual(goals.map(([id]) => id).sort());
  });

  it('gives each wish to two people whom it fits, and never the same person twice in one wish', () => {
    for (let week = 2900; week < 2930; week++) {
      const mix = mixOf(week) as { id: string; goal: string; person: string }[];
      expect(mix).toHaveLength(GOALS_A_WEEK * PEOPLE_A_GOAL);
      expect(new Set(mix.map((s) => s.id)).size).toBe(mix.length);
      for (const s of mix) expect(people[s.person]!.can).toContain((GOALS as Record<string, { fits: string }>)[s.goal]!.fits);
      expect(new Set(mix.map((s) => s.person)).size).toBeGreaterThanOrEqual(5);
    }
  });

  it('counts weeks from Monday', () => {
    expect(weekNumber(new Date('2027-01-04T00:00:00Z'))).toBe(weekNumber(new Date('2027-01-03T23:59:00Z')) + 1);
    expect(weekNumber(new Date('2027-01-10T23:00:00Z'))).toBe(weekNumber(new Date('2027-01-04T00:00:00Z')));
  });

  it('is two people in a small run, or the sessions that the command names', () => {
    expect(chosenOf({ week: 1, small: true })).toHaveLength(2);
    expect(chosenOf({ week: 1, only: ['say-story-rosa'] })).toEqual([{ id: 'say-story-rosa', goal: 'say-story', person: 'rosa' }]);
    expect(() => chosenOf({ week: 1, only: ['say-story-nobody'] })).toThrow();
  });
});

describe('what a person hears', () => {
  it('is never the app\'s own words: they would give the way away', () => {
    for (const [id, g] of goals) expect(appWordsIn(g.say(world)), id).toEqual([]);
    for (const [id, p] of Object.entries(people)) expect(appWordsIn(p.life).filter((w: string) => !['screen', 'tap', 'button'].includes(w)), id).toEqual([]);
    expect(appWordsIn('Go to My Work and publish it')).toEqual(['my work', 'publish']);
    expect(appWordsIn('He maps the hills')).toEqual([]);
    expect(APP_WORDS.length).toBeGreaterThan(20);
  });

  it('is a person\'s part, the wish, and only the phone\'s commands', () => {
    const system = personSystem({ life: 'You are Neema.', reads: 'none', cli: '/out/phone.mjs' });
    expect(system).toContain('You are Neema.');
    expect(system).toContain('You cannot read');
    for (const l of system.split('\n').filter((x: string) => x.startsWith('  node '))) expect(l).toMatch(/^ {2}node \/out\/phone\.mjs /);
    expect(personPrompt({ wish: 'Say it.' })).not.toContain('email');
    expect(personPrompt({ wish: 'Say it.', me: { email: 'a@example.test', password: 'river' } })).toContain('a@example.test');
  });
});

describe('the list of features', () => {
  it('knows each feature by words that the app really shows', () => {
    for (const f of FEATURES as { id: string; can: string[]; marks: { tap?: string[]; on?: string[]; pair?: string[][] } }[]) {
      const keys = [...(f.marks.tap ?? []), ...(f.marks.on ?? []), ...(f.marks.pair ?? []).flat()];
      expect(keys.length, f.id).toBeGreaterThan(0);
      for (const k of keys) expect(textsOf(k, 'en').length, `${f.id}: ${k}`).toBeGreaterThan(0);
    }
    for (const [id, g] of goals) for (const f of g.features) expect(FEATURE_IDS.has(f), `${id}: ${f}`).toBe(true);
  });

  it('reads what was used from the steps, in the language of the phone', () => {
    const word = textsOf('recording.publish.doneAskNobody', 'sw')[0];
    expect(usedIn([step(1, { target: `4. button "${word}"`, name: word })], 'sw')).toContain('record-passage');
    // "Ask Baroku" gives a recording to somebody only when something was recorded.
    const ask = step(2, { target: '18. button "Ask Baroku"', name: 'Ask Baroku' }), said = ['common.stopRecording', 'common.done'].map((k) => step(1, { target: '22. button (a drawing, no words)', name: textsOf(k, 'en')[0] }));
    expect([usedIn([ask], 'en').includes('record-passage'), usedIn([...said, ask], 'en').includes('record-passage')]).toEqual([false, true]);
    expect(usedIn([step(1, { action: 'look', target: `4. button "${word}"`, name: word })], 'sw')).toEqual([]);
  });

  it('counts the runs before, at any depth, and puts the least used first', () => {
    const dir = folder();
    for (const [run, used] of [['1', ['reports']], ['2', ['reports', 'record-passage']]] as const) {
      mkdirSync(join(dir, run, 'x'), { recursive: true });
      writeFileSync(join(dir, run, 'x', 'features.json'), JSON.stringify({ used }));
    }
    writeFileSync(join(dir, 'features.json'), 'broken');
    const before = usedBefore(dir);
    expect(before.runs).toBe(2);
    expect(before.count).toMatchObject({ reports: 2, 'record-passage': 1, history: 0 });
    const lines = featureLines(before).split('\n');
    expect(lines.at(-1)).toContain('- reports (used in 2 of 2');
    expect(usedBefore(join(dir, 'none')).runs).toBe(0);
  });
});

describe('what code knows of a session', () => {
  it('counts what a person does, and not the looks', () => {
    expect(actsOf([step(1, { action: 'look' }), step(2), step(3, { action: 'wait' }), step(4, { action: 'type' }), step(5, { action: 'end' })])).toBe(2);
    expect(median([5, 1, 9, 3])).toBe(3);
    expect(median([])).toBeNull();
  });

  it('believes the server before the person', () => {
    const steps = [step(1)];
    expect(endedOf({ ok: true, answer: { reached: true }, truth: null, steps })).toBe('done');
    expect(endedOf({ ok: true, answer: { reached: true }, truth: false, steps })).toBe('stopped');
    expect(endedOf({ ok: true, answer: { reached: false }, truth: null, steps })).toBe('stopped');
    expect(endedOf({ ok: false, answer: null, truth: null, steps })).toBe('failed');
    expect(endedOf({ ok: true, answer: { reached: true }, truth: null, steps: [] })).toBe('failed');
    expect(endedOf({ ok: false, timedOut: true, answer: null, truth: null, steps })).toBe('stopped');
    expect(endedOf({ ok: false, timedOut: true, answer: null, truth: true, steps })).toBe('done');
  });

  it('marks a detour against the known way, or against the others who reached the wish', () => {
    expect(detourOf(16, 8)).toContain('16 steps');
    expect(detourOf(15, 8)).toBeNull();
    expect(detourOf(4, 2)).toBeNull();
    const long = Array.from({ length: 20 }, (_, i) => step(i + 1)), short = [step(1), step(2), step(3)];
    const [a, b] = withDetours([session({ id: 'a', goal: 'g', steps: long }), session({ id: 'b', goal: 'g', steps: short, ended: 'done' })], { g: { known: null } });
    expect(a!.detour).toContain('another person');
    expect(b!.detour).toBeNull();
  });

  it('takes only the steps of this turn, with pictures inside the folder', () => {
    const steps = stepsOf([{ n: 1, action: 'look', picture: '/out/pictures/a/01.jpg' }, { n: 2, action: 'end', ended: 'stuck', why: 'no way', picture: '/out/pictures/a/02.jpg' }], '/out', 1);
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ n: 2, picture: 'pictures/a/02.jpg', ended: 'stuck', why: 'no way' });
  });
});

const raw = (over: Json = {}) => ({ title: 'New translators cannot find where to hear a passage', problem: 'A translator who wants to hear a passage first does not find a button for it. Two of our agents stopped there.',
  shows: 'Steps 1 and 2.', change: 'Say "Listen" on the button.', priority: 2, seen: 2, steps: ['Open the passage'], moments: [{ session: 's1', step: 2, ring: 'the button "Map"', box: [0.1, 0.1, 0.4, 0.2] }], ...over });

describe('what the lead proposes', () => {
  const read = (...findings: unknown[]) => proposedOf(JSON.stringify({ findings }), [session()]);
  it('is a whole finding that points to a picture that is there', () => {
    expect(read(raw())).toHaveLength(1);
    expect(read(raw({ moments: [{ session: 's1', step: 9 }] }), raw({ moments: [{ session: 'x', step: 1 }] }), raw({ shows: '' }), 'no')).toEqual([]);
    expect(read(...Array.from({ length: 9 }, () => raw()))).toHaveLength(MAX_PROPOSED);
    expect(proposedOf('I found nothing.', [session()])).toEqual([]);
  });

  it('never touches the part of the app that agents leave alone', () => {
    expect(read(raw({ change: 'Open the calculator.' }))).toEqual([]);
  });

  it('has its ring where the phone tool saw the thing, else where the lead saw it', () => {
    const at = { items: [{ n: 1, text: 'button "Map"', box: [100, 200, 50, 40] }, { n: 2, text: 'button (a drawing, no words)', box: [0, 0, 10, 10] }] };
    const size = { width: 500, height: 1000 };
    expect(ringBox({ ring: 'the tab "Map"', box: [0, 0, 1, 1] }, at, size)).toEqual([0.2, 0.2, 0.3, 0.24]);
    expect(ringBox({ ring: 'the bell', box: [0, 0, 1, 1] }, at, size)).toEqual([0, 0, 1, 1]);
    expect(boxOf([0.4, 0, 0.1, 1])).toBeNull();
    expect(boxOf(['a', 0, 1, 1])).toBeNull();
  });
});

describe('the second look', () => {
  it('lets a finding stand only when it says so', () => {
    expect(verdictOf('{"verdict":"stands","why":"x","rings":[true,false],"better":{"title":"T","other":"no"}}')).toMatchObject({ stands: true, rings: [true, false], better: { title: 'T' } });
    for (const said of ['', 'It stands.', '{"verdict":"maybe"}', '{}']) expect(verdictOf(said).stands).toBe(false);
  });

  it('asks whether a real team could meet it, and knows what only the trial does', () => {
    expect(SECOND_SYSTEM).toContain('Could this happen to a real translation team');
    expect(SECOND_SYSTEM).toContain(STACK_ONLY);
    expect(leadSystem({ max: 4 })).toContain(STACK_ONLY);
    expect(secondPrompt({ finding: raw(), pictures: ['/out/a.jpg'], code: '/code' })).toContain('- /out/a.jpg');
  });
});

describe('the record of each session', () => {
  it('is brief, and joins the turns of one person', () => {
    const two = [session({ id: 't1', person: 'amina', ended: 'done' }), session({ id: 't2', person: 'amina', steps: [step(3)] }), session({ id: 't3', person: 'samuel', ended: 'failed', steps: [], answer: null })];
    const [amina, samuel] = recordsOf(two, { said: { amina: { goal: 'Tell it', did: 'Amina told it.' } }, led: [['t3x'], ['t2']] });
    expect(amina).toMatchObject({ goal: 'Tell it', did: 'Amina told it.', ended: 'stopped', steps: 3, minutes: 4, finding: 1, picture: 'pictures/a/3.jpg' });
    expect(samuel).toMatchObject({ ended: 'failed', steps: 0, finding: null, picture: null, did: 'The session did not start.' });
  });

  it('ends at a whole sentence', () => {
    expect(cut('One two. Three four five six.', 16)).toBe('One two.');
    expect(cut('x'.repeat(20), 10)).toHaveLength(10);
    expect(cut('short', 10)).toBe('short');
  });
});

/** A Claude that answers by the label of the session. Also checks that each session may do only what its rules name. */
const fakeClaude = (answers: Record<string, unknown>, asked: string[] = []) => async (o: { label: string; tools: string[]; prompt: string }) => {
  sessionArgs(o);
  asked.push(o.label);
  const a = answers[o.label.replace(/ \d+$/, '')];
  return { ok: a !== undefined, timedOut: false, minutes: 1, turns: 1, text: a === undefined ? '' : JSON.stringify(a), used: { usd: 0.5 } };
};
/** A JPEG's first bytes: enough for a size, and no browser draws on it. */
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 20, 0, 10, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
function withPictures() {
  const out = folder();
  mkdirSync(join(out, 'pictures', 'a'), { recursive: true });
  for (const n of [1, 2]) writeFileSync(join(out, 'pictures', 'a', `${n}.jpg`), JPEG);
  return out;
}

describe('the judge', () => {
  const quiet = () => undefined;
  it('files what stood, with words that the issues door takes, and keeps why the rest fell', async () => {
    const out = withPictures();
    const look = async (fs: { title: string }[]) => fs.map((finding, i) => ({ finding, look: { ...verdictOf(JSON.stringify({ verdict: i ? 'falls' : 'stands', why: 'read it' })), usd: 0.7 } }));
    const run = fakeClaude({ lead: { records: [{ key: 's1', goal: 'Hear it', did: 'Neema stopped.' }], findings: [raw(), raw({ title: 'Reviewers cannot hear' })] } });
    const { findings, usd } = await judge({ group: 'new-people', out, sessions: [session()], situation: 'Two people.', run, log: quiet, look });
    const file = JSON.parse(readFileSync(join(out, 'findings.json'), 'utf8'));
    expect(findings).toHaveLength(1);
    expect(findingOf(file.findings[0])).toMatchObject({ title: raw().title, priority: 2 });
    expect(file).toMatchObject({ group: 'new-people', situation: 'Two people.', ran: [{ who: 'Neema, a farmer', goal: 'Hear it', did: 'Neema stopped.', finding: 0 }] });
    expect(usd).toBeCloseTo(1.9);
    expect(JSON.parse(readFileSync(join(out, 'judge.json'), 'utf8')).looked.map((l: { stands: boolean }) => l.stands)).toEqual([true, false]);
  });

  it('writes an empty list when nobody used the app, or when the lead broke', async () => {
    const out = withPictures();
    expect(await judge({ group: 'new-people', out, sessions: [session({ steps: [] })], run: fakeClaude({}), log: quiet })).toMatchObject({ findings: [], leadOk: true });
    expect(await judge({ group: 'new-people', out, sessions: [session()], run: fakeClaude({}), log: quiet })).toMatchObject({ findings: [], leadOk: false });
    expect(JSON.parse(readFileSync(join(out, 'findings.json'), 'utf8')).ran[0].did).toBe('Neema looked and stopped.');
  });
});

describe('a week of new people', () => {
  it('goes on when a phone does not start, and writes what ran', async () => {
    const out = folder(), said: string[] = [];
    const startPhones = async () => { throw new Error('no phone'); };
    const { sessions } = await newPeople({ out, small: true, startPhones, run: fakeClaude({}), log: (l: string) => said.push(l) });
    expect(sessions.map((s: { ended: string }) => s.ended)).toEqual(['failed', 'failed']);
    expect(JSON.parse(readFileSync(join(out, 'findings.json'), 'utf8'))).toMatchObject({ findings: [], ran: [{ ended: 'failed' }, { ended: 'failed' }] });
    expect(JSON.parse(readFileSync(join(out, 'features.json'), 'utf8')).used).toEqual([]);
    expect(said.join('\n')).not.toContain('Luke');
  });
});
