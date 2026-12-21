import { REPOSITORY } from '../../../server/tutorialFeedback';
import { serviceClient, type Env } from './env';
import { forwardDeps, forwardReports } from './forwardReports';
import type { GithubRun, OidcRule } from './githubOidc';

/**
 * The door that keeps the emails sent to contact@langquest.org for the ops dashboard
 * (docs/decisions/2026-12-18-the-contact-address-and-its-emails-on-the-dashboard.md,
 * .github/workflows/contact-emails.yml, scripts/contact-emails.mjs):
 *
 *   POST /api/contact-emails  { mailbox, uidValidity, uids }     which of these the dashboard has not kept: { missing }
 *   POST /api/contact-emails  { mailbox, uidValidity, emails }   the new ones: { kept }
 *   POST /api/contact-emails  { mailbox, failure }               the job could not read the mailbox: { ok }
 *
 * Only that workflow, run from main, gets in, with the OpenID Connect token GitHub gives the job (githubOidc.ts), as
 * the other doors of GitHub Actions do (claudeSessions.ts). The mailbox is one this door knows: nothing else is kept.
 */
export const CONTACT_EMAILS_PATH = '/api/contact-emails';
export const CONTACT_EMAILS_RULE: OidcRule = {
  audience: 'https://next.langquest.org/api/contact-emails',
  workflowRef: `${REPOSITORY}/.github/workflows/contact-emails.yml@refs/heads/main`
};
/** The mailboxes whose emails the dashboard shows. */
export const MAILBOXES = ['contact@langquest.org'] as const;
/** 50 emails of 20,000 characters, with their headers, fit under this. */
const MAX_BYTES = 4 * 1024 * 1024;
export const UIDS_MAX = 5000;
export const EMAILS_MAX = 50;
export const BODY_MAX = 20000;

export interface ContactAddress { name: string | null; address: string }
export interface ContactFile { name: string; type: string; bytes: number }
export interface ContactEmail {
  uid: number; messageId: string | null; receivedAt: string; sentAt: string | null;
  senderName: string | null; senderEmail: string | null; replyEmail: string | null;
  recipients: ContactAddress[]; subject: string; body: string; cut: boolean; files: ContactFile[];
}

export type ContactCall =
  | { kind: 'seen'; mailbox: string; uidValidity: number; uids: number[] }
  | { kind: 'put'; mailbox: string; uidValidity: number; emails: ContactEmail[] }
  | { kind: 'failed'; mailbox: string; failure: string };

export interface ContactEmailsDeps {
  verify(token: string, rule: OidcRule): Promise<GithubRun | null>;
  seen(mailbox: string, uidValidity: number, uids: number[]): Promise<number[]>;
  put(mailbox: string, uidValidity: number, emails: ContactEmail[]): Promise<number>;
  failed(mailbox: string, failure: string): Promise<void>;
  /**
   * After new emails are kept: their copies go to the dashboard's list now, not at the next cron
   * (forwardReports.ts). It never fails the call: the cron tries again.
   */
  forward?(): Promise<void>;
}

export class ContactRefused extends Error {}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const uid = (v: unknown, what: string): number => {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v <= 0 || v > 0xffffffff) throw new ContactRefused(`${what}: an IMAP UID`);
  return v;
};
const time = (v: unknown, what: string, nullable = false): string | null => {
  if ((v == null || v === '') && nullable) return null;
  if (typeof v !== 'string' || v.length > 40 || Number.isNaN(Date.parse(v))) throw new ContactRefused(`${what}: a time`);
  return new Date(v).toISOString();
};
/** No control character but a line break and a tab: what a person wrote, as text. */
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const text = (v: unknown, what: string, max: number, nullable = false): string | null => {
  if ((v == null || v === '') && nullable) return null;
  if (typeof v !== 'string' || v.length > max || CONTROL.test(v)) throw new ContactRefused(`${what}: text of at most ${max} characters`);
  return v;
};
const line = (v: unknown, what: string, max: number, nullable = false): string | null => {
  const t = text(v, what, max, nullable);
  if (t != null && /[\r\n]/.test(t)) throw new ContactRefused(`${what}: one line`);
  return t;
};
const ADDRESS = /^[^\s@<>()",;]{1,64}@[^\s@<>()",;]{1,189}$/;
const address = (v: unknown, what: string, nullable = false): string | null => {
  if ((v == null || v === '') && nullable) return null;
  if (typeof v !== 'string' || v.length > 254 || !ADDRESS.test(v)) throw new ContactRefused(`${what}: an email address`);
  return v.toLowerCase();
};
const mailbox = (v: unknown): string => {
  const m = typeof v === 'string' ? v.toLowerCase() : '';
  if (!(MAILBOXES as readonly string[]).includes(m)) throw new ContactRefused(`mailbox: one of ${MAILBOXES.join(', ')}`);
  return m;
};

function parseEmail(e: unknown, i: number): ContactEmail {
  if (!isObj(e)) throw new ContactRefused(`emails[${i}]: an object`);
  const recipients = e['recipients'] ?? [];
  if (!Array.isArray(recipients) || recipients.length > 50) throw new ContactRefused('recipients: at most 50');
  const files = e['files'] ?? [];
  if (!Array.isArray(files) || files.length > 50) throw new ContactRefused('files: at most 50');
  const body = text(e['body'] ?? '', 'body', BODY_MAX)!;
  if (typeof (e['cut'] ?? false) !== 'boolean') throw new ContactRefused('cut: true or false');
  return {
    uid: uid(e['uid'], 'uid'),
    messageId: line(e['messageId'], 'messageId', 300, true),
    receivedAt: time(e['receivedAt'], 'receivedAt')!,
    sentAt: time(e['sentAt'], 'sentAt', true),
    senderName: line(e['senderName'], 'senderName', 200, true),
    senderEmail: address(e['senderEmail'], 'senderEmail', true),
    replyEmail: address(e['replyEmail'], 'replyEmail', true),
    recipients: recipients.map((r) => {
      if (!isObj(r)) throw new ContactRefused('recipients: { name, address }');
      return { name: line(r['name'], 'recipient name', 200, true), address: address(r['address'], 'recipient address')! };
    }),
    subject: line(e['subject'] ?? '', 'subject', 500)!,
    body,
    cut: (e['cut'] ?? false) as boolean,
    files: files.map((f) => {
      if (!isObj(f)) throw new ContactRefused('files: { name, type, bytes }');
      const bytes = f['bytes'];
      if (typeof bytes !== 'number' || !Number.isSafeInteger(bytes) || bytes < 0) throw new ContactRefused('file bytes: a count');
      return { name: line(f['name'] || 'file', 'file name', 300)!, type: line(f['type'] || 'application/octet-stream', 'file type', 120)!, bytes };
    })
  };
}

/** What a run sends, checked, or why it is refused. */
export function parseContactCall(body: unknown): ContactCall {
  if (!isObj(body)) throw new ContactRefused('an object');
  const box = mailbox(body['mailbox']);
  if (body['failure'] != null) return { kind: 'failed', mailbox: box, failure: line(body['failure'], 'failure', 300)! };
  const uidValidity = uid(body['uidValidity'], 'uidValidity');
  if (Array.isArray(body['uids'])) {
    if (body['uids'].length > UIDS_MAX) throw new ContactRefused(`uids: at most ${UIDS_MAX}`);
    return { kind: 'seen', mailbox: box, uidValidity, uids: body['uids'].map((u) => uid(u, 'uids')) };
  }
  if (Array.isArray(body['emails'])) {
    if (body['emails'].length > EMAILS_MAX) throw new ContactRefused(`emails: at most ${EMAILS_MAX}`);
    const emails = body['emails'].map(parseEmail);
    if (new Set(emails.map((e) => e.uid)).size !== emails.length) throw new ContactRefused('emails: the same uid twice');
    return { kind: 'put', mailbox: box, uidValidity, emails };
  }
  throw new ContactRefused('uids, emails or failure');
}

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });

export async function handleContactEmails(request: Request, deps: ContactEmailsDeps): Promise<Response> {
  if (request.method !== 'POST') return json(405, { error: 'Only POST is supported.' });
  const token = /^Bearer (.+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  const run = token ? await deps.verify(token, CONTACT_EMAILS_RULE).catch(() => null) : null;
  if (!run) return json(401, { error: `Only ${CONTACT_EMAILS_RULE.workflowRef} gets in, with its GitHub OIDC token.` });
  const length = Number(request.headers.get('content-length') ?? NaN);
  const tooBig = `What a run sends is at most ${MAX_BYTES / 1024 / 1024} MB.`;
  if (Number.isFinite(length) && length > MAX_BYTES) return json(413, { error: tooBig });
  const raw = await request.text();
  if (raw.length > MAX_BYTES) return json(413, { error: tooBig });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json(400, { error: 'not JSON' });
  }
  let call: ContactCall;
  try {
    call = parseContactCall(body);
  } catch (e) {
    if (e instanceof ContactRefused) return json(400, { error: e.message });
    throw e;
  }
  if (call.kind === 'seen') return json(200, { missing: await deps.seen(call.mailbox, call.uidValidity, call.uids) });
  if (call.kind === 'put') {
    const kept = await deps.put(call.mailbox, call.uidValidity, call.emails);
    if (kept > 0 && deps.forward) await deps.forward().catch((e: unknown) => console.error('contact forward', e));
    return json(200, { kept });
  }
  await deps.failed(call.mailbox, call.failure);
  return json(200, { ok: true });
}

/** The door's database calls with the service role (index.ts). */
export function contactEmailsDeps(env: Env, verify: ContactEmailsDeps['verify']): ContactEmailsDeps {
  const rpc = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await serviceClient(env).rpc(fn, args);
    if (error) throw new Error(`${fn}: ${error.message}`);
    return data as unknown;
  };
  return {
    verify,
    seen: async (box, uidValidity, uids) => {
      const missing = await rpc('ops_contact_emails_seen', { p: { mailbox: box, uidValidity, uids } });
      return Array.isArray(missing) ? missing.map(Number) : [];
    },
    put: async (box, uidValidity, emails) => Number(await rpc('ops_contact_emails_put', { p: { mailbox: box, uidValidity, emails } })) || 0,
    failed: async (box, failure) => { await rpc('ops_contact_emails_failed', { p_mailbox: box, p_failure: failure }); },
    forward: async () => {
      const f = forwardDeps(env);
      if (f) await forwardReports(f);
    }
  };
}
