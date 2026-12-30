/**
 * What the team can get by email, one checkmark each on the ops dashboard's page Emails to the team
 * (docs/decisions/2026-12-29-each-address-chooses-which-emails-it-gets.md). The database holds each address's
 * kinds under the same ids (ops.forward_kinds(), which server/forwardSmoke.sql holds to this list); the app Worker
 * writes the emails (apps/web/worker/forwardReports.ts). Pure: the page and both Workers import it.
 */
export const EMAIL_KINDS = [
  { id: 'feedback', label: 'App reports', said: 'A person reports a problem or an idea in the app' },
  { id: 'email', label: 'Contact emails', said: 'A person writes to contact@langquest.org' },
  { id: 'comment', label: 'YouTube comments', said: 'A person comments on one of our videos. We read YouTube once a day' },
  { id: 'content', label: 'Content requests', said: 'An organization asks us to bring in its content, or writes about its request' },
  { id: 'bluecheck', label: 'Blue checks', said: 'An organization asks for the blue check' },
  { id: 'language', label: 'Missing languages', said: 'A person asks for a language that our list does not have' },
  { id: 'roadmap', label: 'Roadmap feedback', said: 'A person suggests a new item on the public roadmap, or writes a note about an item' },
  { id: 'urgent', label: 'Urgent faults', said: 'Work can be lost, or people cannot use LangQuest. For example, the backup is too old' }
] as const;
export type EmailKind = (typeof EMAIL_KINDS)[number]['id'];
export const EMAIL_KIND_IDS: readonly EmailKind[] = EMAIL_KINDS.map((k) => k.id);
export const isEmailKind = (v: unknown): v is EmailKind => EMAIL_KIND_IDS.some((id) => id === v);
