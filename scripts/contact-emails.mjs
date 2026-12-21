#!/usr/bin/env node
// Copies the new emails of contact@langquest.org to the ops dashboard
// (docs/decisions/2026-12-18-the-contact-address-and-its-emails-on-the-dashboard.md).
//
// .github/workflows/contact-emails.yml runs it every 10 minutes. It signs in to the mailbox at MXroute over IMAP
// with the password in the GitHub secret CONTACT_MAILBOX_PASSWORD, and opens the inbox read-only (EXAMINE): it never
// marks an email as read, moves it or deletes it, so the people who answer from the mailbox see it as before. It asks
// the app Worker's door (apps/web/worker/contactEmails.ts) which emails of the last 14 days the dashboard does not
// have yet, reads those (the first 5 MB of each), and sends who sent each, to whom, its subject, its text and its
// files' names, types and sizes. The door lets in only that workflow on main, by its OIDC token.
//
//   node scripts/contact-emails.mjs [--days <n>] [--dry]
//        --dry signs in and reads, prints only counts, and sends nothing (needs CONTACT_MAILBOX_PASSWORD).
//
// The repository is public, and so are its runs' logs: this script prints counts, never an address, a subject or
// a word of an email. Plain Node with one import (gh.mjs), so the workflow needs no `npm ci`.
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';
import { oidcToken } from './gh.mjs';

export const API = process.env.CONTACT_EMAILS_URL ?? 'https://next.langquest.org/api/contact-emails';
export const AUDIENCE = 'https://next.langquest.org/api/contact-emails';
export const MAILBOX = 'contact@langquest.org';
/** The mailbox's server: langquest.org's mail goes to MXroute's london server (its MX record). */
export const HOST = process.env.CONTACT_MAILBOX_HOST ?? 'london.mxrouting.net';
export const PORT = 993;
/** How far back each run looks; a missed run is read by the next one. */
export const DAYS = 14;
/** Emails read in one run; the rest wait for the next run. The door takes 50 in one call. */
export const RUN_MAX = 50;
export const BATCH = 10;
/** Only the start of a big email is read: the text comes before the files. */
export const FETCH_BYTES = 5_000_000;
export const BODY_MAX = 20000;
const TIMEOUT_MS = 60_000;

// ---- IMAP: only what reading an inbox needs (RFC 9051) ---------------------------------------------------------

/** IMAP's dates: 18-Dec-2026. */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const imapDate = (d) => `${d.getUTCDate()}-${MONTHS[d.getUTCMonth()]}-${d.getUTCFullYear()}`;

/** INTERNALDATE ("18-Dec-2026 19:02:00 +0000") as an ISO time, or null. */
export function internalDate(s) {
  const m = /^\s*(\d{1,2})-([A-Za-z]{3})-(\d{4}) (\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2})$/.exec(s ?? '');
  if (!m) return null;
  const month = MONTHS.indexOf(m[2][0].toUpperCase() + m[2].slice(1).toLowerCase());
  if (month < 0) return null;
  const offset = (m[7] === '-' ? -1 : 1) * (Number(m[8]) * 60 + Number(m[9]));
  const t = Date.UTC(Number(m[3]), month, Number(m[1]), Number(m[4]), Number(m[5]), Number(m[6])) - offset * 60_000;
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/**
 * One IMAP connection over a stream (a TLS socket; a fake one in the tests): it sends tagged commands and reads
 * each response, with the literals ({n} then n bytes) that carry an email.
 */
export class Imap {
  constructor(stream) {
    this.stream = stream;
    this.buf = Buffer.alloc(0);
    this.tag = 0;
    this.wait = null;
    this.error = null;
    stream.on('data', (d) => { this.buf = Buffer.concat([this.buf, d]); this.wake(); });
    stream.on('error', (e) => { this.error = e; this.wake(); });
    stream.on('close', () => { this.error ??= new Error('The mail server closed the connection.'); this.wake(); });
  }

  wake() { const w = this.wait; this.wait = null; w?.(); }

  async need(test) {
    for (;;) {
      const got = test();
      if (got !== undefined) return got;
      if (this.error) throw this.error;
      await new Promise((resolve) => { this.wait = resolve; });
    }
  }

  line() {
    return this.need(() => {
      const i = this.buf.indexOf('\r\n');
      if (i < 0) return undefined;
      const out = this.buf.subarray(0, i).toString('utf8');
      this.buf = this.buf.subarray(i + 2);
      return out;
    });
  }

  bytes(n) {
    return this.need(() => {
      if (this.buf.length < n) return undefined;
      const out = Buffer.from(this.buf.subarray(0, n));
      this.buf = this.buf.subarray(n);
      return out;
    });
  }

  /** One response: its text, with each literal's place marked {n}, and the literals. */
  async response() {
    let text = '';
    const literals = [];
    for (;;) {
      const l = await this.line();
      text += l;
      const m = /\{(\d+)\}$/.exec(l);
      if (!m) return { text, literals };
      literals.push(await this.bytes(Number(m[1])));
    }
  }

  write(s) { this.stream.write(s); }

  /** A command, and its untagged responses; throws with the server's words (never the command's) unless OK. */
  async command(cmd, { secret } = {}) {
    const tag = `a${++this.tag}`;
    this.write(`${tag} ${cmd}\r\n`);
    const untagged = [];
    for (;;) {
      const r = await this.response();
      if (r.text.startsWith('+') && secret !== undefined) { this.write(`${secret}\r\n`); continue; }
      if (r.text.startsWith(`${tag} `)) {
        const status = r.text.slice(tag.length + 1);
        if (!/^OK\b/i.test(status)) throw new Error(`IMAP ${cmd.split(' ')[0]}: ${status.slice(0, 200)}`);
        return untagged;
      }
      untagged.push(r);
    }
  }

  async greeting() {
    const g = await this.response();
    if (!/^\* (OK|PREAUTH)\b/i.test(g.text)) throw new Error(`IMAP greeting: ${g.text.slice(0, 200)}`);
  }

  /** SASL PLAIN, so no quoting of the password: the server sees it only inside TLS. */
  async signIn(user, password) {
    const plain = Buffer.from(`\0${user}\0${password}`, 'utf8').toString('base64');
    await this.command('AUTHENTICATE PLAIN', { secret: plain });
  }

  /** The inbox, read-only: EXAMINE changes no flag. Answers its UIDVALIDITY. */
  async examine(box = 'INBOX') {
    const out = await this.command(`EXAMINE ${box}`);
    const v = out.map((r) => /\[UIDVALIDITY (\d+)\]/i.exec(r.text)?.[1]).find(Boolean);
    if (!v) throw new Error('IMAP EXAMINE: no UIDVALIDITY');
    return Number(v);
  }

  /** The UIDs of the emails received since a day. */
  async since(day) {
    const out = await this.command(`UID SEARCH SINCE ${imapDate(day)}`);
    return out.flatMap((r) => /^\* SEARCH\b/i.test(r.text) ? r.text.replace(/^\* SEARCH/i, '').trim().split(/\s+/).filter(Boolean).map(Number) : [])
      .filter((u) => Number.isSafeInteger(u) && u > 0).sort((a, b) => a - b);
  }

  /** One email: when the mailbox received it, its size, and its first bytes. */
  async fetch(uid, bytes = FETCH_BYTES) {
    const out = await this.command(`UID FETCH ${uid} (UID INTERNALDATE RFC822.SIZE BODY.PEEK[]<0.${bytes}>)`);
    const r = out.find((x) => /^\* \d+ FETCH\b/i.test(x.text) && Number(/\bUID (\d+)/i.exec(x.text)?.[1]) === uid);
    if (!r) return null;
    return { uid, receivedAt: internalDate(/INTERNALDATE "([^"]+)"/i.exec(r.text)?.[1]), size: Number(/RFC822\.SIZE (\d+)/i.exec(r.text)?.[1] ?? 0), raw: r.literals[0] ?? Buffer.alloc(0) };
  }

  async logout() {
    try { await this.command('LOGOUT'); } catch { /* the server may close first */ }
  }
}

// ---- MIME: who, what, and the files' names (RFC 5322, 2045-2047, 2231) -----------------------------------------

const decoderFor = (charset) => {
  try { return new TextDecoder((charset || 'utf-8').trim().toLowerCase()); } catch { return new TextDecoder('utf-8'); }
};
const decodeQ = (s, underscore) => {
  const bytes = [];
  const t = underscore ? s.replace(/_/g, ' ') : s;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(t.slice(i + 1, i + 3))) { bytes.push(parseInt(t.slice(i + 1, i + 3), 16)); i += 2; }
    else bytes.push(...Buffer.from(t[i], 'latin1'));
  }
  return Buffer.from(bytes);
};

/** Words in a header: =?charset?B|Q?...?=, joined where only space is between two. */
export function decodeWords(s) {
  return String(s ?? '').replace(/(=\?[^?\s]+\?[BbQq]\?[^?\s]*\?=)\s+(?==\?[^?\s]+\?[BbQq]\?[^?\s]*\?=)/g, '$1')
    .replace(/=\?([^?\s]+)\?([BbQq])\?([^?\s]*)\?=/g, (_, charset, enc, data) => {
      const bytes = enc.toUpperCase() === 'B' ? Buffer.from(data, 'base64') : decodeQ(data, true);
      return decoderFor(charset.split('*')[0]).decode(bytes);
    });
}

/** The headers: each name in small letters, with its values in order, unfolded. */
export function parseHeaders(text) {
  const headers = new Map();
  for (const line of text.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i <= 0) continue;
    const name = line.slice(0, i).trim().toLowerCase();
    headers.set(name, [...(headers.get(name) ?? []), line.slice(i + 1).trim()]);
  }
  return headers;
}

/** A header like Content-Type: its value and its parameters, with RFC 2231's name*=utf-8''... and name*0*=... */
export function parseParams(value) {
  const parts = [];
  let cur = '', quoted = false;
  for (const ch of String(value ?? '')) {
    if (ch === '"') quoted = !quoted;
    if (ch === ';' && !quoted) { parts.push(cur); cur = ''; } else cur += ch;
  }
  parts.push(cur);
  const params = {};
  const pieces = {};
  for (const p of parts.slice(1)) {
    const i = p.indexOf('=');
    if (i < 0) continue;
    const key = p.slice(0, i).trim().toLowerCase();
    let v = p.slice(i + 1).trim();
    if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1).replace(/\\(.)/g, '$1');
    const m = /^([^*]+)\*(\d+)?(\*)?$/.exec(key);
    if (m) (pieces[m[1]] ??= []).push({ n: Number(m[2] ?? 0), v, encoded: Boolean(m[3]) || m[2] === undefined });
    else params[key] = decodeWords(v);
  }
  for (const [key, list] of Object.entries(pieces)) {
    list.sort((a, b) => a.n - b.n);
    let charset = 'utf-8';
    const bytes = [];
    list.forEach((x, i) => {
      let v = x.v;
      if (x.encoded && i === 0) {
        const m = /^([^']*)'[^']*'(.*)$/.exec(v);
        if (m) { charset = m[1] || charset; v = m[2]; }
      }
      bytes.push(x.encoded ? Buffer.from(v.replace(/%([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1') : Buffer.from(v, 'utf8'));
    });
    params[key] = decoderFor(charset).decode(Buffer.concat(bytes));
  }
  return { value: parts[0].trim().toLowerCase(), params };
}

const ADDRESS = /^[^\s@<>()",;]{1,64}@[^\s@<>()",;]{1,189}$/;

/** A list of addresses (From, To, Cc, Reply-To): [{ name, address }], each address checked; groups are opened. */
export function parseAddresses(value) {
  const out = [];
  let cur = '', quoted = false, angle = 0, paren = 0;
  const items = [];
  for (const ch of String(value ?? '')) {
    if (ch === '"' && !angle && !paren) quoted = !quoted;
    else if (!quoted && ch === '<') angle++;
    else if (!quoted && ch === '>') angle = Math.max(0, angle - 1);
    else if (!quoted && ch === '(') paren++;
    else if (!quoted && ch === ')') paren = Math.max(0, paren - 1);
    if (!quoted && !angle && !paren && (ch === ',' || ch === ';')) { items.push(cur); cur = ''; } else cur += ch;
  }
  items.push(cur);
  for (let item of items) {
    // A group "Team: a@x, b@y;" — the group's name goes, its addresses stay.
    item = item.replace(/^[^"<@]*:/, '').trim();
    if (!item) continue;
    let name = null, address = null;
    const angled = /^(.*)<([^<>]*)>\s*(?:\(.*\))?$/.exec(item);
    if (angled) {
      address = angled[2].trim();
      name = angled[1].trim().replace(/^"(.*)"$/, '$1').replace(/\\(.)/g, '$1').trim() || null;
    } else {
      const commented = /^([^\s()]+)\s*\((.*)\)$/.exec(item);
      address = (commented ? commented[1] : item).trim();
      name = commented ? commented[2].trim() || null : null;
    }
    address = address.replace(/^mailto:/i, '').toLowerCase();
    if (!ADDRESS.test(address)) continue;
    out.push({ name: name ? oneLine(decodeWords(name), 200) : null, address });
  }
  return out;
}

const transfer = (body, encoding) => {
  const e = String(encoding ?? '').trim().toLowerCase();
  if (e === 'base64') return Buffer.from(body.toString('latin1').replace(/[^A-Za-z0-9+/=]/g, ''), 'base64');
  if (e === 'quoted-printable') return decodeQ(body.toString('latin1').replace(/=\r?\n/g, ''), false);
  return body;
};

const splitHead = (raw) => {
  let i = raw.indexOf('\r\n\r\n'), skip = 4;
  const j = raw.indexOf('\n\n');
  if (i < 0 || (j >= 0 && j < i)) { i = j; skip = 2; }
  if (i < 0) return { head: raw.toString('utf8'), body: Buffer.alloc(0) };
  return { head: raw.subarray(0, i).toString('utf8'), body: raw.subarray(i + skip) };
};

/** The parts of a multipart body between its boundaries. */
function splitParts(body, boundary) {
  const text = body.toString('latin1');
  const marker = `--${boundary}`;
  const out = [];
  let at = text.indexOf(marker);
  while (at >= 0) {
    let start = at + marker.length;
    if (text.startsWith('--', start)) break;
    start = text.indexOf('\n', start);
    if (start < 0) break;
    const next = text.indexOf(`\n${marker}`, start + 1);
    const end = next < 0 ? text.length : next;
    out.push(Buffer.from(text.slice(start + 1, end).replace(/\r$/, ''), 'latin1'));
    at = next < 0 ? -1 : next + 1;
  }
  return out;
}

/** HTML's words, for an email with no plain text. */
export function htmlText(html) {
  return String(html)
    .replace(/<(style|script|head|title)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote|table)\s*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '• ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Math.min(parseInt(n, 16), 0x10ffff)))
    .replace(/&amp;/gi, '&')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
}

/** One MIME part, into the text, the HTML and the files the email has. */
function walk(raw, found, depth = 0) {
  const { head, body } = splitHead(raw);
  const headers = parseHeaders(head);
  const type = parseParams(headers.get('content-type')?.[0] ?? 'text/plain');
  const disposition = parseParams(headers.get('content-disposition')?.[0] ?? '');
  const name = disposition.params['filename'] || type.params['name'] || null;
  if (type.value.startsWith('multipart/') && type.params['boundary'] && depth < 10) {
    for (const part of splitParts(body, type.params['boundary'])) walk(part, found, depth + 1);
    return headers;
  }
  const data = transfer(body, headers.get('content-transfer-encoding')?.[0]);
  const isText = type.value === 'text/plain' || type.value === 'text/html';
  if (isText && disposition.value !== 'attachment' && !name) {
    const words = decoderFor(type.params['charset']).decode(data);
    if (type.value === 'text/plain' && found.text == null) found.text = words;
    else if (type.value === 'text/html' && found.html == null) found.html = words;
    else found.files.push({ name: type.value === 'text/html' ? 'part.html' : 'part.txt', type: type.value, bytes: data.length });
    return headers;
  }
  found.files.push({ name: oneLine(name || (type.value === 'message/rfc822' ? 'email.eml' : 'unnamed'), 300), type: oneLine(type.value || 'application/octet-stream', 120), bytes: data.length });
  return headers;
}

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
export const oneLine = (s, max) => String(s ?? '').replace(CONTROL, ' ').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** The text as the dashboard shows it: line breaks kept, no control characters, cut at BODY_MAX. */
export function cleanBody(s) {
  const t = String(s ?? '').replace(/\r\n?/g, '\n').replace(CONTROL, '').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
  return t.length > BODY_MAX ? { body: t.slice(0, BODY_MAX), cut: true } : { body: t, cut: false };
}

/** Pure: one email's bytes, as the door takes it. */
export function emailOf({ uid, receivedAt, size, raw }, mailbox = MAILBOX) {
  const found = { text: null, html: null, files: [] };
  const headers = walk(raw, found);
  const one = (n) => headers.get(n)?.[0] ?? '';
  const sender = parseAddresses(decodeWordsOutsideAddresses(one('from')))[0] ?? null;
  const reply = parseAddresses(one('reply-to'))[0] ?? null;
  const recipients = [...parseAddresses(one('to')), ...parseAddresses(one('cc'))].slice(0, 50);
  const sentAt = Date.parse(one('date'));
  const { body, cut } = cleanBody(found.text ?? (found.html != null ? htmlText(found.html) : ''));
  const messageId = oneLine(one('message-id').replace(/^<|>$/g, '').replace(/\s/g, ''), 300) || null;
  return {
    uid,
    messageId,
    receivedAt: receivedAt ?? (Number.isFinite(sentAt) ? new Date(sentAt).toISOString() : new Date().toISOString()),
    sentAt: Number.isFinite(sentAt) && sentAt > Date.UTC(1990, 0, 1) && sentAt < Date.now() + 7 * 86_400_000 ? new Date(sentAt).toISOString() : null,
    senderName: sender?.name ?? null,
    senderEmail: sender?.address ?? null,
    replyEmail: reply && reply.address !== sender?.address ? reply.address : null,
    recipients,
    subject: oneLine(decodeWords(one('subject')), 500),
    body,
    // The text was cut, or the email is bigger than what was read.
    cut: cut || (size > raw.length && found.text == null && found.html == null),
    files: found.files.slice(0, 50)
  };
}

/** From: may hold encoded words around a quoted name; decode before reading the address. */
const decodeWordsOutsideAddresses = (s) => s.replace(/=\?[^?\s]+\?[BbQq]\?[^?\s]*\?=(\s+=\?[^?\s]+\?[BbQq]\?[^?\s]*\?=)*/g, (w) => `"${decodeWords(w).replace(/["\\]/g, '')}"`);

// ---- the run -------------------------------------------------------------------------------------------------

async function send(body, fetchImpl = fetch) {
  const token = await oidcToken(AUDIENCE, { workflow: 'contact-emails.yml', keepMs: 4 * 60_000 });
  const res = await fetchImpl(API, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const answer = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`The door answered ${res.status}: ${String(answer.error ?? '').slice(0, 200)}`);
  return answer;
}

function connect() {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host: HOST, port: PORT, servername: HOST, timeout: TIMEOUT_MS });
    socket.once('secureConnect', () => resolve(socket));
    socket.once('error', reject);
    socket.once('timeout', () => { socket.destroy(new Error(`${HOST}:${PORT} did not answer in ${TIMEOUT_MS / 1000} s.`)); });
  });
}

/** Read the inbox, send what is new. Answers the counts. */
export async function run({ password, days = DAYS, dry = false, open = connect, post = send, now = new Date() }) {
  const socket = await open();
  const imap = new Imap(socket);
  try {
    await imap.greeting();
    await imap.signIn(MAILBOX, password);
    const uidValidity = await imap.examine();
    const uids = await imap.since(new Date(now.getTime() - days * 86_400_000));
    const missing = dry ? uids : (await post({ mailbox: MAILBOX, uidValidity, uids: uids.slice(-5000) })).missing ?? [];
    const take = missing.slice(0, RUN_MAX);
    let kept = 0, read = 0, batch = [];
    for (const uid of take) {
      const got = await imap.fetch(uid);
      if (!got) continue;
      read++;
      batch.push(emailOf(got));
      if (batch.length >= BATCH) { if (!dry) kept += (await post({ mailbox: MAILBOX, uidValidity, emails: batch })).kept ?? 0; batch = []; }
    }
    if (batch.length && !dry) kept += (await post({ mailbox: MAILBOX, uidValidity, emails: batch })).kept ?? 0;
    return { inbox: uids.length, missing: missing.length, read, kept, later: Math.max(0, missing.length - take.length) };
  } finally {
    await imap.logout().catch(() => {});
    socket.end?.();
  }
}

/** Why a run failed, in words safe for a public log and the dashboard: no address, no email's words. */
export function failureOf(e) {
  const m = String(e?.message ?? e);
  if (/AUTHENTICATIONFAILED|authentication failed|AUTHENTICATE/i.test(m)) return 'The mail server refused the sign-in. Check the GitHub secret CONTACT_MAILBOX_PASSWORD.';
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|did not answer|closed the connection/i.test(m)) return `The mail server ${HOST} did not answer.`;
  if (/^The door answered/.test(m)) return m.replace(/[^\p{L}\p{N} .,:()'/-]/gu, ' ').slice(0, 300);
  return 'Reading the mailbox failed. The run\'s log on GitHub says where.';
}

async function main() {
  const args = process.argv.slice(2);
  const dry = args.includes('--dry');
  const daysAt = args.indexOf('--days');
  const days = daysAt >= 0 ? Math.max(1, Math.min(365, Number(args[daysAt + 1]) || DAYS)) : DAYS;
  const password = process.env.CONTACT_MAILBOX_PASSWORD ?? '';
  if (!password) {
    const failure = 'No password: the GitHub secret CONTACT_MAILBOX_PASSWORD is not set.';
    console.log(`::warning::${failure}`);
    if (!dry) await send({ mailbox: MAILBOX, failure }).catch((e) => console.log(`::warning::${failureOf(e)}`));
    return;
  }
  try {
    const n = await run({ password, days, dry });
    console.log(`${MAILBOX}: ${n.inbox} emails in the last ${days} days, ${n.missing} new, ${n.read} read, ${n.kept} kept${n.later ? `, ${n.later} for the next run` : ''}${dry ? ' (dry: nothing sent)' : ''}.`);
  } catch (e) {
    const failure = failureOf(e);
    console.log(`::error::${failure}`);
    // The error's own words stay out of the log: a server's answer can quote what it was sent.
    if (!dry) await send({ mailbox: MAILBOX, failure }).catch(() => {});
    process.exitCode = 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
