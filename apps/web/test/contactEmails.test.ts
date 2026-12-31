import { describe, expect, it } from 'vitest';
import { CONTACT_EMAILS_RULE, ContactRefused, handleContactEmails, parseContactCall, type ContactEmailsDeps } from '../worker/contactEmails';

/**
 * The door that keeps the emails sent to contact@langquest.org for the ops dashboard
 * (docs/decisions/2026-12-18-the-contact-address-and-its-emails-on-the-dashboard.md): who gets in, and what it may send.
 */

const EMAIL = {
  uid: 41, messageId: 'abc@mail.example.org', receivedAt: '2026-12-18T19:02:00Z', sentAt: '2026-12-18T19:01:58Z',
  senderName: 'Ana Pérez', senderEmail: 'Ana@Example.org', replyEmail: null,
  recipients: [{ name: 'LangQuest', address: 'contact@langquest.org' }],
  subject: 'Cannot sign in', body: 'Hello,\n\nI cannot sign in since Monday.\n\tAna', cut: false,
  files: [{ name: 'screen.png', type: 'image/png', bytes: 20480 }]
};
const BOX = { mailbox: 'contact@langquest.org', uidValidity: 1702900000 };

function deps() {
  const kept: unknown[] = [];
  const failed: string[] = [];
  const d: ContactEmailsDeps = {
    verify: async (token, rule) => (token === 'good' && rule === CONTACT_EMAILS_RULE ? { runId: '1', workflowRef: rule.workflowRef } as never : null),
    seen: async (_m, _v, uids) => uids.filter((u) => u > 40),
    put: async (_m, _v, emails) => { kept.push(...emails); return emails.length; },
    failed: async (_m, f) => { failed.push(f); }
  };
  return { d, kept, failed };
}
const req = (auth: string | null, body: unknown, method = 'POST') =>
  new Request('https://next.langquest.org/api/contact-emails', { method, headers: auth ? { authorization: `Bearer ${auth}` } : {}, ...(method === 'POST' ? { body: JSON.stringify(body) } : {}) });

describe('what the workflow sends', () => {
  it('takes an email, with its address in small letters', () => {
    const call = parseContactCall({ ...BOX, emails: [EMAIL] });
    expect(call.kind).toBe('put');
    if (call.kind !== 'put') return;
    expect(call.emails[0]).toMatchObject({ uid: 41, senderEmail: 'ana@example.org', receivedAt: '2026-12-18T19:02:00.000Z', files: [{ name: 'screen.png', bytes: 20480 }] });
    expect(parseContactCall({ ...BOX, uids: [1, 2, 3] })).toEqual({ kind: 'seen', ...BOX, uids: [1, 2, 3] });
    expect(parseContactCall({ mailbox: 'CONTACT@langquest.org', failure: 'Sign-in refused' })).toEqual({ kind: 'failed', mailbox: 'contact@langquest.org', failure: 'Sign-in refused' });
  });

  it('refuses another mailbox, bad addresses, control characters, the same email twice and too much', () => {
    const bad = (e: Record<string, unknown>) => () => parseContactCall({ ...BOX, emails: [{ ...EMAIL, ...e }] });
    expect(() => parseContactCall({ ...BOX, mailbox: 'admin@frontierrnd.com', uids: [1] })).toThrow(ContactRefused);
    expect(bad({ senderEmail: 'not an address' })).toThrow(ContactRefused);
    expect(bad({ subject: 'one\ntwo' })).toThrow(ContactRefused);
    expect(bad({ body: 'bell \u0007' })).toThrow(ContactRefused);
    expect(bad({ body: 'x'.repeat(20001) })).toThrow(ContactRefused);
    expect(bad({ uid: 0 })).toThrow(ContactRefused);
    expect(bad({ receivedAt: 'yesterday' })).toThrow(ContactRefused);
    expect(bad({ files: [{ name: 'a', type: 'b', bytes: -1 }] })).toThrow(ContactRefused);
    expect(() => parseContactCall({ ...BOX, emails: [EMAIL, EMAIL] })).toThrow(ContactRefused);
    expect(() => parseContactCall({ ...BOX, emails: new Array(51).fill(0).map((_, i) => ({ ...EMAIL, uid: i + 1 })) })).toThrow(ContactRefused);
    expect(() => parseContactCall({ ...BOX, uids: new Array(5001).fill(1) })).toThrow(ContactRefused);
    expect(() => parseContactCall({ ...BOX })).toThrow(ContactRefused);
  });
});

describe('the door', () => {
  it('is for contact-emails.yml run from main, and nothing else', async () => {
    expect(CONTACT_EMAILS_RULE).toEqual({
      audience: 'https://next.langquest.org/api/contact-emails',
      workflowRef: 'genesis-ai-dev/langquest-next/.github/workflows/contact-emails.yml@refs/heads/main'
    });
    const { d, kept } = deps();
    expect((await handleContactEmails(req(null, { ...BOX, emails: [EMAIL] }), d)).status).toBe(401);
    expect((await handleContactEmails(req('bad', { ...BOX, emails: [EMAIL] }), d)).status).toBe(401);
    expect((await handleContactEmails(req('good', null, 'GET'), d)).status).toBe(405);
    expect(kept).toEqual([]);
  });

  it('says which emails are new, keeps them, notes a failed read, and says why it refuses the rest', async () => {
    const { d, kept, failed } = deps();
    const seen = await handleContactEmails(req('good', { ...BOX, uids: [39, 40, 41, 42] }), d);
    expect(await seen.json()).toEqual({ missing: [41, 42] });
    const ok = await handleContactEmails(req('good', { ...BOX, emails: [EMAIL] }), d);
    expect(await ok.json()).toEqual({ kept: 1 });
    expect(kept).toHaveLength(1);
    expect((await handleContactEmails(req('good', { mailbox: BOX.mailbox, failure: 'No password' }), d)).status).toBe(200);
    expect(failed).toEqual(['No password']);
    const no = await handleContactEmails(req('good', { ...BOX, emails: [{ ...EMAIL, senderEmail: 'x' }] }), d);
    expect(no.status).toBe(400);
    expect((await no.json() as { error: string }).error).toMatch(/senderEmail/);
  });
});
