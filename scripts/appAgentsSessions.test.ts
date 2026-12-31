import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FILED_FILE } from './app-agents/findings.mjs';
import { clean, countsOf, keepPictures, recordOf, send } from './app-agents/sessions.mjs';
import { pathBeside } from './testFiles';

// The brief record of each session that goes to the ops dashboard (docs/app-agents.md, "Each session on the dashboard").
// That the door takes what this makes is in apps/web/test/agentRuns.test.ts.

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const session = (over: Record<string, unknown> = {}) => ({
  who: 'Neema, a new translator who reads only Swahili', goal: 'Say Ruth chapter 1', ended: 'stopped', steps: 14, minutes: 6.24,
  did: 'Neema opened the passage. She did not find the button to speak.', features: ['record-passage', 'hear-the-bible'], finding: 0, picture: 'pictures/a.jpg', ...over
});
const raw = (over: Record<string, unknown> = {}) => ({
  group: 'new-people', situation: 'Two villages share one phone.', ran: [session(), session({ who: 'Juma', ended: 'done', finding: null, picture: null })],
  findings: [{ title: 'New translators cannot find where to record' }], ...over
});

describe('an agent\'s words', () => {
  it('are one line, cut at a word, with no address of a person or a page', () => {
    expect(clean('  She\nopened\u0000 it. ', 100)).toBe('She opened it.');
    expect(clean('She wrote to neema@example.com, then opened https://example.com/a?b=c. She stopped.', 200)).toBe('She wrote to an email address, then opened a link. She stopped.');
    expect(clean('one two three four', 12)).toBe('one two…');
    expect(clean('x'.repeat(20), 10)).toHaveLength(10);
    // Never half a letter: the database refuses it.
    expect(clean('ab😀😀', 4)).toBe('ab…');
    for (const nothing of ['', ' \n ', null, undefined, 7, {}]) expect(clean(nothing, 10)).toBeNull();
  });

  it('are left out when they are about the part of the app that agents leave alone', () => {
    expect(clean('She opened the calculator.', 100)).toBeNull();
    const { record } = recordOf('new-people', raw({ ran: [session({ did: 'It looks like a Notepad.' })], findings: [{ title: 'The calculator' }] }), ['LAN-1']);
    expect(record.sessions[0]).toMatchObject({ did: null, finding: null });
    expect(record.findings).toEqual([]);
  });
});

describe('a group\'s record', () => {
  it('has each session, and the issue its finding became', () => {
    const { record, left } = recordOf('new-people', raw(), ['LAN-901']);
    expect(left).toBe(0);
    expect(record).toMatchObject({ group: 'new-people', situation: 'Two villages share one phone.', findings: [{ title: 'New translators cannot find where to record', issue: 'LAN-901' }] });
    expect(record.sessions[0]).toEqual({
      who: 'Neema, a new translator who reads only Swahili', goal: 'Say Ruth chapter 1', ended: 'stopped', steps: 14, minutes: 6.2,
      did: 'Neema opened the passage. She did not find the button to speak.', features: ['record passage', 'hear the Bible'], finding: 0, picture: 'pictures/a.jpg', look: null
    });
    expect(record.sessions[1]).toMatchObject({ who: 'Juma', ended: 'done', finding: null });
  });

  it('reads what an older or a careless group wrote', () => {
    const bare = { who: 'A', goal: 'a', ended: 'failed' };
    const { record, left } = recordOf('problem-makers', { ran: [bare, { ...bare, ended: 'won' }, null, 'x', { ...bare, who: '' }, { ...bare, steps: -1, minutes: 'long', features: 'all', finding: 4, look: 'https://example.com' }] });
    expect(left).toBe(4);
    expect(record).toEqual({ group: 'problem-makers', situation: null, findings: [], sessions: [0, 1].map(() => ({ ...bare, steps: null, minutes: null, did: null, features: [], finding: null, picture: null, look: null })) });
    expect(recordOf('new-people', null)).toEqual({ record: { group: 'new-people', situation: null, findings: [], sessions: [] }, left: 0 });
    expect(recordOf('new-people', { ran: Array.from({ length: 70 }, () => bare) })).toMatchObject({ left: 10 });
  });

  it('keeps each session with its own finding when an earlier finding has no title', () => {
    const { record } = recordOf('full-team', raw({ findings: [{ title: '' }, { title: 'Reviewers cannot see what is new' }], ran: [session({ finding: 0 }), session({ finding: 1 })] }), ['LAN-1', 'LAN-2']);
    expect(record.findings).toEqual([{ title: 'Reviewers cannot see what is new', issue: 'LAN-2' }]);
    expect(record.sessions.map((s: { finding: number | null }) => s.finding)).toEqual([null, 0]);
  });

  it('links a team that was followed to its own page on the dashboard, and nowhere else', () => {
    const look = 'https://app.langquest.org/ops-dashboard/org/org-0a1b2c3d';
    const lookOf = (v: unknown) => recordOf('team-followers', { ran: [session({ look: v })] }).record.sessions[0].look;
    expect(lookOf(look)).toBe(look);
    for (const bad of [`${look}?x=1`, 'https://example.com/ops-dashboard/org/org-1', `javascript:${look}`, 7]) expect(lookOf(bad)).toBeNull();
  });
});

describe('sending', () => {
  function folder() {
    const dir = mkdtempSync(join(tmpdir(), 'sessions-'));
    mkdirSync(join(dir, 'pictures'));
    writeFileSync(join(dir, 'pictures/a.jpg'), JPEG);
    writeFileSync(join(dir, 'pictures/not.jpg'), '<svg/>');
    return dir;
  }

  it('keeps a session\'s picture, and the session when its picture is no good', async () => {
    const names: string[] = [];
    const { record } = recordOf('new-people', raw({ ran: [session(), session({ picture: 'pictures/not.jpg' }), session({ picture: '../../x.jpg' }), session({ picture: null }), session()] }));
    let n = 0;
    const door = { file: async (name: string) => { names.push(name); if (++n === 2) throw new Error('503'); return `issue-file:lan/00/${name}`; } };
    expect(await keepPictures(record, folder(), door)).toEqual({ kept: 1, missed: 3 });
    expect(record.sessions.map((s: { picture: string | null }) => s.picture)).toEqual(['lan/00/session-new-people-1.jpg', null, null, null, null]);
    expect(names).toEqual(['session-new-people-1.jpg', 'session-new-people-5.jpg']);
  });

  it('tries again when the door does not answer, and says the door\'s reason when it refuses', async () => {
    const { record } = recordOf('new-people', raw());
    const answers = [new Response('x', { status: 503 }), null, Response.json({ kept: 2 })];
    let calls = 0;
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      expect(JSON.parse(String(init.body)).group).toBe('new-people');
      const a = answers[calls++];
      if (!a) throw new Error('no network');
      return a;
    }) as unknown as typeof fetch;
    expect(await send(record, { fetchImpl, token: 't', waitMs: 0 })).toBe(2);
    expect(calls).toBe(3);
    let asked = 0;
    const no = (async () => { asked++; return Response.json({ error: 'sessions[0].who: no link' }, { status: 400 }); }) as unknown as typeof fetch;
    await expect(send(record, { fetchImpl: no, token: 't', waitMs: 0 })).rejects.toThrow('400: sessions[0].who: no link');
    expect(asked).toBe(1);
  });

  it('says in the public log only how many', () => {
    const { record } = recordOf('new-people', raw());
    expect(countsOf(record, 1, { kept: 1, missed: 0 })).toBe('New people: 2 sessions (1 done, 1 stopped), 1 left out: who, goal or ended is not as docs/app-agents.md says, 1 picture');
    const dir = mkdtempSync(join(tmpdir(), 'sessions-all-'));
    mkdirSync(join(dir, 'new-people/pictures'), { recursive: true });
    writeFileSync(join(dir, 'new-people/pictures/a.jpg'), JPEG);
    writeFileSync(join(dir, 'new-people/findings.json'), JSON.stringify(raw()));
    writeFileSync(join(dir, FILED_FILE), JSON.stringify({ 'new-people': ['LAN-901'] }));
    const out = execFileSync(process.execPath, [pathBeside('app-agents/sessions.mjs', import.meta.url), 'send', dir, '--dry-run'], { encoding: 'utf8' });
    expect(out).toBe('New people: 2 sessions (1 done, 1 stopped), 1 picture, not sent (--dry-run).\n');
  });
});
