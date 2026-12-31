import { EMAIL_KIND_IDS, type EmailKind } from '../../../server/teamEmails';
import { serviceClient, type Env } from './env';

/**
 * Emails to the team: what comes in (server/teamEmails.ts has the kinds: a report from help mode, an email to
 * contact@langquest.org, a comment on YouTube, an urgent fault...), by email, to each address whose checkmark for it
 * is set on the ops dashboard (docs/decisions/2026-12-29-each-address-chooses-which-emails-it-gets.md, migration
 * 20261229213000_team_emails.sql). The cron runs it every 10 minutes, and the contact-emails door runs it after it
 * keeps a new email. The database claims what waits, so two runs at once never send one copy twice; the invite email
 * Worker sends (apps/invite-email/src/forward.ts), one email for each address.
 */

/** The address the invite email Worker sends from (its INVITE_FROM): an email from it is never copied. */
export const FORWARD_FROM = 'invites@frontierrnd.com';
const DASHBOARD = 'https://app.langquest.org/ops-dashboard';
/** The dashboard page with the reports and the emails. */
export const REPORTS_PAGE = `${DASHBOARD}#g/userreports`;
/** The dashboard page with the list of addresses and their checkmarks. */
export const LIST_PAGE = `${DASHBOARD}#g/teamemails`;
/** Copies claimed a run, of each kind: a report can carry 6 MB of pictures and a voice note. */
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
export interface CommentItem { kind: 'comment'; id: string; at: string; language: string | null; youtubeId: string | null; commentId: string; title: string | null }
export interface ContentItem { kind: 'content'; id: string; at: string; what: 'request' | 'message'; orgName: string | null; body: string; files: number; bytes: number; dueOn: string | null }
export interface BlueCheckItem { kind: 'bluecheck'; id: string; at: string; orgName: string | null; domain: string }
export interface LanguageItem { kind: 'language'; id: string; at: string; name: string; otherNames: string[]; place: string }
export interface RoadmapItem { kind: 'roadmap'; id: string; at: string; body: string; email: string | null; importance: number; /** The title of the item a note is on; null for a suggestion. */ about?: string | null }
export interface UrgentItem { kind: 'urgent'; id: string; at: string; title: string; body: string; link: string | null }
/** One thing that came in, as ops.forward_item() gives it. */
export type ForwardItem = FeedbackItem | EmailItem | CommentItem | ContentItem | BlueCheckItem | LanguageItem | RoadmapItem | UrgentItem;
/** What a run claimed, each with the addresses that want its kind. */
export interface ForwardClaim { items: (ForwardItem & { to: string[] })[] }
/** An urgent fault the dashboard shows now (apps/admin/src/alertKinds.ts mailedLines). */
export interface FaultLine { line: string; title: string; text: string; link?: string }

/** What the invite email Worker's ForwardMail entrypoint takes (apps/invite-email/src/forward.ts ForwardMessage). */
export interface ForwardMessage {
  to: string; replyTo: string | null; fromName: string; subject: string; text: string;
  files: { name: string; type: string; base64: string }[];
}
export interface ForwardMailRpc { send(message: ForwardMessage): Promise<{ ok: true } | { ok: false; code: string }> }

export interface ForwardDeps {
  claim(limit: number, from: string, kinds: readonly EmailKind[]): Promise<ForwardClaim>;
  /** `to` is each address tried, for the dashboard's history: error null when the email went, else why not. */
  done(rows: { kind: ForwardItem['kind']; id: string; sent: number; error: string | null; to: { email: string; error: string | null }[] }[]): Promise<void>;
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

const languageName = (code: string) => {
  try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code; } catch { return code; }
};
/** Each roadmap answer's importance, as the public page's buttons say it (ops.roadmap_notes). */
const IMPORTANCE = ['Not important', 'Nice to have', 'Important', 'Critical'];

type Words = Omit<ForwardMessage, 'to'>;
/** An email of plain words from the team's own system: what happened, its lines, and where to act on it. */
function note(subject: string, lines: string[], replyTo: string | null = null): Words {
  return { replyTo, fromName: 'LangQuest', subject: line(subject, 300), text: cap([...lines, '', `Choose which emails you get: ${LIST_PAGE}`].join('\n')), files: [] };
}

/** The words of one copy, without its address. */
export function forwardMessage(item: ForwardItem): Words {
  if (item.kind === 'comment') {
    const video = item.title ?? 'one of our videos';
    const channel = item.language ? languageName(item.language) : null;
    // Never the comment's words: we may keep them 30 days, and this email stays in a mailbox.
    return note(`New YouTube comment: ${video}${channel ? ` (${channel})` : ''}`, [
      'A person wrote a comment on YouTube.', '', `Video: ${video}`, ...(channel ? [`Channel: ${channel}`] : []), `Posted: ${utc(item.at)}`, '',
      `Read the comment and answer it on YouTube: ${item.youtubeId ? `https://www.youtube.com/watch?v=${item.youtubeId}&lc=${item.commentId}` : 'https://studio.youtube.com'}`,
      `The comment in English, with a reply that Claude suggests each night: ${DASHBOARD}#g/tutorials`, '',
      "The comment's words are not in this email. YouTube lets us keep a copy of them for 30 days only."
    ]);
  }
  if (item.kind === 'content') {
    const org = item.orgName ?? 'An organization';
    return note(item.what === 'request' ? `${org} asks us to bring in its content` : `${org} wrote about its content request`, [
      item.what === 'request' ? `${org} asks the LangQuest team to bring in its content.` : `${org} wrote a message about its content request.`, '',
      item.body, '', `Sent: ${utc(item.at)}`,
      ...(item.what === 'request' ? [`Files: ${item.files} (${kb(item.bytes)})`, ...(item.dueOn ? [`We answer by: ${item.dueOn}`] : [])] : []),
      '', `Answer on the dashboard, in Content requests: ${DASHBOARD}#g/support`
    ]);
  }
  if (item.kind === 'bluecheck') {
    const org = item.orgName ?? 'An organization';
    return note(`${org} asks for the blue check`, [
      `${org} asks for the blue check.`, '', `Website: ${item.domain}`, 'The organization confirmed an email address at that website.', `Sent: ${utc(item.at)}`,
      '', `Grant or decline it on the dashboard, in Blue check requests: ${DASHBOARD}#g/support`
    ]);
  }
  if (item.kind === 'language') {
    return note(`A person asks for a missing language: ${item.name}`, [
      'A person asks us to add a language that our list does not have.', '', `Language: ${item.name}`,
      ...(item.otherNames.length ? [`Other names: ${item.otherNames.join(', ')}`] : []), ...(item.place ? [`Where people speak it: ${item.place}`] : []), `Sent: ${utc(item.at)}`,
      '', `Confirm or decline it on the dashboard, in Language requests: ${DASHBOARD}#g/support`
    ]);
  }
  if (item.kind === 'roadmap') {
    const replyTo = address(item.email);
    return note(item.about ? `Roadmap note on "${line(item.about, 80)}": ${line(item.body, 80)}` : `Roadmap idea: ${line(item.body, 80)}`, [
      ...(item.about ? ['A person wrote a note about an item on the public roadmap.', '', `Item: ${item.about}`] : ['A person sent a suggestion from the public roadmap.']), '', item.body, '', `Importance: ${IMPORTANCE[item.importance] ?? 'not given'}`, `Sent: ${utc(item.at)}`, '',
      replyTo ? `To answer, reply to this email. The answer goes to ${replyTo}.` : 'The person cannot get an answer by email: they did not give an address.',
      `${item.about ? 'See the item and what people wrote about it' : 'Add it to the roadmap or hide it'}: ${DASHBOARD}#g/roadmap`
    ], replyTo);
  }
  if (item.kind === 'urgent') {
    return note(`Urgent: ${item.title}`, [
      item.body, '', `First seen: ${utc(item.at)}`, ...(item.link ? [`Open it: ${item.link}`] : []), `The dashboard: ${DASHBOARD}`, '',
      'You get one email for each fault. You get another only if the fault stops for a day and starts again.'
    ]);
  }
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
    `The report, with what Claude found and its issue: ${REPORTS_PAGE}`
  ].join('\n');
  const said = words ? line(words, 80) : 'a voice note';
  return {
    replyTo, fromName: line(item.name ? `${item.name} via LangQuest` : 'LangQuest help mode', 100),
    subject: line(`${item.type === 'bug' ? 'Problem' : 'Idea'} from help mode: ${said}`, 300), text: cap(text), files
  };
}

/** One run: claim what waits, send each copy to each address, and say how it went. Never throws for one send. */
export async function forwardReports(deps: ForwardDeps): Promise<{ items: number; sent: number; failed: number }> {
  const claim = await deps.claim(FORWARD_BATCH, FORWARD_FROM, EMAIL_KIND_IDS);
  const out = { items: claim.items.length, sent: 0, failed: 0 };
  if (!claim.items.length) return out;
  const rows: Parameters<ForwardDeps['done']>[0] = [];
  for (const item of claim.items) {
    const words = forwardMessage(item);
    const tried: { email: string; error: string | null }[] = [];
    for (const to of item.to) {
      const r = await deps.send({ ...words, to }).catch((e: unknown): { ok: false; code: string } => ({ ok: false, code: e instanceof Error ? e.constructor.name : 'unknown' }));
      tried.push({ email: to, error: r.ok ? null : r.code });
    }
    const codes = new Set(tried.flatMap((t) => t.error ?? []));
    const missed = tried.filter((t) => t.error !== null).length;
    const sent = tried.length - missed;
    if (missed) out.failed += 1; else out.sent += 1;
    rows.push({ kind: item.kind, id: item.id, sent, error: missed ? `${missed} of ${item.to.length} not sent: ${[...codes].join(', ')}`.slice(0, 200) : null, to: tried });
  }
  await deps.done(rows);
  return out;
}

export interface FaultDeps {
  /** Whether an address has the checkmark for urgent faults: without one, the dashboard is not asked. */
  wanted(): Promise<boolean>;
  /** The urgent faults the ops dashboard shows now. */
  shown(): Promise<FaultLine[]>;
  /** Keeps them (`ops_forward_faults`); how many are new. */
  keep(lines: FaultLine[]): Promise<number>;
}

/** The urgent faults of this moment, kept for forwardReports to send; how many are new. */
export async function keepFaults(deps: FaultDeps): Promise<number> {
  if (!(await deps.wanted())) return 0;
  return deps.keep((await deps.shown()).slice(0, 50));
}

/** The database's functions, by name; a database behind this Worker (its migration not applied yet) answers `behind`. */
const rpcOf = (env: Env) => async (fn: string, args: Record<string, unknown>, behind: unknown): Promise<unknown> => {
  const { data, error } = await serviceClient(env).rpc(fn, args);
  if (error?.code === 'PGRST202') { console.warn(`${fn}: not on this database yet`); return behind; }
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as unknown;
};

/** Null where this Worker cannot send, or cannot ask the dashboard (local). */
export function faultDeps(env: Env): FaultDeps | null {
  const lines = env.OPS_LINES;
  if (!env.MAIL || !lines?.faults) return null;
  const rpc = rpcOf(env);
  return {
    wanted: async () => (await rpc('ops_forward_wanted', { p_kind: 'urgent' }, false)) === true,
    shown: async () => (await lines.faults?.()) ?? [],
    keep: async (found) => Number(await rpc('ops_forward_faults', { p_lines: found }, 0))
  };
}

/** The database and the invite email Worker for forwardReports; null where the Worker has no MAIL binding (local). */
export function forwardDeps(env: Env): ForwardDeps | null {
  const mail = env.MAIL;
  if (!mail) return null;
  const rpc = rpcOf(env);
  return {
    claim: async (limit, from, kinds) => {
      const c = (await rpc('ops_forward_claim', { p_limit: limit, p_from: from, p_kinds: kinds }, null)) as Partial<ForwardClaim> | null;
      return { items: Array.isArray(c?.items) ? c.items : [] };
    },
    done: async (rows) => { await rpc('ops_forward_done', { p: rows }, 0); },
    send: (message) => mail.send(message)
  };
}
