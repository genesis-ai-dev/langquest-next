import { contentRequestEmail, type ContentAnswer } from '../../../server/contentRequestWords';
import { serviceClient, type Env } from './env';
import type { ForwardMessage } from './forwardReports';

/**
 * LangQuest's answers to an organization's request to bring its content in (docs/own-content.md), by email to the
 * admin who asked, when they want it. The bell in the app says the same at once; the Worker's ten-minute tick sends
 * these. The database claims what waits, so one answer is one email.
 */
export interface EmailedAnswer extends ContentAnswer { id: string; to: string }
export interface ContentEmailDeps {
  claim(limit: number): Promise<EmailedAnswer[]>;
  sent(ids: string[]): Promise<void>;
  send(message: ForwardMessage): Promise<{ ok: true } | { ok: false; code: string }>;
}

/** Where the admin sees it: the app on the web. */
const APP = 'https://app.langquest.org';
/** An answer by email reaches the team's mailbox, which the ops dashboard shows. */
const REPLY_TO = 'contact@langquest.org';

export async function sendContentEmails(deps: ContentEmailDeps): Promise<{ sent: number; failed: number }> {
  const answers = await deps.claim(10);
  const done: string[] = [];
  for (const a of answers) {
    const r = await deps.send({ to: a.to, replyTo: REPLY_TO, fromName: 'LangQuest', ...contentRequestEmail(a, APP), files: [] })
      .catch((e: unknown): { ok: false; code: string } => ({ ok: false, code: e instanceof Error ? e.constructor.name : 'unknown' }));
    if (r.ok) done.push(a.id); else console.error(JSON.stringify({ event: 'content_email_failed', code: r.code }));
  }
  if (done.length) await deps.sent(done);
  return { sent: done.length, failed: answers.length - done.length };
}

/** Null where the Worker has no MAIL binding (local). */
export function contentEmailDeps(env: Env): ContentEmailDeps | null {
  const mail = env.MAIL;
  if (!mail) return null;
  return {
    claim: async (limit) => {
      const { data, error } = await serviceClient(env).rpc('content_emails_claim', { p_limit: limit });
      if (error) throw new Error(`content_emails_claim: ${error.message}`);
      return (data ?? []) as EmailedAnswer[];
    },
    sent: async (ids) => {
      const { error } = await serviceClient(env).rpc('content_emails_sent', { p_ids: ids });
      if (error) throw new Error(`content_emails_sent: ${error.message}`);
    },
    send: (message) => mail.send(message)
  };
}
