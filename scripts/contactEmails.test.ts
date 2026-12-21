import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { BODY_MAX, cleanBody, decodeWords, emailOf, failureOf, htmlText, Imap, imapDate, internalDate, parseAddresses, parseParams, run } from './contact-emails.mjs';

/**
 * The job that copies the emails of contact@langquest.org to the ops dashboard
 * (docs/decisions/2026-12-18-the-contact-address-and-its-emails-on-the-dashboard.md): how it reads an email, how it
 * speaks IMAP (read-only), and that a failure's words hold nothing of an email or the password.
 */

const crlf = (s: string) => s.replace(/\r?\n/g, '\r\n');

const PLAIN = crlf(`Return-Path: <ana@example.org>
From: =?UTF-8?B?QW5hIFDDqXJleg==?= <Ana@Example.org>
To: LangQuest <contact@langquest.org>, "Team, Support" <team@langquest.org>
Cc: carl@example.org (Carl)
Reply-To: ana.work@example.org
Subject: =?UTF-8?Q?Je_ne_peux_pas_me_connecter_=C3=A0?=
 =?UTF-8?Q?_LangQuest?=
Date: Thu, 18 Dec 2026 19:01:58 +0000
Message-ID: <abc.123@mail.example.org>
Content-Type: text/plain; charset=utf-8
Content-Transfer-Encoding: quoted-printable

Bonjour,

Depuis lundi je ne peux pas me connecter. =C3=87a dit "code faux".=20
Merci,
Ana
`);

const MIXED = crlf(`From: Kofi <kofi@example.org>
To: contact@langquest.org
Subject: Screenshot
Date: Thu, 18 Dec 2026 20:00:00 +0100
Content-Type: multipart/mixed; boundary="outer"

--outer
Content-Type: multipart/alternative; boundary=inner

--inner
Content-Type: text/plain; charset=iso-8859-1
Content-Transfer-Encoding: quoted-printable

Voil=E0 the picture.
--inner
Content-Type: text/html; charset=utf-8

<p>Voil&agrave; the <b>picture</b>.</p>
--inner--

--outer
Content-Type: image/png
Content-Disposition: attachment; filename*=utf-8''%C3%A9cran%201.png
Content-Transfer-Encoding: base64

iVBORw0KGgo=
--outer
Content-Type: application/pdf; name="=?UTF-8?B?cmFwcG9ydC5wZGY=?="
Content-Transfer-Encoding: base64

JVBERi0xLjQK
--outer--
`);

const HTML_ONLY = crlf(`From: news@example.org
To: undisclosed-recipients:;
Subject: Hi
Content-Type: text/html

<html><head><style>p{color:red}</style></head><body><p>Line &amp; one</p><p>Line two&nbsp;&#233;</p><script>x()</script></body></html>
`);

describe('one email, as the dashboard shows it', () => {
  it('reads the sender, the others it went to, the subject, the time and the text', () => {
    const e = emailOf({ uid: 7, receivedAt: '2026-12-18T19:02:00.000Z', size: PLAIN.length, raw: Buffer.from(PLAIN) });
    expect(e).toMatchObject({
      uid: 7, messageId: 'abc.123@mail.example.org', receivedAt: '2026-12-18T19:02:00.000Z', sentAt: '2026-12-18T19:01:58.000Z',
      senderName: 'Ana Pérez', senderEmail: 'ana@example.org', replyEmail: 'ana.work@example.org',
      subject: 'Je ne peux pas me connecter à LangQuest', cut: false, files: []
    });
    expect(e.recipients).toEqual([
      { name: 'LangQuest', address: 'contact@langquest.org' }, { name: 'Team, Support', address: 'team@langquest.org' }, { name: 'Carl', address: 'carl@example.org' }
    ]);
    expect(e.body).toBe('Bonjour,\n\nDepuis lundi je ne peux pas me connecter. Ça dit "code faux".\nMerci,\nAna');
  });

  it('takes the plain text of a multipart email, and only the name, type and size of each file', () => {
    const e = emailOf({ uid: 8, receivedAt: null, size: MIXED.length, raw: Buffer.from(MIXED) });
    expect(e.body).toBe('Voilà the picture.');
    expect(e.receivedAt).toBe('2026-12-18T19:00:00.000Z');
    expect(e.files).toEqual([
      { name: 'écran 1.png', type: 'image/png', bytes: 8 },
      { name: 'rapport.pdf', type: 'application/pdf', bytes: 9 }
    ]);
  });

  it('reads the words of an email that has only HTML', () => {
    const e = emailOf({ uid: 9, receivedAt: '2026-12-18T19:02:00.000Z', size: HTML_ONLY.length, raw: Buffer.from(HTML_ONLY) });
    expect(e.body).toBe('Line & one\nLine two é');
    expect(e.recipients).toEqual([]);
    expect(e.senderEmail).toBe('news@example.org');
    expect(htmlText('<ul><li>a</li><li>b</li></ul>')).toBe('• a\n• b\n');
  });

  it('cuts a long text, and takes out control characters', () => {
    expect(cleanBody('a\u0007b\r\nc')).toEqual({ body: 'ab\nc', cut: false });
    const long = cleanBody('x'.repeat(BODY_MAX + 5));
    expect(long.cut).toBe(true);
    expect(long.body).toHaveLength(BODY_MAX);
  });

  it('reads headers the way mail programs write them', () => {
    expect(decodeWords('=?iso-8859-1?q?caf=E9?= =?utf-8?b?IOKckw==?=')).toBe('café ✓');
    expect(parseParams('attachment; filename*0*=utf-8\'\'%C3%A9; filename*1="t.txt"').params['filename']).toBe('ét.txt');
    expect(parseAddresses('Not an address, <bad>, ok@x.org')).toEqual([{ name: null, address: 'ok@x.org' }]);
    expect(internalDate('18-Dec-2026 19:02:00 -0700')).toBe('2026-12-19T02:02:00.000Z');
    expect(internalDate('nonsense')).toBeNull();
    expect(imapDate(new Date('2026-12-04T23:00:00Z'))).toBe('4-Dec-2026');
  });
});

/** A mail server that answers each command as the list says, and keeps what it was sent. */
function fakeServer(answers: Record<string, (tag: string) => string>) {
  const sent: string[] = [];
  const s = new EventEmitter() as EventEmitter & { write(d: string): void; end(): void };
  const say = (t: string) => setImmediate(() => s.emit('data', Buffer.from(t)));
  let pending = '';
  s.write = (d: string) => {
    sent.push(d);
    pending += d;
    for (let i = pending.indexOf('\r\n'); i >= 0; i = pending.indexOf('\r\n')) {
      const line = pending.slice(0, i);
      pending = pending.slice(i + 2);
      const [tag, ...rest] = line.split(' ');
      const verb = rest.join(' ');
      const key = Object.keys(answers).find((k) => verb.startsWith(k));
      if (key) say(answers[key]!(tag!));
      else if (!/^a\d+$/.test(tag!)) say('');
    }
  };
  s.end = () => {};
  say('* OK [CAPABILITY IMAP4rev1 AUTH=PLAIN] Dovecot ready.\r\n');
  return { s, sent };
}

const RAW = crlf('From: a@example.org\nSubject: Hi\n\nHello\n');
const SERVER = {
  'AUTHENTICATE PLAIN': () => '+ \r\n',
  'EXAMINE INBOX': (t: string) => `* 3 EXISTS\r\n* OK [UIDVALIDITY 1702900000] UIDs valid\r\n${t} OK [READ-ONLY] Examine completed.\r\n`,
  'UID SEARCH': (t: string) => `* SEARCH 40 41 42\r\n${t} OK Search completed.\r\n`,
  'UID FETCH 41': (t: string) => `* 2 FETCH (UID 41 INTERNALDATE "18-Dec-2026 19:02:00 +0000" RFC822.SIZE ${RAW.length} BODY[]<0> {${Buffer.byteLength(RAW)}}\r\n${RAW})\r\n${t} OK Fetch completed.\r\n`,
  'UID FETCH 42': (t: string) => `* 3 FETCH (UID 42 RFC822.SIZE ${RAW.length} BODY[]<0> {${Buffer.byteLength(RAW)}}\r\n${RAW} INTERNALDATE "18-Dec-2026 19:03:00 +0000")\r\n${t} OK Fetch completed.\r\n`,
  'LOGOUT': (t: string) => `* BYE\r\n${t} OK Logout completed.\r\n`
};

describe('reading the inbox', () => {
  it('signs in, opens the inbox read-only, and sends only the emails the dashboard lacks', async () => {
    const answers: Record<string, (tag: string) => string> = { ...SERVER };
    // The password goes after the server's go-ahead, in its own line; then the server says OK.
    let authTag = '';
    answers['AUTHENTICATE PLAIN'] = (t) => { authTag = t; return '+ \r\n'; };
    const { s, sent } = fakeServer(answers);
    const origWrite = s.write;
    s.write = (d: string) => {
      const tag = authTag;
      if (!tag || /^a\d+ /.test(d)) return origWrite(d);
      sent.push(d);
      authTag = '';
      setImmediate(() => s.emit('data', Buffer.from(`${tag} OK Logged in\r\n`)));
    };
    const posts: Record<string, unknown>[] = [];
    const post = async (b: Record<string, unknown>) => { posts.push(b); return 'uids' in b ? { missing: [41, 42] } : { kept: (b['emails'] as unknown[]).length }; };
    const n = await run({ password: 'pa"ss\\word', open: async () => s as never, post, now: new Date('2026-12-18T20:00:00Z') });
    expect(n).toEqual({ inbox: 3, missing: 2, read: 2, kept: 2, later: 0 });
    expect(sent.some((l) => /EXAMINE INBOX/.test(l))).toBe(true);
    expect(sent.some((l) => /\bSELECT\b|STORE|EXPUNGE|\\Seen|COPY|MOVE/.test(l))).toBe(false);
    expect(sent.some((l) => /UID SEARCH SINCE 4-Dec-2026/.test(l))).toBe(true);
    expect(sent.some((l) => /BODY\.PEEK\[\]<0\.5000000>/.test(l))).toBe(true);
    expect(sent).toContain(`${Buffer.from('\0contact@langquest.org\0pa"ss\\word').toString('base64')}\r\n`);
    expect(posts[0]).toEqual({ mailbox: 'contact@langquest.org', uidValidity: 1702900000, uids: [40, 41, 42] });
    const emails = posts[1]!['emails'] as { uid: number; receivedAt: string; body: string }[];
    expect(emails.map((e) => [e.uid, e.receivedAt, e.body])).toEqual([[41, '2026-12-18T19:02:00.000Z', 'Hello'], [42, '2026-12-18T19:03:00.000Z', 'Hello']]);
  });

  it('stops at a refused sign-in, with words that hold nothing of the password or an email', async () => {
    const { s } = fakeServer({ ...SERVER, 'AUTHENTICATE PLAIN': (t) => `${t} NO [AUTHENTICATIONFAILED] Authentication failed.\r\n` });
    const err = await run({ password: 'secret', open: async () => s as never, post: async () => ({}) }).catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(failureOf(err)).toBe('The mail server refused the sign-in. Check the GitHub secret CONTACT_MAILBOX_PASSWORD.');
    expect(failureOf(new Error('Subject: my secret ana@example.org'))).not.toMatch(/secret|ana/);
  });

  it('answers a server that closes with an error, not a wait', async () => {
    const s = new EventEmitter() as EventEmitter & { write(d: string): void };
    s.write = () => {};
    setImmediate(() => s.emit('close'));
    await expect(new Imap(s).greeting()).rejects.toThrow(/closed/);
  });
});
