import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { descriptionOf, fileGroup, findingOf, findingsOf, groupLabel, PERSON_LABEL, pictureOf, roomOf, sameTitle } from './app-agents/findings.mjs';
import { GROUPS, MAX_FINDINGS } from './app-agents/groups.mjs';
import { atMost, sessionArgs, sessionEnv } from './app-agents/session.mjs';
import { agentFamily } from './user-issues-text.mjs';
import { FOUND_LABEL } from './watch-model.mjs';

// What the agents that use the app may file (docs/app-agents.md): code holds these rules, whatever an agent wrote.

const finding = (over: Record<string, unknown> = {}) => ({
  title: 'New translators cannot find where to record a passage',
  problem: 'A new translator opens a passage to record it, and 3 of 4 people did not find the button for it.',
  shows: 'Three agents looked at the Study step for 9 steps and stopped.',
  change: 'Say "Record" on the button.', priority: 2, seen: 3, steps: ['1. Open the passage', 'Look for a way to speak'],
  pictures: ['pictures/a.jpg'], proof: { kind: 'pictures', file: null, command: null }, ...over
});
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
function folder() {
  const dir = mkdtempSync(join(tmpdir(), 'findings-'));
  mkdirSync(join(dir, 'pictures'));
  writeFileSync(join(dir, 'pictures/a.jpg'), JPEG);
  return dir;
}
type Issue = { title: string; labels: string[]; description: string; priority: number };
function fakeDoor() {
  const made: Issue[] = [], files: string[] = [];
  return { made, files, door: {
    file: async (name: string) => { files.push(name); return `issue-file:x/${name}`; },
    create: async (issue: Issue) => { made.push(issue); return { issue: `LAN-${900 + made.length}` }; }
  } };
}

describe('a finding', () => {
  it('keeps its words, and is left out when they do not start from a person', () => {
    expect(findingOf(finding())).toMatchObject({ title: 'New translators cannot find where to record a passage', priority: 2, act: 'fix', seen: 3 });
    expect(findingOf(finding({ title: 'Button contrast', problem: 'The CSS is wrong.' }))).toHaveProperty('refused');
    expect(findingOf(finding({ shows: '' }))).toHaveProperty('refused');
    expect(findingOf('no')).toHaveProperty('refused');
  });

  it('is not lost for a few words too many, and is when it is a long story', () => {
    const problem = (words: number) => `A new translator opens a passage. ${'The app says a word here. '.repeat(Math.ceil((words - 6) / 6))}`;
    expect(findingOf(finding({ problem: problem(78) })).refused).toBeUndefined();
    expect(findingOf(finding({ problem: problem(120) })).refused).toContain('words');
  });

  it('never says a word about the hidden look of the app, in any field', () => {
    for (const over of [{ change: 'Open the calculator first.' }, { steps: ['Turn on the Disguise'] }, { shows: 'It looks like a notepad.' }]) {
      expect(findingOf(finding(over))).toHaveProperty('refused');
    }
  });

  it('comes in the order of its priority, then of the agents\' own order', () => {
    const { good } = findingsOf({ findings: [finding({ priority: 3 }), finding({ priority: 1 }), finding({ priority: 3, seen: 9 }), finding({ priority: 'x' })] });
    expect(good.map((f) => [f.priority, f.seen])).toEqual([[1, 3], [3, 3], [3, 9], [3, 3]]);
    expect(findingsOf(null)).toEqual({ good: [], refused: [] });
  });
});

describe('a picture', () => {
  it('is a real one inside the group\'s folder', () => {
    const dir = folder();
    writeFileSync(join(dir, 'pictures/not.jpg'), '<svg/>');
    writeFileSync(join(dir, '..', 'outside.jpg'), JPEG);
    symlinkSync('/etc/hostname', join(dir, 'pictures/link.jpg'));
    expect(pictureOf(dir, 'pictures/a.jpg')?.type).toBe('image/jpeg');
    for (const name of ['pictures/not.jpg', '../outside.jpg', 'pictures/link.jpg', 'pictures/none.jpg', '/etc/hostname']) expect(pictureOf(dir, name), name).toBeNull();
  });
});

describe('filing', () => {
  it('files a finding for the fix team, with its picture and its group', async () => {
    const { door, made, files } = fakeDoor();
    const r = await fileGroup({ group: 'new-people', dir: folder(), raw: { findings: [finding()] }, door, open: [], room: 3, run: 'https://github.com/x' });
    expect(r.filed).toEqual(['LAN-901']);
    expect(files).toEqual(['new-people-1.jpg']);
    expect(made[0]).toMatchObject({ priority: 2, labels: [FOUND_LABEL, groupLabel('new-people')] });
    expect(made[0]!.description).toContain('](issue-file:x/new-people-1.jpg)');
    expect(made[0]!.description).toContain('1. Open the passage\n2. Look for a way to speak');
    // The watch takes it as any issue that another agent found.
    expect(agentFamily({ title: made[0]!.title, labels: made[0]!.labels })).toBe('found');
  });

  it('keeps what only a person can do away from the fix team', async () => {
    const { door, made } = fakeDoor();
    await fileGroup({ group: 'team-followers', dir: folder(), raw: { findings: [finding({ act: 'person' })] }, door, open: [], room: 3 });
    expect(made[0]!.labels).toEqual([PERSON_LABEL, groupLabel('team-followers')]);
    expect(agentFamily({ title: made[0]!.title, labels: made[0]!.labels })).toBeNull();
  });

  it('files at most the room that the week leaves, and nothing that an open issue has', async () => {
    const titles = ['New translators cannot find where to record a passage', 'Reviewers in French cannot see which recording is new', 'A coordinator cannot tell who joined the team', 'Translators offline cannot open a passage they saved'];
    const { door, made } = fakeDoor();
    const raw = { findings: titles.map((title) => finding({ title, pictures: [] })) };
    const r = await fileGroup({ group: 'new-people', dir: folder(), raw, door, open: [{ issue: 'LAN-5', title: 'Research: New translators cannot find where to record passage' }], room: 2 });
    expect(made.map((i) => i.title)).toEqual(titles.slice(1, 3));
    expect(r.said.join(' ')).toContain('LAN-5');
    const now = Date.parse('2027-01-09T06:00:00Z');
    const mine = (createdAt: string) => ({ labels: [groupLabel('new-people')], createdAt });
    expect(roomOf('new-people', [mine('2027-01-08T06:00:00Z'), mine('2027-01-02T05:00:00Z'), { labels: [groupLabel('full-team')], createdAt: '2027-01-08T06:00:00Z' }], now)).toBe(MAX_FINDINGS - 1);
  });

  it('says which issue each finding of the file became, also one that an issue has already', async () => {
    const { door } = fakeDoor();
    const raw = { findings: [
      finding({ title: 'Reviewers in French cannot see which recording is new', priority: 4 }), finding({ shows: '' }), finding({ priority: 1 }),
      finding({ title: 'A coordinator cannot tell who joined the team', priority: 2 }), finding({ title: 'Translators offline cannot open a passage they saved', priority: 3 })
    ] };
    const open = [{ issue: 'LAN-7', title: 'A coordinator cannot tell who joined the team' }];
    const first = await fileGroup({ group: 'new-people', dir: folder(), raw, door, open, room: 2 });
    // The fifth place of the file came third by its priority; the first one had no room left.
    expect(first.issues).toEqual([null, null, 'LAN-901', 'LAN-7', 'LAN-902']);
    // The job run again: no room, nothing new, and the same ids.
    const again = await fileGroup({ group: 'new-people', dir: folder(), raw, door, open, room: 0 });
    expect([again.filed, again.issues]).toEqual([[], first.issues]);
    expect((await fileGroup({ group: 'new-people', dir: folder(), raw: null, door, open: [], room: 3 })).issues).toEqual([]);
  });

  it('goes on with the others when the door refuses one', async () => {
    const { door, made } = fakeDoor();
    let first = true;
    const flaky = { ...door, create: async (i: Issue) => { if (first) { first = false; throw new Error('503'); } return door.create(i); } };
    const raw = { findings: [finding(), finding({ title: 'Reviewers in French cannot see which recording is new' })] };
    const r = await fileGroup({ group: 'new-people', dir: folder(), raw, door: flaky, open: [], room: 3 });
    expect(made).toHaveLength(1);
    expect(r.said.join(' ')).toContain('503');
  });

  it('reads two titles as one problem only when nearly all their words are the same', () => {
    expect(sameTitle('Translators cannot find the Record button', 'Translators cannot find the record button.')).toBe(true);
    expect(sameTitle('Translators cannot find the Record button', 'Reviewers cannot find the Play button')).toBe(false);
    expect(sameTitle('', '')).toBe(false);
    expect(sameTitle('10 people of Team NS worked on one day, then stopped', '10 people of Team K worked on one day, then stopped')).toBe(false);
    expect(sameTitle('The team of a village stopped on one day', 'The team in a village stopped on one day')).toBe(true);
  });

  it('names each group, and shows the test that proves a loss', () => {
    for (const g of Object.keys(GROUPS)) expect(descriptionOf(g, { ...findingOf(finding()) as object }, {})).toContain(GROUPS[g as keyof typeof GROUPS].name);
    const f = findingOf(finding({ proof: { kind: 'test', file: 'tests/a.test.ts', command: 'npx vitest run a' } }));
    expect(descriptionOf('problem-makers', f, { test: 'it("x")' })).toMatch(/`npx vitest run a`[\s\S]*it\("x"\)/);
  });
});

// The step "File the findings" of app-agents.yml, as GitHub runs it, on the files as actions/download-artifact leaves
// them: a folder for each group, but with one group alone ("Only this group") its files with no folder (LAN-759).
describe('the findings of a run', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const workflow = readFileSync(join(root, '.github/workflows/app-agents.yml'), 'utf8');
  const step = /- name: File the findings\n[\s\S]*?run: \|\n((?: {10}.*\n)+)/.exec(workflow)?.[1] ?? '';

  function run(groups: string[], named = (group: string) => group) {
    const temp = mkdtempSync(join(tmpdir(), 'agents-run-'));
    for (const group of groups) {
      const dir = groups.length === 1 ? join(temp, 'found') : join(temp, 'found', `app-agents-${group}`);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'findings.json'), JSON.stringify({ group: named(group), ran: [], findings: [finding({ pictures: [] })] }));
    }
    expect(step).toContain('findings.mjs file');
    const out = execFileSync('bash', ['-e', '-c', step.replaceAll('node scripts/', `node ${join(root, 'scripts')}/`)], {
      cwd: temp, encoding: 'utf8', env: { ...process.env, RUNNER_TEMP: temp, DRY: '--dry-run', GITHUB_STEP_SUMMARY: '' }
    });
    return { out, temp };
  }

  it('are filed when one group ran alone, and its sessions find their folder', () => {
    const { out, temp } = run(['full-team']);
    expect(out).toContain('A full team: 1 filed');
    expect(existsSync(join(temp, 'by-group/full-team/findings.json'))).toBe(true);
  });

  it('are read for each group when more than one ran', () => {
    const { out } = run(['full-team', 'new-people']);
    expect(out).toContain('A full team: ');
    expect(out).toContain('New people: 1 filed');
  });

  it('are not filed when the files name no group of ours', () => {
    for (const name of ['../out', 'constructor']) expect(run(['full-team'], () => name).out, name).toContain('No group left findings');
  });
});

describe('a session', () => {
  it('gets the Claude token and what the caller names, never the job\'s other secrets', () => {
    const job = { PATH: '/bin', HOME: '/home/x', CLAUDE_CODE_OAUTH_TOKEN: 'c', GITHUB_ACTIONS: 'true', GITHUB_TOKEN: 'g', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'o', SUPABASE_SERVICE_ROLE_KEY: 's' };
    expect(Object.keys(sessionEnv({ PHONE_KEY: 'k' }, job)).sort()).toEqual(['CI', 'CLAUDE_CODE_OAUTH_TOKEN', 'DISABLE_AUTOUPDATER', 'HOME', 'PATH', 'PHONE_KEY']);
    // In a job with no token, still nothing of the job's.
    expect(sessionEnv({}, { ...job, CLAUDE_CODE_OAUTH_TOKEN: '' })).not.toHaveProperty('GITHUB_TOKEN');
  });

  it('may use only the tools it is given', () => {
    const args = sessionArgs({ prompt: 'p', system: 's', tools: ['Read(//out/**)', 'Bash(node /x/phone.mjs:*)'], addDirs: ['/out'] });
    expect(args[args.indexOf('--tools') + 1]).toBe('Read,Bash');
    expect(args).toContain('Bash(node /x/phone.mjs:*)');
    expect(args[args.indexOf('--permission-mode') + 1]).toBe('dontAsk');
    expect(sessionArgs({ prompt: 'p', tools: [] })).not.toContain('--allowedTools');
  });

  it('may not have a tool that reads or writes everywhere', () => {
    for (const t of ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'Bash']) expect(() => sessionArgs({ prompt: 'p', tools: ['Read(//out/**)', t] })).toThrow(`have ${t} with no path`);
  });

  it('runs side by side with the others, up to a limit, and answers in order', async () => {
    let now = 0, most = 0;
    const out = await atMost(2, [3, 1, 2, 0].map((n) => async () => { most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, n * 3)); now--; return n; }));
    expect(out).toEqual([3, 1, 2, 0]);
    expect(most).toBe(2);
  });
});
