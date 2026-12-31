import { describe, expect, it } from 'vitest';
import { GROUPS as AGENT_GROUPS } from '../../../scripts/app-agents/groups.mjs';
import { page } from '../src/page';
import { AGENT_SESSIONS_LOGIC } from '../src/pageAgentSessions';
import type { AgentRunRecord } from '../src/sources/agentRuns';

// Caleb Koster, 2026-12-31: "There should be a brief record of each session that agents run through in the dashboard
// somewhere appropriate" (docs/app-agents.md, "Each session on the dashboard"). That no field can become page code is
// in renderText.test.ts.

const html = await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'k' }, 'n').text();
const slice = (from: string, to: string) => { const a = html.indexOf(from); return html.slice(a, html.indexOf(to, a)); };
const logic = new Function(`
  ${slice('const esc = ', '\nconst KEY')}
  ${slice('// ---- formatting', '// ---- the session')}
  const outLink = (href, words) => '<a href="' + esc(href) + '">' + words + '</a>';
  ${AGENT_SESSIONS_LOGIC}
  return { agentSessionsHtml, agRuns, AG_GROUPS };
`)() as { agentSessionsHtml(d: unknown): string; agRuns(d: unknown): { run: number; fresh: boolean; groups: { group: string }[] }[]; AG_GROUPS: string[][] };
const text = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

type Session = AgentRunRecord['sessions'][number];
const session = (over: Partial<Session> = {}): Session => ({
  n: 1, who: 'Neema, a new translator', goal: 'Say Ruth chapter 1', ended: 'stopped', steps: 14, minutes: 6.2, did: 'Neema did not find the button.', features: ['record passage', 'hear the Bible'],
  finding: 0, picture: 'lan/0a1b/session-new-people-1.jpg', look: null, ...over
});
const record = (over: Partial<AgentRunRecord> = {}): AgentRunRecord => ({
  run: 51, group: 'new-people', at: '2027-01-02T07:40:00Z', situation: 'Two villages share one phone.', findings: [{ title: 'New translators cannot find where to record', issue: 'LAN-901' }],
  sessions: [session(), session({ n: 2, who: 'Juma', ended: 'done', finding: null, picture: null })], ...over
});

describe('the page Agent sessions', () => {
  it('says for each group how its sessions ended, the situation and what it found, with the issue as a link', () => {
    const out = logic.agentSessionsHtml([record()]);
    expect(text(out)).toContain('2 sessions: 1 done, 1 stopped.');
    expect(text(out)).toContain('Two villages share one phone.');
    expect(out).toContain('<a href="#g/issues/LAN-901">LAN-901</a> New translators cannot find where to record');
    expect(out).toContain('https://github.com/genesis-ai-dev/langquest-next/actions/runs/51"');
  });

  it('has a line for each session, with what it did behind a tap', () => {
    const out = logic.agentSessionsHtml([record()]);
    const rows = out.split('<details class="agrow">').slice(1);
    expect(rows).toHaveLength(2);
    expect(text('<' + rows[0]!.slice(0, rows[0]!.indexOf('</summary>')))).toMatch(/Neema, a new translator Say Ruth chapter 1 Stopped 6 min/);
    expect(rows[0]).toContain('<span class="tag warn">Stopped</span>');
    expect(text(rows[0]!)).toMatch(/Neema did not find the button\. Found: LAN-901 .*Used: record passage, hear the Bible · 14 steps/);
    // The picture's path waits for the tap: with ten weeks on the page, all of them at once would be slow.
    expect(rows[0]).toContain('data-agpic="lan/0a1b/session-new-people-1.jpg"');
    expect(rows[0]).not.toContain('data-ixfile');
    expect(rows[1]).toContain('<span class="tag good">Done</span>');
    expect(rows[1]).not.toContain('Found:');
  });

  it('says when nothing was found, when a finding is no issue, and when a session broke or no session ran', () => {
    const say = (r: Partial<AgentRunRecord>) => text(logic.agentSessionsHtml([record(r)]));
    expect(say({ findings: [], sessions: [session({ finding: null })] })).toContain('Nothing found.');
    expect(say({ findings: [{ title: 'A fourth finding', issue: null }] })).toContain('A fourth finding (not filed as an issue)');
    expect(say({ sessions: [session({ ended: 'failed', did: null, finding: null })] })).toMatch(/1 session: 1 failed\..*The session itself broke\. This says nothing about the app\./);
    expect(say({ sessions: [], findings: [] })).toContain('No session ran.');
    expect(text(logic.agentSessionsHtml([]))).toContain('No session yet.');
    expect(text(logic.agentSessionsHtml(null))).toContain('No session yet.');
  });

  it('links a team that was followed to its page here, and no other address', () => {
    const look = 'https://app.langquest.org/ops-dashboard/org/org-0a1b2c3d';
    const of = (v: string) => logic.agentSessionsHtml([record({ group: 'team-followers', sessions: [session({ who: 'Team C', look: v })] })]);
    expect(of(look)).toContain('<a href="' + look + '">This team on the dashboard</a>');
    expect(of('javascript:alert(1)')).not.toContain('This team');
  });

  it('opens the newest week, also when one group ran again by hand, and folds each earlier run to a line', () => {
    const list = [
      record({ run: 60, group: 'full-team', at: '2027-01-11T10:00:00Z' }),
      record({ run: 58, group: 'problem-makers', at: '2027-01-09T07:00:00Z' }), record({ run: 58, group: 'new-people', at: '2027-01-09T07:01:00Z' }),
      record({ run: 51, at: '2027-01-02T07:40:00Z' }), record({ run: 51, group: 'team-followers', at: '2027-01-02T06:10:00Z', findings: [] })
    ];
    expect(logic.agRuns(list).map((r) => [r.run, r.fresh, r.groups.map((g) => g.group)])).toEqual([
      [60, true, ['full-team']], [58, true, ['new-people', 'problem-makers']], [51, false, ['new-people', 'team-followers']]
    ]);
    const out = logic.agentSessionsHtml(list);
    const [fresh, old] = out.split('Earlier runs');
    expect(fresh!.match(/<section class="aggroup">/g)).toHaveLength(3);
    expect(text(old!.slice(0, old!.indexOf('</summary>')))).toMatch(/4 sessions: 2 done, 2 stopped · 1 finding$/);
  });

  it('names the groups as the agents\' own list does', () => {
    expect(logic.AG_GROUPS).toEqual(Object.entries(AGENT_GROUPS as Record<string, { name: string; does: string }>).map(([id, g]) => [id, g.name, g.does]));
  });
});
