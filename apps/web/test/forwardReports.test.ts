import { FORWARD_FROM, forwardMessage, forwardReports, REPORTS_PAGE, type EmailItem, type FeedbackItem, type ForwardDeps, type ForwardMessage } from '../worker/forwardReports';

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

function fakes(to: string[], items: (FeedbackItem | EmailItem)[], refuse: (m: ForwardMessage) => string | null = () => null) {
  const sent: ForwardMessage[] = [];
  const done: Parameters<ForwardDeps['done']>[0][] = [];
  const claims: [number, string][] = [];
  const deps: ForwardDeps = {
    claim: async (limit, from) => { claims.push([limit, from]); return { to, items }; },
    done: async (rows) => { done.push(rows); },
    send: async (m) => { const code = refuse(m); if (code === 'throw') throw new TypeError('bad'); if (code) return { ok: false, code }; sent.push(m); return { ok: true }; }
  };
  return { deps, sent, done, claims };
}

describe('a run', () => {
  it('sends each copy to each address, one email each, and says how each went', async () => {
    const f = fakes(['a@example.org', 'b@example.org'], [report, email]);
    expect(await forwardReports(f.deps)).toEqual({ items: 2, sent: 2, failed: 0 });
    expect(f.claims).toEqual([[3, FORWARD_FROM]]);
    expect(f.sent.map((m) => m.to)).toEqual(['a@example.org', 'b@example.org', 'a@example.org', 'b@example.org']);
    expect(f.done).toEqual([[
      { kind: 'feedback', id: report.id, sent: 2, error: null },
      { kind: 'email', id: '7', sent: 2, error: null }
    ]]);
  });

  it('keeps going past an address that is refused, and keeps the codes, never the address', async () => {
    const f = fakes(['a@example.org', 'b@example.org'], [report], (m) => (m.to === 'b@example.org' ? 'E_RECIPIENT_SUPPRESSED' : null));
    expect(await forwardReports(f.deps)).toEqual({ items: 1, sent: 0, failed: 1 });
    expect(f.done[0]).toEqual([{ kind: 'feedback', id: report.id, sent: 1, error: '1 of 2 not sent: E_RECIPIENT_SUPPRESSED' }]);
    const g = fakes(['a@example.org'], [email], () => 'throw');
    expect(await forwardReports(g.deps)).toEqual({ items: 1, sent: 0, failed: 1 });
    expect(g.done[0]).toEqual([{ kind: 'email', id: '7', sent: 0, error: '1 of 1 not sent: TypeError' }]);
  });

  it('does nothing when nothing waits', async () => {
    const f = fakes([], []);
    expect(await forwardReports(f.deps)).toEqual({ items: 0, sent: 0, failed: 0 });
    expect(f.done).toEqual([]);
  });
});
