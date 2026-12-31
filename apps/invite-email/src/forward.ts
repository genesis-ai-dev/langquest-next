/**
 * A copy of a report or of an email to contact@langquest.org, for one address on the ops dashboard's list
 * (docs/decisions/2026-12-18-reports-and-contact-emails-go-by-email-to-a-list.md). The app Worker builds the words
 * (apps/web/worker/forwardReports.ts) and calls the ForwardMail entrypoint over a service binding: no secret, and
 * nothing outside Cloudflare's account can call it. This checks what it is given before it sends.
 */
export interface ForwardFile { name: string; type: string; base64: string }
export interface ForwardMessage {
  to: string;
  /** Where an answer goes: the person who sent the report or the email, when they gave an address. */
  replyTo: string | null;
  /** Who the copy is from, as the From name ("Ana via LangQuest"); the address is always INVITE_FROM. */
  fromName: string;
  subject: string;
  text: string;
  files: ForwardFile[];
}

export const FORWARD_TEXT_MAX = 60_000;
export const FORWARD_FILES_MAX = 5;
/** Cloudflare's limit is 25 MiB for the whole message; base64 is 4/3 of the file. */
export const FORWARD_BYTES_MAX = 18 * 1024 * 1024;
const ADDRESS = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const TYPE = /^(image\/jpeg|audio\/mp4|audio\/wav)$/;
// No control characters in a header: no line breaks to start a new one.
const HEADER = /^[^\x00-\x1f\x7f]*$/;

const isAddress = (v: unknown): v is string => typeof v === 'string' && v.length <= 254 && ADDRESS.test(v);

/** The message, checked, or null. */
export function parseForward(input: unknown): ForwardMessage | null {
  if (typeof input !== 'object' || input === null) return null;
  const m = input as Record<string, unknown>;
  if (!isAddress(m.to)) return null;
  if (m.replyTo !== null && !isAddress(m.replyTo)) return null;
  if (typeof m.fromName !== 'string' || m.fromName.length > 100 || !HEADER.test(m.fromName)) return null;
  if (typeof m.subject !== 'string' || !m.subject || m.subject.length > 300 || !HEADER.test(m.subject)) return null;
  if (typeof m.text !== 'string' || !m.text || m.text.length > FORWARD_TEXT_MAX) return null;
  if (!Array.isArray(m.files) || m.files.length > FORWARD_FILES_MAX) return null;
  let bytes = 0;
  const files: ForwardFile[] = [];
  for (const f of m.files as unknown[]) {
    if (typeof f !== 'object' || f === null) return null;
    const { name, type, base64 } = f as Record<string, unknown>;
    if (typeof name !== 'string' || !/^[a-z0-9-]{1,40}\.(jpg|m4a|wav)$/.test(name)) return null;
    if (typeof type !== 'string' || !TYPE.test(type)) return null;
    if (typeof base64 !== 'string' || !base64 || base64.length % 4 !== 0 || !BASE64.test(base64)) return null;
    bytes += base64.length;
    files.push({ name, type, base64 });
  }
  if (bytes > FORWARD_BYTES_MAX) return null;
  return { to: m.to.toLowerCase(), replyTo: m.replyTo === null ? null : (m.replyTo as string).toLowerCase(), fromName: m.fromName, subject: m.subject, text: m.text, files };
}

/** The code Cloudflare gave for a send that failed, safe to keep: an E_ code, or a short class name. */
export function failureCode(error: unknown): string {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code)
    : error instanceof Error ? error.constructor.name : 'unknown';
  return /^[A-Za-z0-9_.:-]{1,80}$/.test(code) ? code : 'unknown';
}
