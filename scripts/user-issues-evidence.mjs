// The watch's door to the app's Worker (call, ask), and what Claude looks at besides the counts: each
// problem's pictures and phones' records, and what of them is private (scripts/user-issues.mjs runs the
// steps). Plain Node with no packages, as every file the watch copies before Claude runs.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { oidcToken } from './gh.mjs';
import { keysIn, plural, when } from './user-issues-text.mjs';

// ---- what Claude looks at besides the counts --------------------------------------------------------

// A problem sent from help mode can come with a screenshot and a picture, and every phone records
// how long its downloads, opens and syncs took (decisions.md 202, amended 2026-11-04). Before Claude
// judges or fixes, the step before it asks the Worker for both and keeps them in <dir>/evidence: on
// the runner only, never in a log, an artifact or a pull request.

/** At most this many phones' records in one run, and this many for a kind that is not a problem sent from help mode. */
export const EVIDENCE_PHONES = 12;
export const PHONES_PER_KIND = 2;
const FEEDBACK_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const INSTALL_ID = /^[A-Za-z0-9_.-]{1,64}$/;
const JPEG = [0xff, 0xd8, 0xff];

/** What to ask for: each problem's pictures and phone first, then a few phones of every other kind. */
export function evidencePlan(kinds) {
  const media = [];
  const phones = new Map();
  const phone = (installId, at) => {
    if (INSTALL_ID.test(installId ?? '') && !phones.has(installId) && phones.size < EVIDENCE_PHONES) phones.set(installId, at ?? null);
  };
  for (const k of kinds) {
    const f = k.feedback;
    if (!f) continue;
    if ((f.screenshot || f.picture) && FEEDBACK_ID.test(f.id ?? '')) media.push(f.id);
    phone(f.installId, f.at);
  }
  for (const k of kinds) if (!k.feedback) for (const i of (k.installIds ?? []).slice(0, PHONES_PER_KIND)) phone(i, k.lastAt);
  return { media, phones: [...phones].map(([installId, at]) => ({ installId, at })) };
}

const sum = (records, field) => records.reduce((n, r) => n + (Number(r.n?.[field]) || 0), 0);
const secs = (ms) => (ms >= 10_000 ? `${Math.round(ms / 1000)} s` : `${(ms / 1000).toFixed(1)} s`);
const mb = (bytes) => (bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
const FAILS = ['failOffline', 'failHttp4xx', 'failHttp5xx', 'failHash', 'failDisk', 'failOther', 'failAuth', 'failNotFound', 'failTooLarge', 'failBadDigest', 'failGone'];
const AUDIO = ['plays', 'playFail', 'playNotHere', 'streamFail', 'takes', 'startFail', 'stopFail', 'saveFail', 'encodeFail', 'interrupted'];

/**
 * A phone's records in the half hour before a time, in a few lines for a person: the phone, its
 * build, its downloads and uploads (how many, how big, how long each took), plays and recordings,
 * opens and syncs, its disk. Numbers from the records only: written here, never by Claude.
 */
export function phoneFacts(phone, at) {
  const end = Date.parse(at ?? '') || Date.parse(phone.to);
  const recent = (phone.records ?? []).filter((r) => {
    const t = Date.parse(r.at);
    return t <= end + 60_000 && t > end - 30 * 60_000;
  });
  const p = phone.phone ?? {};
  const lines = [`${[p.model, p.os && `${p.os}${p.osVersion ? ` ${p.osVersion}` : ''}`].filter(Boolean).join(', ') || 'phone ?'} · ${phone.build}`];
  const transfers = new Map();
  for (const r of recent.filter((r) => r.kind === 'transfer')) {
    const key = `${r.t?.dir === 'up' ? 'up' : 'down'} ${r.t?.src ?? '?'}`;
    transfers.set(key, [...(transfers.get(key) ?? []), r]);
  }
  for (const [key, rs] of transfers) {
    const [dir, src] = key.split(' ');
    const count = sum(rs, 'count');
    const failed = FAILS.reduce((n, f) => n + sum(rs, f), 0);
    const done = count - failed;
    const ms = sum(rs, 'ms');
    const max = Math.max(0, ...rs.map((r) => Number(r.n?.maxMs) || 0));
    lines.push(`${dir === 'up' ? 'Uploads' : 'Downloads'} (${src}): ${plural(count, 'file')}${done > 0 ? `, ${mb(sum(rs, 'bytes'))}` : ''}${count ? `, ${secs(ms / count)} each on average, slowest ${secs(max)}` : ''}${failed ? `, ${failed} failed (${FAILS.filter((f) => sum(rs, f)).map((f) => `${f} ${sum(rs, f)}`).join(', ')})` : ''}`);
  }
  const audio = recent.filter((r) => r.kind === 'audio');
  const counts = AUDIO.filter((f) => sum(audio, f)).map((f) => `${f} ${sum(audio, f)}`);
  if (counts.length) lines.push(`Audio: ${counts.join(', ')}`);
  // How long plays waited for their first sound (decisions.md 182, amended 2026-11-04).
  const waits = sum(audio, 'waits');
  if (waits) lines.push(`Plays waited for sound: ${secs(sum(audio, 'waitMs') / waits)} on average, longest ${secs(Math.max(0, ...audio.map((r) => Number(r.n?.maxWaitMs) || 0)))} (${plural(waits, 'play')})`);
  // Where the longest wait went (LAN-323): the server's link, the even-loudness copy, the player loading the file, and the app's own work holding the page.
  const longest = audio.reduce((best, r) => (Number(r.n?.maxWaitMs) || 0) > (Number(best?.n?.maxWaitMs) || 0) ? r : best, null);
  if (longest && longest.n?.maxWaitLoadMs !== undefined) {
    const n = longest.n;
    lines.push(`Longest wait, in parts: ${n.maxWaitStreamed ? 'streamed from the server' : 'file on the device'}, link ${secs(Number(n.maxWaitLinkMs) || 0)}, copy ${secs(Number(n.maxWaitCopyMs) || 0)}, player loading ${secs(Number(n.maxWaitLoadMs) || 0)}; the app's own work held the page at most ${secs(Number(n.maxWaitBusyMs) || 0)} at a time`);
  }
  const streamWaits = sum(audio, 'streamWaits');
  if (streamWaits) lines.push(`Streamed plays waited for sound: ${secs(sum(audio, 'streamWaitMs') / streamWaits)} on average (${plural(streamWaits, 'play')})`);
  for (const kind of ['open', 'sync', 'snapshot', 'checkpoint', 'fill']) {
    const rs = recent.filter((r) => r.kind === kind && Number.isFinite(Number(r.n?.ms)));
    if (rs.length) lines.push(`${kind[0].toUpperCase()}${kind.slice(1)}: ${plural(rs.length, 'time')}, slowest ${secs(Math.max(...rs.map((r) => Number(r.n.ms))))}`);
  }
  const errors = recent.filter((r) => r.kind === 'error' || r.kind === 'expected').length;
  if (errors) lines.push(`Errors: ${errors}`);
  const device = (phone.records ?? []).find((r) => r.kind === 'device' && Date.parse(r.at) <= end + 60_000);
  if (device) {
    const n = device.n ?? {};
    const parts = [n.freeDiskMb !== undefined && `${n.freeDiskMb} MB free${n.totalDiskMb ? ` of ${n.totalDiskMb} MB` : ''}`, n.blobsWanted !== undefined && `${n.blobsWanted} files wanted`,
      n.dbMb !== undefined && `database ${n.dbMb} MB`, n.uploadsWaiting && `${n.uploadsWaiting} uploads waiting`].filter(Boolean);
    if (parts.length) lines.push(`Disk, ${when(device.at)}: ${parts.join(', ')}`);
  }
  if (lines.length === 1) lines.push('No downloads, plays, opens, syncs or errors recorded in the half hour before it.');
  return lines;
}

/** The ids and words of what was sent, which a draft fix in this public repository must never carry. */
export function privateOf(description) {
  const text = String(description ?? '');
  const feedback = keysIn(text).filter((k) => k.startsWith('feedback:')).map((k) => k.slice('feedback:'.length)).filter((i) => FEEDBACK_ID.test(i));
  const installs = new Set();
  let inPhones = false;
  for (const line of text.split('\n')) {
    if (/Phones that hit it/.test(line)) { inPhones = true; continue; }
    const m = /^[-*] ([A-Za-z0-9_.-]{8,64})$/.exec(line.trim());
    if (inPhones && m) installs.add(m[1]);
    else if (inPhones && line.trim()) inPhones = false;
  }
  const words = quotedBySomeone(text).filter((l) => l.length >= 20);
  return { feedback, installs: [...installs], ids: [...new Set([...feedback, ...installs])], words };
}

/**
 * The quoted lines of a description ("> ..."), but not an ops dashboard line's own words, which the
 * dashboard's code wrote (factsOf: under "**The ops dashboard shows: ...**"): Claude's answer on such an
 * issue names the same build or job, and was dropped as if it carried what a person sent (LAN-312, 2026-11-22).
 */
export function quotedBySomeone(description) {
  const out = [];
  let ops = false;
  for (const line of String(description ?? '').split('\n')) {
    if (line.startsWith('>')) {
      // A bare ">" keeps a quote going: it is no header, so it does not end an ops line's quote.
      if (!ops && line.startsWith('> ')) out.push(line.slice(2).trim());
      continue;
    }
    if (line.trim()) ops = line.startsWith('**The ops dashboard shows: ');
  }
  return out;
}

/** Whether some text carries an id or six words in a row of what was sent (case and spacing aside). */
/** The changes in Linear whose words of Claude's (a title, a comment) carry nothing of what was sent. */
export function linearKept(changes, priv) {
  return (changes ?? []).filter((c) => !leaks([c.title, c.comment].filter(Boolean).join('\n'), priv));
}

export function leaks(text, priv) {
  const flat = (s) => String(s).toLowerCase().replace(/\s+/g, ' ');
  const t = flat(text);
  if ((priv.ids ?? []).some((id) => t.includes(id.toLowerCase()))) return true;
  for (const line of priv.words ?? []) {
    const w = flat(line).split(' ').filter(Boolean);
    for (let i = 0; i + 6 <= w.length; i += 1) {
      const run = w.slice(i, i + 6).join(' ');
      if (run.length >= 25 && t.includes(run)) return true;
    }
    if (w.length < 6 && t.includes(flat(line).trim())) return true;
  }
  return false;
}

// ---- asking the Worker ---------------------------------------------------------------------------

export const API = process.env.USER_ISSUES_API ?? 'https://next.langquest.org/api/user-issues';
/** What the Worker expects the token to be for (apps/web/worker/userIssues.ts USER_ISSUES_RULE). */
export const AUDIENCE = 'https://next.langquest.org/api/user-issues';

export async function call(method, body, query = '') {
  const res = await fetch(`${API}${query}`, {
    method,
    headers: { authorization: `Bearer ${await oidcToken(AUDIENCE, { workflow: 'user-issues.yml' })}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const answer = await res.text();
  // The Worker's errors are fixed words; never a person's.
  if (!res.ok) throw new Error(`${method} ${API}: HTTP ${res.status} ${answer.slice(0, 300)}`);
  return JSON.parse(answer);
}

/** One thing to look at, or null when the Worker has none (404). */
export async function ask(query) {
  try {
    return await call('GET', undefined, query);
  } catch (e) {
    if (/HTTP 404/.test(e instanceof Error ? e.message : '')) return null;
    throw e;
  }
}

/**
 * Asks the Worker for what the plan names and keeps it in <dir>/evidence, where Claude reads it:
 * the pictures as JPEG files, each phone's build and records as JSON. What could not be had is
 * left out and said in the log by its kind only. Returns where each went.
 */
export async function fetchEvidence(dir, plan, at = ask) {
  const out = join(dir, 'evidence');
  mkdirSync(out, { recursive: true });
  const media = {};
  for (const id of plan.media) {
    media[id] = { screenshot: null, picture: null };
    try {
      const m = await at(`?media=${id}`);
      for (const part of ['screenshot', 'picture']) {
        const bytes = m?.[part] ? Buffer.from(m[part], 'base64') : null;
        if (!bytes || bytes.length < 3 || JPEG.some((b, i) => bytes[i] !== b)) continue;
        const path = join(out, `${id}-${part}.jpg`);
        writeFileSync(path, bytes);
        media[id][part] = path;
      }
    } catch (e) {
      console.log(`evidence: no pictures for a problem sent from help mode (${String(e instanceof Error ? e.message : e).slice(0, 80)})`);
    }
  }
  const phones = {};
  for (const { installId, at: time } of plan.phones) {
    try {
      const phone = await at(`?phone=${encodeURIComponent(installId)}${time ? `&at=${encodeURIComponent(time)}` : ''}`);
      if (!phone) continue;
      const path = join(out, `phone-${installId}.json`);
      writeFileSync(path, JSON.stringify(phone, null, 2));
      phones[installId] = { path, phone };
    } catch (e) {
      console.log(`evidence: no records for a phone (${String(e instanceof Error ? e.message : e).slice(0, 80)})`);
    }
  }
  const pictures = Object.values(media).filter((m) => m.screenshot || m.picture).length;
  console.log(`evidence: pictures for ${pictures} of ${plan.media.length} problems, records for ${Object.keys(phones).length} of ${plan.phones.length} phones`);
  return { media, phones };
}

/** Each kind with where its pictures and phones' records are, and the phone's numbers for a problem sent from help mode. */
export function withEvidence(kinds, got) {
  return kinds.map((k) => {
    const installs = k.feedback ? [k.feedback.installId] : (k.installIds ?? []).slice(0, PHONES_PER_KIND);
    const phones = installs.filter((i) => got.phones[i]).map((i) => got.phones[i].path);
    const m = k.feedback ? got.media[k.feedback.id] : null;
    const evidence = { screenshot: m?.screenshot ?? null, picture: m?.picture ?? null, phones };
    const facts = k.feedback && got.phones[k.feedback.installId] ? phoneFacts(got.phones[k.feedback.installId].phone, k.feedback.at) : null;
    return { ...k, evidence, ...(facts ? { phoneFacts: facts } : {}) };
  });
}
