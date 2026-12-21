import { serviceClient, type Env } from './env';

/**
 * A copy of each report sent from help mode and each email to contact@langquest.org, by email, to every address
 * on the ops dashboard's list (docs/decisions/2026-12-18-reports-and-contact-emails-go-by-email-to-a-list.md,
 * migration 20261218220000_forward_reports.sql). The cron runs it every 10 minutes, and the contact-emails door
 * runs it after it keeps a new email. The database claims what waits, so two runs at once never send one copy
 * twice; the invite email Worker sends (apps/invite-email/src/forward.ts), one email for each address.
 */

/** The address the invite email Worker sends from (its INVITE_FROM): an email from it is never copied. */
export const FORWARD_FROM = 'invites@frontierrnd.com';
/** The dashboard page with the reports and the emails. */
export const REPORTS_PAGE = 'https://app.langquest.org/ops-dashboard#g/userreports';
/** Copies claimed a run: a report can carry 6 MB of pictures and a voice note. */
export const FORWARD_BATCH = 3;
const TEXT_MAX = 60_000;

export interface FeedbackItem {
  kind: 'feedback'; id: string; at: string; type: 'bug' | 'idea'; body: string;
  name: string | null; email: string | null; context: Record<string, unknown> | null;
  screenshot: string | null; picture: string | null; voice: string | null; voiceFormat: 'm4a' | 'wav' | null; voiceMs: number | null;
}
export interface EmailItem {
  kind: 'email'; id: string; at: string; mailbox: string;
  senderName: string | null; senderEmail: string | null; replyEmail: string | null;
  subject: string; body: string; cut: boolean; files: { name: string; type: string; bytes: number }[];
}
export type ForwardItem = FeedbackItem | EmailItem;
export interface ForwardClaim { to: string[]; items: ForwardItem[] }

/** What the invite email Worker's ForwardMail entrypoint takes (apps/invite-email/src/forward.ts ForwardMessage). */
export interface ForwardMessage {
  to: string; replyTo: string | null; fromName: string; subject: string; text: string;
  files: { name: string; type: string; base64: string }[];
}
export interface ForwardMailRpc { send(message: ForwardMessage): Promise<{ ok: true } | { ok: false; code: string }> }

export interface ForwardDeps {
  claim(limit: number, from: string): Promise<ForwardClaim>;
  done(rows: { kind: ForwardItem['kind']; id: string; sent: number; error: string | null }[]): Promise<void>;
  send(message: ForwardMessage): Promise<{ ok: true } | { ok: false; code: string }>;
}

const ADDRESS = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const address = (v: string | null | undefined): string | null => (v && v.length <= 254 && ADDRESS.test(v) ? v.toLowerCase() : null);
/** One line for a header: no control characters, at most n characters. */
const line = (v: string, n: number) => {
  const s = v.replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
};
const utc = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? iso : new Date(t).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
};
const person = (name: string | null, email: string | null) => (name && email ? `${name} <${email}>` : name || email || '');
const minutes = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.round((ms % 60_000) / 1000)).padStart(2, '0')}`;
const kb = (b: number) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
const cap = (text: string) => (text.length > TEXT_MAX ? text.slice(0, TEXT_MAX - 40) + '\n\n(The text stops here.)' : text);

/** The words of one copy, without its address. */
export function forwardMessage(item: ForwardItem): Omit<ForwardMessage, 'to'> {
  if (item.kind === 'email') {
    const from = person(item.senderName, item.senderEmail) || 'no sender';
    const replyTo = address(item.replyEmail) ?? address(item.senderEmail);
    const text = [
      `An email to ${item.mailbox}.`, '',
      `From: ${from}`, `Received: ${utc(item.at)}`, `Subject: ${item.subject || '(no subject)'}`, '',
      item.body || '(no text)',
      ...(item.cut ? ['', 'The text stops here. The whole email is in the mailbox.'] : []),
      ...(item.files.length ? ['', `Files (they stay in the mailbox): ${item.files.map((f) => `${f.name} (${kb(f.bytes)})`).join(', ')}`] : []),
      '', replyTo ? `To answer, reply to this email. The answer goes to ${replyTo}. To answer as ${item.mailbox}, answer from that mailbox.`
        : `To answer, use the mailbox ${item.mailbox}.`,
      `All emails and reports: ${REPORTS_PAGE}`
    ].join('\n');
    return {
      replyTo, fromName: line(`${item.senderName || item.senderEmail || 'Someone'} via ${item.mailbox}`, 100),
      subject: line(`${item.mailbox}: ${item.subject || '(no subject)'}`, 300), text: cap(text), files: []
    };
  }
  const what = item.type === 'bug' ? 'A problem' : 'An idea';
  const replyTo = address(item.email);
  const files: ForwardMessage['files'] = [];
  if (item.screenshot) files.push({ name: 'screen.jpg', type: 'image/jpeg', base64: item.screenshot });
  if (item.picture) files.push({ name: 'picture.jpg', type: 'image/jpeg', base64: item.picture });
  if (item.voice && item.voiceFormat) files.push({ name: `voice-note.${item.voiceFormat}`, type: item.voiceFormat === 'wav' ? 'audio/wav' : 'audio/mp4', base64: item.voice });
  const context = Object.entries(item.context ?? {}).filter(([, v]) => typeof v === 'string' && v).map(([k, v]) => `${k}: ${String(v)}`);
  const words = item.body.trim();
  const text = [
    `${what} sent from help mode in the LangQuest app.`, '',
    words || '(no words: only a voice note)',
    ...(item.voice ? ['', `Voice note: ${item.voiceMs ? minutes(item.voiceMs) : 'attached'}, attached.`] : []), '',
    `Sent: ${utc(item.at)}`,
    item.name || replyTo ? `From: ${person(item.name, replyTo)}` : 'From: the person did not share their name or email.',
    ...(item.screenshot ? ['Attached: a picture of the screen the person was on.'] : []),
    ...(item.picture ? ['Attached: a picture the person added.'] : []),
    ...(context.length ? ['', 'The phone:', ...context] : []),
    '', replyTo ? `To answer, reply to this email. The answer goes to ${replyTo}.` : 'The person cannot get an answer by email: they did not share an address.',
    `The report, with what Claude found and its Linear issue: ${REPORTS_PAGE}`
  ].join('\n');
  const said = words ? line(words, 80) : 'a voice note';
  return {
    replyTo, fromName: line(item.name ? `${item.name} via LangQuest` : 'LangQuest help mode', 100),
    subject: line(`${item.type === 'bug' ? 'Problem' : 'Idea'} from help mode: ${said}`, 300), text: cap(text), files
  };
}

/** One run: claim what waits, send each copy to each address, and say how it went. Never throws for one send. */
export async function forwardReports(deps: ForwardDeps): Promise<{ items: number; sent: number; failed: number }> {
  const claim = await deps.claim(FORWARD_BATCH, FORWARD_FROM);
  const out = { items: claim.items.length, sent: 0, failed: 0 };
  if (!claim.items.length) return out;
  const rows: Parameters<ForwardDeps['done']>[0] = [];
  for (const item of claim.items) {
    const words = forwardMessage(item);
    let sent = 0;
    const codes = new Set<string>();
    for (const to of claim.to) {
      const r = await deps.send({ ...words, to }).catch((e: unknown): { ok: false; code: string } => ({ ok: false, code: e instanceof Error ? e.constructor.name : 'unknown' }));
      if (r.ok) sent += 1; else codes.add(r.code);
    }
    const missed = claim.to.length - sent;
    if (missed) out.failed += 1; else out.sent += 1;
    rows.push({ kind: item.kind, id: item.id, sent, error: missed ? `${missed} of ${claim.to.length} not sent: ${[...codes].join(', ')}`.slice(0, 200) : null });
  }
  await deps.done(rows);
  return out;
}

/** The database and the invite email Worker for forwardReports; null where the Worker has no MAIL binding (preview, local). */
export function forwardDeps(env: Env): ForwardDeps | null {
  const mail = env.MAIL;
  if (!mail) return null;
  const rpc = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await serviceClient(env).rpc(fn, args);
    if (error) throw new Error(`${fn}: ${error.message}`);
    return data as unknown;
  };
  return {
    claim: async (limit, from) => {
      const c = (await rpc('ops_forward_claim', { p_limit: limit, p_from: from })) as Partial<ForwardClaim> | null;
      return { to: Array.isArray(c?.to) ? c.to : [], items: Array.isArray(c?.items) ? c.items : [] };
    },
    done: async (rows) => { await rpc('ops_forward_done', { p: rows }); },
    send: (message) => mail.send(message)
  };
}
