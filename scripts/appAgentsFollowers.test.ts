import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { foundFixProblems } from './card-words.mjs';
// @ts-expect-error plain JS, run by the job without a build
import { findingOf } from './app-agents/findings.mjs';
// @ts-expect-error plain JS, run by the job without a build
import { sessionArgs, sessionEnv } from './app-agents/session.mjs';
// @ts-expect-error plain JS, run by the job without a build
import { chartHtml } from './app-agents/team-followers-chart.mjs';
// @ts-expect-error plain JS, run by the job without a build
import { actsOf, chooseTeams, factFaults, factsOf, isOurTest, letterOf, MAX_ALONE, mondayOf, MOST_PHONES, newestVersions, overview, peopleOf, reasonOf } from './app-agents/team-followers-facts.mjs';
// @ts-expect-error plain JS, run by the job without a build
import { ORGS_SQL, TEST_NAME } from './app-agents/team-followers-read.mjs';
// @ts-expect-error plain JS, run by the job without a build
import { didOf, filed, numbersNotIn, pageOf, placesIn, proposalOf, screensOf, toolsIn, wordFaults } from './app-agents/team-followers.mjs';
// @ts-expect-error plain JS, run by the job without a build
import { GUIDE, leadPrompt, mendPrompt, secondPrompt, teamPrompt } from './app-agents/team-followers-words.mjs';

/**
 * The team followers (scripts/app-agents/team-followers.mjs): what code decides, never Claude. That only counts reach
 * Claude, which teams get a look, and that nothing names a team. Every person, team and number here is invented.
 */
const DAY = 86_400_000, NOW = Date.parse('2027-03-18T12:00:00Z');
const at = (iso: string) => Date.parse(`${iso}T10:00:00Z`) / 1000;
const own = new Set(['staff']);
type Did = [type: string, id: string, by: string, at: number, stream: string];
const did = (type: string, command: string, by: string, day: string): Did => [`v1.${type}`, `${command}:0`, by, at(day), 'lang'];

const member = (p: string, role = 'translator', over = {}) => ({ p, role, at: String(at('2027-02-02') * 1000), removed: false, account: true, ...over });
const phone = (p: string, over = {}) => ({ p, os: 'android', version: '2027.201.10 (300)', channel: 'production', from: at('2027-02-02'), seen: at('2027-02-10'), waiting: null, oldestMin: null, lost: 0, ...over });
/** A team of three that recorded for one week in February and then stopped, with one of us in it. */
const team = (over = {}) => ({
  members: [member('p1', 'org_admin'), member('p2'), member('p3', 'a role the team made'), member('staff', 'org_admin'), member('old', 'translator', { account: false })],
  did: [did('LanguageAdded', 'c0', 'p1', '2027-02-02'), did('TemplateSelected', 'c1', 'p1', '2027-02-02'), did('StudyStepMarked', 'c2', 'p2', '2027-02-03'),
    did('TakeComposed', 'c3', 'p2', '2027-02-03'), did('TakeComposed', 'c4', 'p2', '2027-02-04'), did('TakeSubmitted', 'c5', 'p2', '2027-02-04'), did('TakeComposed', 'c6', 'staff', '2027-03-17')],
  units: [['take', 'take:c3', 'unit1'], ['take', 'take:c4', 'unit2'], ['submission', 'take:c5', 'unit2']],
  languages: [{ id: 'lang', at: null, work: { not_started: 8, drafting: 1, in_review: 1, feedback: 0, done: 0 }, total: 10, days: [['2027-02-04', 1, 0]], answers: 0, requests: 0, steps: [{ gate: false, waiting: 1 }], missing: 0 }],
  old: { recordings: 0, lastDay: null, weeks: [] },
  invites: [{ at: at('2027-02-02'), over: true, group: true, used: 2 }, { at: at('2027-02-02'), over: true, group: true, used: 0 }],
  opened: [['p2', '2027-02-01', 1, 3], ['staff', '2027-03-15', 1, 1]],
  syncs: [['p2', '2027-02-01', 'offline', null, null, 4], ['p2', '2027-02-01', 'error', 'http504', 'ServerError', 2]],
  faults: [['p2', '2027-02-01', 'error', 'recorder: start', null, 'TypeError', 1], ['p2', '2027-02-01', 'expected', 'update check', 'offline', 'Error', 90], ['p3', '2027-02-01', 'error', 'Ana Souza', 'Ana Souza', 'Ana', 1]],
  measured: [['p2', '2027-02-01', 'micRefused', 1], ['p2', '2027-02-01', 'takes', 9]],
  phones: [phone('p1'), phone('p2', { waiting: 2, oldestMin: 2 * 1440 }), phone('staff')], told: [['p2', '2027-02-04']], ...over
});
const places = new Set(['recorder: start']);
const facts = (over = {}) => factsOf({ letter: 'C', made: '2027-02-02', raw: team(over), own, places }, NOW);

describe('the counts of a team', () => {
  it('say what the team did by week and by day, without our own accounts', () => {
    const f = facts();
    expect(f.people).toMatchObject({ withAccount: 3, ours: 1, neverSignedIn: 1, reached: { joined: 3, studied: 1, recorded: 1, finished: 1, checked: 0 }, daysToFirstRecording: 1 });
    expect(f.weeks[0]).toMatchObject({ week: '2027-02-01', over: true, newPeople: 3, worked: 1, studied: 1, recorded: 2, finished: 1, syncsOffline: 4, syncsFailed: 2 });
    // Our own recording of yesterday is nobody's work.
    expect(f.weeks.at(-1)).toMatchObject({ week: '2027-03-15', over: false, recorded: 0, openedTheApp: 0 });
    expect(f.days.map((d: { day: string }) => d.day)).toEqual(['2027-02-04', '2027-02-03', '2027-02-02']);
    expect(f.invites).toMatchObject({ total: 2, used: 1, neverUsed: 1, peopleJoined: 2, lastMade: '2027-02-02' });
    expect(f.uploads).toEqual({ phones: 1, files: 2, oldestDays: 2, lostFiles: 0 });
    expect(f.toldUs).toEqual({ times: 1, people: 1, days: ['2027-02-04'] });
  });
  it('say on which days accounts were taken out, because a second account of one person is no person who left', () => {
    const f = facts({ members: [member('p1', 'org_admin'), member('p2'), member('p4', 'translator', { removed: true, gone: String(at('2027-02-03') * 1000) })] });
    expect(f.people).toMatchObject({ withAccount: 2, left: 1, leftOn: ['2027-02-03'], reached: { joined: 3 } });
  });
  it('begin when the team was made, and say how long passages wait where', () => {
    const f = facts();
    expect(f.weeks).toHaveLength(7);
    expect(f.waits).toEqual([{ at: 'draft', passages: 1, newestDays: 43, middleDays: 43, longestDays: 43 }, { at: 'check', passages: 1, newestDays: 42, middleDays: 42, longestDays: 42 }]);
    expect(f.passages).toMatchObject({ draft: 1, waitForCheck: 1, deletedAgain: 0 });
  });
  it('count a recording that was deleted since as deleted, and not as one that waits', () => {
    const f = facts({ languages: [{ ...team().languages[0], work: { not_started: 10, drafting: 0, in_review: 0, feedback: 0, done: 0 } }] });
    expect(f.waits).toEqual([]);
    expect(f.passages.deletedAgain).toBe(2);
  });
  it('leave out what fails on every phone with no internet', () => {
    expect(facts().failures.map((x: { kind: string; code: string }) => `${x.kind} ${x.code}`)).toEqual(['error TypeError', 'error no code', 'sync http504', 'audio mic_refused']);
  });
  it('mark the weeks of Christmas and New Year', () => {
    const f = factsOf({ letter: 'C', made: '2027-02-02', raw: team(), own, places }, Date.parse('2028-01-05T12:00:00Z'));
    expect(f.weeks.filter((w: { holiday?: string }) => w.holiday).map((w: { week: string; holiday: string }) => [w.week, w.holiday])).toEqual([['2027-12-20', 'Christmas'], ['2027-12-27', 'New Year']]);
  });
});

describe('the check before Claude reads the counts', () => {
  it('passes numbers, dates, versions, codes and words of ours', () => {
    expect(factFaults({ ...facts(), why: 'stopped', newest: newestVersions([team()]) }, places)).toEqual([]);
  });
  it('never lets a name or a place of a phone through, also where our phones sent one', () => {
    expect(JSON.stringify(facts())).not.toMatch(/Ana|Souza|p1|p2|staff|lang\b|unit1|a role the team made/);
  });
  it.each([
    ['a name', { people: { byRole: [{ role: 'Ana', people: 1 }] } }], ['an email', { why: 'ana@example.org' }], ['a sentence', { failures: [{ place: 'the river village' }] }],
    ['an id', { team: '0b7f3a4e-0000-4000-8000-000000000000' }], ['a place that our code does not have', { failures: [{ place: 'my phone' }] }], ['a name as a code', { failures: [{ code: 'Maria' }] }],
    ['a name in capitals', { failures: [{ code: 'MARIA' }] }], ['a phone number', { why: '555 010 4477' }], ['a name as a key', { people: { Ana: 1 } }], ['a key that is not ours', { people: { ana: 1 } }], ['a number that is none', { today: NaN }]
  ])('refuses %s, and does not repeat it', (_, bad) => {
    const faults = factFaults(bad, places);
    expect(faults).toHaveLength(1);
    expect(faults[0]).not.toMatch(/ana|maria|river|555|0b7f|my phone/i);
  });
});

describe('a real team', () => {
  it('is not one where most of the work is ours', () => {
    expect(isOurTest(team(), own)).toBe(false);
    expect(isOurTest(team({ did: [did('TakeComposed', 'a', 'staff', '2027-02-02'), did('TakeComposed', 'b', 'p1', '2027-02-02')] }), own)).toBe(true);
    expect(isOurTest(team({ did: [] }), own)).toBe(false);
  });
  it('is not one whose own name says that it is a test (LAN-724)', () => {
    // Postgres matches the name; JavaScript writes the same class of letters another way.
    const says = (name: string) => new RegExp(TEST_NAME.replaceAll('[:alpha:]', '\\p{L}'), 'iu').test(name);
    for (const test of ['Partner Test Org (development)', 'TEST ORG', 'test_org', 'Test01', 'Lake Testing', 'Teste', 'Nov 30 demo', 'Sample 2', 'Essai Bénin', 'Prueba']) expect(says(test), test).toBe(true);
    for (const team of ['River Language Development Project', 'Old Testament Team', 'Contest of Songs', 'Training Center North', 'Démocratie', 'Testé']) expect(says(team), team).toBe(false);
    // The name is read where words we may not see are hidden, and only a yes or a no comes out.
    expect(ORGS_SQL).toContain('masked.org_names');
    expect(ORGS_SQL).not.toMatch(/'name'/);
  });
  it('has people, not machines that test', () => {
    const phones = Array.from({ length: MOST_PHONES + 1 }, () => phone('p1'));
    expect(peopleOf(team({ phones }), own).map((p: { p: string }) => p.p)).toEqual(['p2', 'p3']);
  });
  it("counts people of old LangQuest from the day they came here, not from the day they joined there", () => {
    const raw = team({ members: [member('p1', 'org_admin', { at: '1600000000000' }), member('p2', 'translator', { at: '1600000000000' })], phones: [phone('p2', { from: at('2027-03-01') })] });
    expect(peopleOf(raw, own, '2027-02-02').map((p: { at: number }) => new Date(p.at).toISOString().slice(0, 10))).toEqual(['2027-02-02', '2027-03-01']);
  });
  it('keeps its letter while others come, and no letter is a word', () => {
    expect([0, 1, 19, 20, 21, 419, 420].map(letterOf)).toEqual(['B', 'C', 'Z', 'BB', 'BC', 'ZZ', 'BBB']);
    expect(new Set(Array.from({ length: 2000 }, (_, n) => letterOf(n))).size).toBe(2000);
  });
});

describe('why a team gets a look', () => {
  const work = (days: string[], what = 'recorded') => days.map((d) => ({ what, by: 'p1', at: at(d) * 1000 }));
  const people = [{ p: 'p1', at: at('2027-01-04') * 1000 }];
  const why = (acts: unknown[], now = NOW, languages: unknown[] = [{ total: 5 }]) => reasonOf({ acts, people, languages }, now);
  it('it stopped two weeks ago or more', () => {
    expect(why(work(['2027-03-04']))).toEqual({ reason: 'stopped', since: '2027-03-04', quietDays: 14 });
    expect(why(work(['2027-03-05'])).reason).toBe('going');
  });
  it('it never recorded, and how far it came', () => {
    expect(why([], NOW, [])).toMatchObject({ reason: 'never started', gotTo: 'no language', since: '2027-01-04' });
    expect(why([], NOW, [{ total: 0 }]).gotTo).toBe('no content chosen');
    expect(why([]).gotTo).toBe('set up');
    expect(why(work(['2027-02-01'], 'studied')).gotTo).toBe('studied');
    expect(why([], Date.parse('2027-01-10')).reason).toBe('going');
  });
  it('it does less than half of what it did', () => {
    const usual = Array.from({ length: 24 }, (_, i) => new Date(Date.parse('2027-02-05') + i * DAY).toISOString().slice(0, 10));
    expect(why(work([...usual, '2027-03-10'])).reason).toBe('fell');
    expect(why(work([...usual, ...Array(8).fill('2027-03-10')])).reason).toBe('going');
  });
  it('setting up a language is no work', () => {
    expect(why([...work(['2027-02-01']), ...work(['2027-03-16'], 'template')]).reason).toBe('stopped');
  });

  const teams = (n: number, over = {}) => Array.from({ length: n }, (_, i) => ({ letter: letterOf(i), n: i, people: 3, reason: 'stopped', was: 'stopped', ...over }));
  it('first those whose reason is new, then the quiet ones in turn, each once in four weeks', () => {
    const chosen = chooseTeams([...teams(8), { letter: 'NEW', n: 90, people: 2, reason: 'stopped', was: 'going' }, { letter: 'FINE', n: 91, people: 9, reason: 'going', was: 'going' }], NOW);
    expect(chosen[0]).toMatchObject({ letter: 'NEW', fresh: true });
    expect(chosen).toHaveLength(3);
    const month = [0, 1, 2, 3].flatMap((w) => chooseTeams(teams(8), NOW + w * 7 * DAY).map((t: { letter: string }) => t.letter));
    expect(month.sort()).toEqual(teams(8).map((t) => t.letter).sort());
  });
  it('at most 8, and few people who are alone', () => {
    expect(chooseTeams(teams(20, { was: 'going' }), NOW)).toHaveLength(8);
    const alone = chooseTeams([...teams(3, { was: 'going' }), ...teams(9, { was: 'going', people: 1 })], NOW);
    expect(alone.map((t: { people: number }) => t.people)).toEqual([3, 3, 3, ...Array(MAX_ALONE).fill(1)]);
  });
  it('the lead gets the counts of all teams', () => {
    const all = overview([{ people: 1, reason: 'never started', gotTo: 'set up', invites: 1 }, { people: 1, reason: 'going' }, { people: 4, reason: 'stopped' }]);
    expect(all.onePerson).toMatchObject({ teams: 2, going: 1, madeInvites: 1 });
    expect(all.morePeople.reached).toContainEqual({ reason: 'stopped', teams: 1 });
    expect(factFaults(all)).toEqual([]);
  });
});

describe('what a session may touch', () => {
  it('its own folder, and nothing of the job that holds the read token', () => {
    const args = sessionArgs({ prompt: 'x', tools: toolsIn('/tmp/f/team-C') });
    expect(args[args.indexOf('--tools') + 1]).toBe('Read,Write,Edit');
    // A tool's plain name would allow every file of the machine.
    expect(args.slice(args.indexOf('--allowedTools') + 1, args.indexOf('--permission-mode'))).toEqual(['Read(//tmp/f/team-C/**)', 'Write(//tmp/f/team-C/**)', 'Edit(//tmp/f/team-C/**)']);
    const env = sessionEnv({}, { GITHUB_ACTIONS: 'true', CLAUDE_CODE_OAUTH_TOKEN: 'c', PATH: '/bin', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'secret', ACTIONS_ID_TOKEN_REQUEST_URL: 'https://x', GITHUB_TOKEN: 'g', CLAUDE_READ_TOKEN: 'r' });
    expect(Object.keys(env).filter((k) => /ACTIONS|GITHUB|READ/.test(k))).toEqual([]);
  });
  it('the prompts name the files, because a session cannot list a folder', () => {
    for (const text of [leadPrompt(5, ['C', 'D']), secondPrompt(['C', 'D']), mendPrompt(['C', 'D'])]) expect(text).toContain('team-D/facts.json');
    expect(teamPrompt('C', 'its people stopped')).toContain('Team C');
    // Every number that a session gets has its meaning in the guide or a name that says it.
    expect(GUIDE).toMatch(/deletedAgain/);
  });
  it('the screens it reads are those of the work', () => {
    const screens = screensOf(readFileSync(join(__dirname, '../docs/ux/screen-path.md'), 'utf8'));
    expect(screens).toMatch(/^## Doing the work/);
    expect(screens).not.toMatch(/## Account|App icon/);
  });
});

describe('a finding', () => {
  const raw = { teams: ['Team C'], act: 'help', title: 'The translators of Team C recorded for two days, then stopped', problem: 'The translators of Team C recorded 2 passages on 3 and 4 February 2027. Nobody has recorded since.',
    shows: '2 recordings in the week of 1 February, and none after.', change: 'Ask the admin who records next.', priority: 3, certainty: 'likely', picture: { team: 'Team C', measure: 'recorded', says: 'The team recorded in one week, and nobody recorded after that week.' } };
  const letters = new Map([['C', {}], ['D', {}]]);
  it('is read with its letters, and one of no followed team is left out', () => {
    expect(proposalOf(raw, letters)).toMatchObject({ teams: ['C'], act: 'help', picture: { team: 'C', measure: 'recorded' } });
    expect(proposalOf({ ...raw, teams: ['Team X'] }, letters)).toBeNull();
    expect(proposalOf({ ...raw, act: 'nothing' }, letters)).toBeNull();
    expect(proposalOf({ ...raw, picture: { team: 'Team C', measure: 'title', says: 'x' } }, letters).picture).toBeNull();
  });
  it('for a person of our staff goes to a person, with the address of the team and never its name', () => {
    const f = filed(proposalOf(raw, letters), { orgOf: () => 'org-0b7f3a4e-0000-4000-8000-000000000000', picture: 'pictures/weeks-1.jpg' });
    expect(f).toMatchObject({ act: 'person', priority: 3, pictures: ['pictures/weeks-1.jpg'], proof: { kind: 'counts' } });
    expect(f.shows).toContain('Team C: https://app.langquest.org/ops-dashboard/org/org-0b7f3a4e-0000-4000-8000-000000000000');
    expect(findingOf(f).refused).toBeUndefined();
    expect(filed(proposalOf({ ...raw, act: 'app' }, letters), { orgOf: () => '' }).act).toBe('fix');
  });
  it('holds no id that is made of words, which could be the name of a team', () => {
    expect(pageOf('org-v2-0b7f3a4e-0000-4000-8000-000000000000')).toMatch(/^https:/);
    expect(pageOf('org-river-village')).toBe('');
  });
  it('is mended when its words break the standard, or its picture names a team', () => {
    expect(foundFixProblems(raw)).toEqual([]);
    expect(wordFaults(proposalOf(raw, letters))).toEqual([]);
    expect(wordFaults(proposalOf({ ...raw, picture: { ...raw.picture, says: 'Team C stopped.' } }, letters))).toHaveLength(1);
    expect(wordFaults(proposalOf({ ...raw, change: 'Write to ana@example.org.' }, letters))).toHaveLength(1);
  });
  it('gets its numbers checked against the counts, and not its dates', () => {
    expect(numbersNotIn(raw, facts())).toEqual([]);
    expect(numbersNotIn({ ...raw, shows: '77 recordings since 2027-02-03 on version 2027.201.10 (300).' }, facts())).toEqual([77]);
  });
  it('and the record of a look says only numbers that the counts have', () => {
    expect(didOf('3 people joined, and 1 recorded.', facts())).toBe('3 people joined, and 1 recorded.');
    for (const bad of ['99 people joined.', undefined, 'Write to ana@example.org.', 'x'.repeat(301)]) {
      expect(didOf(bad, facts())).toBe('3 people joined, 1 opened a language, 1 studied and 1 recorded. The last day with work was 2027-02-04.');
    }
  });
});

describe('the picture', () => {
  const weeks = facts().weeks;
  it('shows one number for each week, with its sentence as text', () => {
    const html = chartHtml({ says: 'Nobody recorded after <one> week.', measure: 'recorded', weeks });
    expect(html).toContain('&lt;one&gt;');
    expect(html.match(/class="week"/g)).toHaveLength(weeks.length);
    expect(html).toContain('not over yet');
    expect(html).not.toMatch(/Team/);
  });
});

describe('the names of places where something fails', () => {
  const dir = mkdtempSync(join(tmpdir(), 'places-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  it('count only when our own code has them', () => {
    mkdirSync(join(dir, 'a'));
    writeFileSync(join(dir, 'a', 'x.ts'), "reportError('recorder: start', e);");
    expect([...placesIn(new Set(['recorder: start', 'Ana Souza']), [dir])]).toEqual(['recorder: start']);
  });
});

it('weeks start on Monday, as on the dashboard', () => {
  expect(new Date(mondayOf(NOW)).toISOString()).toBe('2027-03-15T00:00:00.000Z');
  expect(actsOf(team(), own)).toHaveLength(6);
});
