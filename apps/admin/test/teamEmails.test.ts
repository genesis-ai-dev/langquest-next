import { describe, expect, it } from 'vitest';
import { EMAIL_KINDS } from '../../../server/teamEmails';
import { page } from '../src/page';
import { TEAM_EMAILS_LOGIC } from '../src/pageTeamEmails';
import { historyAsk } from '../src/sources/ops';

// Caleb (2026-12-30) asked for a grid: a row for each address, a column for each kind of email, a history behind each
// row's and each column's heading, and the explanations over the headings instead of under the grid.

const html = await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'k' }, 'n').text();
const slice = (from: string, to: string) => { const a = html.indexOf(from); return html.slice(a, html.indexOf(to, a)); };
const logic = new Function(`
  ${slice('const esc = ', '\nconst KEY')}
  ${slice('// ---- formatting', '// ---- the session')}
  ${TEAM_EMAILS_LOGIC}
  return { teamEmailsHtml, teamEmailHistoryHtml };
`)() as { teamEmailsHtml(d: unknown): string; teamEmailHistoryHtml(d: unknown, kind: string | null): string };

const AT = '2026-12-29T21:14:09Z';
const text = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('the grid of the page Emails to the team', () => {
  const out = logic.teamEmailsHtml({
    to: [{ email: 'ana@example.org', addedAt: AT, kinds: ['feedback', 'urgent'] }, { email: 'ben@example.org', addedAt: AT, kinds: [] }], sent: 1, failed: []
  });

  it('has a column for each kind, whose heading says what it is and opens its history', () => {
    const heads = [...out.matchAll(/data-te-kind="([a-z]+)" data-help="([^"]+)"/g)];
    expect(heads.map((m) => m[1])).toEqual(EMAIL_KINDS.map((k) => k.id));
    expect(heads[0]![2]).toContain('A person reports a problem or an idea in the app.');
  });

  it('has a row for each address, with its checkmarks under the kinds it gets', () => {
    const rows = out.split('<tbody>')[1]!.split('</tbody>')[0]!.split('</tr>').slice(0, -1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('data-te-to="ana@example.org"');
    const on = [...rows[0]!.matchAll(/data-fwd-kind="([a-z]+)"[^>]*? checked>/g)].map((m) => m[1]);
    expect(on).toEqual(['feedback', 'urgent']);
    expect(rows[0]).toContain('aria-label="App reports to ana@example.org"');
    expect(rows[1]).not.toContain(' checked');
    expect(text(rows[1]!)).toContain('gets no emails');
  });

  it('keeps the explanations off the page itself', () => {
    for (const k of EMAIL_KINDS) expect(text(out), k.id).not.toContain(k.said);
  });

  it('says so when the list is empty, and still takes an address', () => {
    const none = logic.teamEmailsHtml({ to: [], sent: 0, failed: [] });
    expect(none).toContain('No address gets emails yet.');
    expect(none).toContain('data-fwd-form');
  });
});

describe('a history', () => {
  const send = { kind: 'feedback', to: 'ana@example.org', at: AT, error: null, title: 'The record button' };

  it('of an address names each email\'s type, and of a type each address', () => {
    expect(text(logic.teamEmailHistoryHtml({ total: 1, sends: [send] }, null))).toMatch(/Type About Result .* App reports The record button Sent/);
    expect(text(logic.teamEmailHistoryHtml({ total: 1, sends: [send] }, 'feedback'))).toMatch(/To About Result .* ana@example\.org The record button Sent/);
  });

  it('says why an email did not go, what has no words, and what is deleted since', () => {
    const out = text(logic.teamEmailHistoryHtml({ total: 300, sends: [{ ...send, error: 'E_RATE' }, { ...send, title: '' }, { ...send, title: null }] }, null));
    expect(out).toContain('Not sent (E_RATE)');
    expect(out).toContain('a voice note');
    expect(out).toContain('deleted since');
    expect(out).toContain('The newest 3 of 300 emails.');
  });

  it('draws what came from outside as text', () => {
    const tag = '\'"><x-a>';
    const d = { total: 1, sends: [{ kind: tag, to: tag, at: AT, error: tag, title: tag }] };
    expect(logic.teamEmailHistoryHtml(d, null) + logic.teamEmailHistoryHtml(d, 'feedback')).not.toContain('<x-a>');
  });

  it('is of one address or one kind, and of nothing else', () => {
    const ask = (q: string) => historyAsk(new URLSearchParams(q));
    expect(ask('to=ana%40example.org')).toEqual({ to: 'ana@example.org', kind: null });
    expect(ask('kind=urgent')).toEqual({ to: null, kind: 'urgent' });
    for (const bad of ['', 'kind=all', 'to=ana', 'to=ana%40example.org&kind=urgent', 'to=' + 'a'.repeat(260) + '%40b.org']) expect(ask(bad), bad).toBeNull();
  });
});
