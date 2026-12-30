import { EMAIL_KIND_IDS } from '../../../server/teamEmails';
import { FORWARD_FROM, forwardMessage, forwardReports, keepFaults, LIST_PAGE, REPORTS_PAGE, type EmailItem, type FeedbackItem, type ForwardDeps, type ForwardItem, type ForwardMessage } from '../worker/forwardReports';

const report: FeedbackItem = {
  kind: 'feedback', id: '11111111-1111-4111-8111-111111111111', at: '2026-12-18T21:14:09Z', type: 'bug',
  body: 'The record button\ndoes nothing.', name: 'Ana', email: 'Ana@Example.org',
  context: { screen: 'record', uiLanguage: 'fr', appVersion: '1.4.0', embedded: '' },
  screenshot: '/9j/4AAQ', picture: null, voice: 'AAAAGGZ0', voiceFormat: 'm4a', voiceMs: 42_000
};
const email: EmailItem = {
  kind: 'email', id: '7', at: '2026-12-18T21:14:09Z', mailbox: 'contact@langquest.org',
  senderName: 'Ben\r\nBcc: x@example.org', senderEmail: 'ben@example.org', replyEmail: null,
  subject: 'Question', body: 'Hello', cut: true, files: [{ name: 'a.pdf', type: 'application/pdf', bytes: 120_000 }]
};

describe('the words of a copy', () => {
  it('says what a report is, who sent it, the phone, and where the answer goes, with its files', () => {
    const m = forwardMessage(report);
    expect(m.subject).toBe('Problem from help mode: The record button does nothing.');
    expect(m.fromName).toBe('Ana via LangQuest');
    expect(m.replyTo).toBe('ana@example.org');
    expect(m.text).toContain('A problem sent from help mode');
    expect(m.text).toContain('The record button\ndoes nothing.');
    expect(m.text).toContain('Voice note: 0:42, attached.');
    expect(m.text).toContain('screen: record');
    expect(m.text).not.toContain('embedded');
    expect(m.text).toContain(REPORTS_PAGE);
    expect(m.files.map((f) => [f.name, f.type])).toEqual([['screen.jpg', 'image/jpeg'], ['voice-note.m4a', 'audio/mp4']]);
  });

  it('has no answer address when the person shared none, and names a voice note with no words', () => {
    const m = forwardMessage({ ...report, type: 'idea', body: '  ', name: null, email: null, screenshot: null, voice: null, voiceFormat: null });
    expect(m.replyTo).toBeNull();
    expect(m.fromName).toBe('LangQuest help mode');
    expect(m.subject).toBe('Idea from help mode: a voice note');
    expect(m.text).toContain('did not share their name or email');
    expect(m.files).toEqual([]);
  });

  it('copies an email to the contact address with its sender, the cut, its files\' names, and one-line headers', () => {
    const m = forwardMessage(email);
    expect(m.subject).toBe('contact@langquest.org: Question');
    expect(m.fromName).toBe('Ben Bcc: x@example.org via contact@langquest.org');
    expect(m.fromName).not.toMatch(/[\r\n]/);
    expect(m.replyTo).toBe('ben@example.org');
    expect(m.text).toContain('The whole email is in the mailbox.');
    expect(m.text).toContain('a.pdf (117 KB)');
    expect(m.files).toEqual([]);
    expect(forwardMessage({ ...email, replyEmail: 'Other@example.org' }).replyTo).toBe('other@example.org');
    expect(forwardMessage({ ...email, senderEmail: null, replyEmail: null }).replyTo).toBeNull();
  });
});

describe('the words of the other emails', () => {
  const at = '2026-12-29T21:14:09Z';
  it('says which video a YouTube comment is on and links to it, and keeps its words out', () => {
    const m = forwardMessage({ kind: 'comment', id: 'c', at, language: 'es', youtubeId: 'abcdefghijk', commentId: 'Ugx123456', title: 'Grabar un pasaje' });
    expect(m.subject).toBe('New YouTube comment: Grabar un pasaje (Spanish)');
    expect(m.text).toContain('https://www.youtube.com/watch?v=abcdefghijk&lc=Ugx123456');
    expect(m.text).toContain('30 days only');
    expect(m.replyTo).toBeNull();
    const gone = forwardMessage({ kind: 'comment', id: 'c', at, language: null, youtubeId: null, commentId: 'Ugx123456', title: null });
    expect(gone.subject).toBe('New YouTube comment: one of our videos');
    expect(gone.text).toContain('https://studio.youtube.com');
  });

  it('says what an organization asks for and by when we answer, and tells a message from a request', () => {
    const request = forwardMessage({ kind: 'content', id: 'request:1', at, what: 'request', orgName: 'Every Language', body: 'Our Luke guides', files: 12, bytes: 3 * 1048576, dueOn: '2026-12-31' });
    expect(request.subject).toBe('Every Language asks us to bring in its content');
    expect(request.text).toContain('Our Luke guides');
    expect(request.text).toContain('Files: 12 (3.0 MB)');
    expect(request.text).toContain('We answer by: 2026-12-31');
    const message = forwardMessage({ kind: 'content', id: 'message:1', at, what: 'message', orgName: null, body: 'Any news?', files: 0, bytes: 0, dueOn: null });
    expect(message.subject).toBe('An organization wrote about its content request');
    expect(message.text).not.toContain('Files:');
  });

  it('says who wants a blue check, which language is missing, and what a suggestion is', () => {
    const check = forwardMessage({ kind: 'bluecheck', id: 'b', at, orgName: 'Every Language', domain: 'everylanguage.org' });
    expect(check.subject).toBe('Every Language asks for the blue check');
    expect(check.text).toContain('Website: everylanguage.org');
    const language = forwardMessage({ kind: 'language', id: 'l', at, name: 'Rasuwa Tamang', otherNames: ['Tamang'], place: 'Rasuwa, Nepal' });
    expect(language.subject).toBe('A person asks for a missing language: Rasuwa Tamang');
    expect(language.text).toContain('Other names: Tamang');
    const idea = forwardMessage({ kind: 'roadmap', id: 'r', at, body: 'Dark mode\r\nBcc: x@example.org', email: 'Ana@Example.org', importance: 3 });
    expect(idea.subject).toBe('Roadmap idea: Dark mode Bcc: x@example.org');
    expect(idea.replyTo).toBe('ana@example.org');
    expect(idea.text).toContain('Importance: Critical');
    expect(forwardMessage({ kind: 'roadmap', id: 'r', at, body: 'x', email: null, importance: 0 }).replyTo).toBeNull();
    const onItem = forwardMessage({ kind: 'roadmap', id: 'r', at, body: 'We need it offline', email: null, importance: 2, about: 'Written translation' });
    expect(onItem.subject).toBe('Roadmap note on "Written translation": We need it offline');
    expect(onItem.text).toContain('Item: Written translation');
    expect(onItem.text).not.toContain('suggestion');
    expect(idea.text).toContain('A person sent a suggestion');
  });

  it('says what is wrong in an urgent fault, and where to choose the emails', () => {
    const m = forwardMessage({ kind: 'urgent', id: '1', at, title: 'A server job stopped', body: 'Server job second_copy stopped.', link: 'https://example.org/run' });
    expect(m.subject).toBe('Urgent: A server job stopped');
    expect(m.text).toContain('Server job second_copy stopped.');
    expect(m.text).toContain('Open it: https://example.org/run');
    expect(m.text).toContain(LIST_PAGE);
  });
});

describe('the urgent faults', () => {
  it('are read from the dashboard only while an address wants them', async () => {
    let asked = 0;
    const kept: unknown[] = [];
    const deps = (wanted: boolean) => ({
      wanted: async () => wanted,
      shown: async () => { asked += 1; return [{ line: 'backup-old', title: 'The backup is old', text: 'It is 40 hours old.' }]; },
      keep: async (lines: unknown[]) => { kept.push(...lines); return lines.length; }
    });
    expect(await keepFaults(deps(false))).toBe(0);
    expect(asked).toBe(0);
    expect(await keepFaults(deps(true))).toBe(1);
    expect(kept).toEqual([{ line: 'backup-old', title: 'The backup is old', text: 'It is 40 hours old.' }]);
  });
});

function fakes(to: string[], items: (ForwardItem & { to?: string[] })[], refuse: (m: ForwardMessage) => string | null = () => null) {
  const sent: ForwardMessage[] = [];
  const done: Parameters<ForwardDeps['done']>[0][] = [];
  const claims: [number, string, readonly string[]][] = [];
  const deps: ForwardDeps = {
    claim: async (limit, from, kinds) => { claims.push([limit, from, kinds]); return { items: items.map((i) => ({ to, ...i })) }; },
    done: async (rows) => { done.push(rows); },
    send: async (m) => { const code = refuse(m); if (code === 'throw') throw new TypeError('bad'); if (code) return { ok: false, code }; sent.push(m); return { ok: true }; }
  };
  return { deps, sent, done, claims };
}

describe('a run', () => {
  it('sends each copy to each address, one email each, and says how each went', async () => {
    const f = fakes(['a@example.org', 'b@example.org'], [report, email]);
    const both = [{ email: 'a@example.org', error: null }, { email: 'b@example.org', error: null }];
    expect(await forwardReports(f.deps)).toEqual({ items: 2, sent: 2, failed: 0 });
    expect(f.claims).toEqual([[3, FORWARD_FROM, EMAIL_KIND_IDS]]);
    expect(f.sent.map((m) => m.to)).toEqual(['a@example.org', 'b@example.org', 'a@example.org', 'b@example.org']);
    expect(f.done).toEqual([[
      { kind: 'feedback', id: report.id, sent: 2, error: null, to: both },
      { kind: 'email', id: '7', sent: 2, error: null, to: both }
    ]]);
  });

  it('keeps going past an address that is refused, and says which address it was', async () => {
    const f = fakes(['a@example.org', 'b@example.org'], [report], (m) => (m.to === 'b@example.org' ? 'E_RECIPIENT_SUPPRESSED' : null));
    expect(await forwardReports(f.deps)).toEqual({ items: 1, sent: 0, failed: 1 });
    expect(f.done[0]).toEqual([{ kind: 'feedback', id: report.id, sent: 1, error: '1 of 2 not sent: E_RECIPIENT_SUPPRESSED',
      to: [{ email: 'a@example.org', error: null }, { email: 'b@example.org', error: 'E_RECIPIENT_SUPPRESSED' }] }]);
    const g = fakes(['a@example.org'], [email], () => 'throw');
    expect(await forwardReports(g.deps)).toEqual({ items: 1, sent: 0, failed: 1 });
    expect(g.done[0]).toEqual([{ kind: 'email', id: '7', sent: 0, error: '1 of 1 not sent: TypeError', to: [{ email: 'a@example.org', error: 'TypeError' }] }]);
  });

  it('sends each thing only to the addresses that want its kind', async () => {
    const f = fakes([], [{ ...report, to: ['a@example.org'] }, { ...email, to: ['a@example.org', 'b@example.org'] }]);
    expect(await forwardReports(f.deps)).toEqual({ items: 2, sent: 2, failed: 0 });
    expect(f.sent.map((m) => [m.to, m.subject.slice(0, 7)])).toEqual([['a@example.org', 'Problem'], ['a@example.org', 'contact'], ['b@example.org', 'contact']]);
  });

  it('does nothing when nothing waits', async () => {
    const f = fakes([], []);
    expect(await forwardReports(f.deps)).toEqual({ items: 0, sent: 0, failed: 0 });
    expect(f.done).toEqual([]);
  });
});
