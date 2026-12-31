// From what the agents did to at most three findings (docs/app-agents.md, groups 1 and 2): one lead reads all sessions
// and pictures, code draws a ring round the thing a person did not see, a second look tries to break each finding, and
// what stands goes to findings.json. The same for both groups; what is said to whom is in people-prompts.mjs.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { foundFixProblems } from '../card-words.mjs';
import { MAX_FINDINGS, PRIORITIES } from './groups.mjs';
import { claudeSession } from './session.mjs';
import { HIDDEN, jsonOf } from './people.mjs';
import { leadPrompt, leadSystem, mendPrompt, sessionText } from './people-prompts.mjs';
import { usedIn } from './people-features.mjs';
import { sessionDir } from './people-work.mjs';
import { secondLooks } from './second-look.mjs';

/** The lead proposes one more than are filed, as the second look lets some fall. Each look costs about a dollar. */
export const MAX_PROPOSED = 4;
const LEAD = { model: 'opus', effort: 'high', minutes: 15 };
const MEND = { model: 'sonnet', effort: 'low', minutes: 3 };
/** Tries to mend the words of one finding. One that still breaks the standard is not filed (findings.mjs refuses it). */
const MENDS = 2;

const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const words = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** The lead's findings as code uses them: whole ones only, at most MAX_PROPOSED, none about the part agents leave alone. */
export function proposedOf(text, sessions) {
  const raw = jsonOf(text);
  const byId = Object.fromEntries(sessions.map((s) => [s.id, s]));
  return (Array.isArray(raw?.findings) ? raw.findings : []).filter(isObj).map((f) => ({
    title: words(f.title, 200), problem: words(f.problem, 1200), shows: words(f.shows, 2000), change: words(f.change, 800),
    priority: PRIORITIES.includes(f.priority) ? f.priority : 3, seen: Number.isInteger(f.seen) && f.seen > 0 ? f.seen : 1,
    steps: (Array.isArray(f.steps) ? f.steps : []).map((s) => words(s, 300)).filter(Boolean).slice(0, 25),
    moments: (Array.isArray(f.moments) ? f.moments : []).filter((m) => isObj(m) && byId[m.session]?.steps.some((t) => t.n === m.step && t.picture)).slice(0, 3)
      .map((m) => ({ session: m.session, step: m.step, ring: words(m.ring, 200) || null, box: boxOf(m.box) }))
  })).filter((f) => f.title && f.problem && f.shows && f.moments.length && !HIDDEN.test(JSON.stringify(f))).slice(0, MAX_PROPOSED);
}

/** At most `max` characters, ending at the last whole sentence, or else at a whole word. */
export function cut(text, max) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const head = t.slice(0, max), end = Math.max(head.lastIndexOf('. '), head.lastIndexOf('! '), head.lastIndexOf('? '));
  return end > max / 3 ? head.slice(0, end + 1) : `${head.slice(0, max - 1).replace(/\s+\S*$/, '')}…`;
}

/** Sessions that are one record on the ops dashboard: a session, or all turns of one person of a full team. */
export const recordKey = (s) => s.person ?? s.id;

/**
 * `ran` of findings.json: a brief record of each session for the ops dashboard (Caleb Koster, 2026-12-31: "There should
 * be a brief record of each session that agents run through in the dashboard somewhere appropriate"). `said` are the
 * lead's own lines { [key]: { goal, did } }, which it checked against the pictures; without one it is what the person said.
 * `led` are the sessions that each finding of the file came from.
 */
export function recordsOf(sessions, { said = {}, led = [] } = {}) {
  const groups = new Map();
  for (const s of sessions) groups.set(recordKey(s), [...(groups.get(recordKey(s)) ?? []), s]);
  return [...groups].slice(0, 60).map(([key, all]) => {
    const steps = all.flatMap((s) => s.steps), last = all.findLast((s) => s.steps.some((t) => t.picture));
    const own = all.map((s) => s.answer?.did ?? s.answer?.believes).filter(Boolean).join(' ');
    const at = led.findIndex((ids) => all.some((s) => ids.includes(s.id)));
    const clean = (v, max) => { const t = cut(v, max); return HIDDEN.test(t) ? '' : t; };
    return {
      who: clean(all[0].who, 120), goal: clean(said[key]?.goal || all.map((s) => s.wish).join(' '), 160),
      ended: all.every((s) => s.ended === 'failed') ? 'failed' : all.every((s) => s.ended === 'done') ? 'done' : 'stopped',
      steps: steps.length, minutes: Math.round(all.reduce((n, s) => n + s.minutes, 0) * 10) / 10,
      did: clean(said[key]?.did || own, 300) || (steps.length ? 'It gave no report.' : 'The session did not start.'),
      features: [...new Set(all.flatMap((s) => usedIn(s.steps, s.locale)))], finding: at < 0 ? null : at,
      picture: last?.steps.findLast((t) => t.picture).picture ?? null
    };
  });
}

/** The lead's line on each session, by its key. */
export function saidOf(text) {
  const raw = jsonOf(text)?.records;
  return Object.fromEntries((Array.isArray(raw) ? raw : []).filter((r) => isObj(r) && typeof r.key === 'string').map((r) => [r.key, { goal: words(r.goal, 400), did: words(r.did, 600) }]));
}

/** A box as four fractions of the picture, in order and with some size, or null. */
export function boxOf(v) {
  if (!Array.isArray(v) || v.length !== 4 || !v.every((n) => Number.isFinite(n) && n >= 0 && n <= 1)) return null;
  return v[2] - v[0] > 0.005 && v[3] - v[1] > 0.005 ? v : null;
}

/**
 * The box to ring: the thing's own place as the phone tool wrote it down, when its words are among the step's items,
 * and else the place the lead read off the picture. Fractions of the picture. An item's box is in the picture's pixels.
 */
export function ringBox(moment, step, size) {
  const said = (moment.ring ?? '').toLowerCase();
  // The tool names a thing as a person sees it: button "Map". The words between the marks are its own.
  const own = (i) => (words(i.text, 300).match(/"(.*)"/)?.[1] ?? '').toLowerCase();
  const items = (step?.items ?? []).filter((i) => Array.isArray(i.box) && own(i).length > 2);
  const named = said ? items.filter((i) => said === own(i) || said.includes(`"${own(i)}"`) || said.includes(`'${own(i)}'`)) : [];
  if (named.length === 1 && size) {
    const [x, y, w, h] = named[0].box;
    return boxOf([x / size.width, y / size.height, (x + w) / size.width, (y + h) / size.height].map((n) => Math.min(1, Math.max(0, n)))) ?? moment.box;
  }
  return moment.box;
}

/** Width and height of a JPEG, from its bytes, or null. */
export function jpegSize(bytes) {
  for (let i = 2; i + 9 < bytes.length && bytes[i] === 0xff;) {
    const kind = bytes[i + 1];
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) return { height: bytes.readUInt16BE(i + 5), width: bytes.readUInt16BE(i + 7) };
    i += 2 + bytes.readUInt16BE(i + 2);
  }
  return null;
}

/**
 * The findings' pictures: each moment's own, copied into `<out>/pictures/found`, with a red ring round the thing that is
 * meant. Drawn by a browser page, so there is no new package. A ring that cannot be drawn leaves the plain picture.
 */
async function drawPictures(findings, sessions, out, log) {
  const byId = Object.fromEntries(sessions.map((s) => [s.id, s]));
  mkdirSync(join(out, 'pictures', 'found'), { recursive: true });
  let browser = null;
  try {
    const { chromium } = await import('playwright');
    browser = await chromium.launch();
  } catch (e) { log(`no rings: the browser did not start (${words(e?.message, 100)})`); }
  for (const [i, f] of findings.entries()) {
    f.pictures = [];
    for (const [k, m] of f.moments.entries()) {
      const step = byId[m.session].steps.find((t) => t.n === m.step);
      const from = resolve(out, step.picture);
      if (!existsSync(from)) continue;
      const bytes = readFileSync(from), size = jpegSize(bytes), box = ringBox(m, step, size);
      let made = bytes;
      if (browser && size && box) {
        try {
          const page = await browser.newPage({ viewport: size });
          const pad = 6, [l, t, r, b] = [box[0] * size.width, box[1] * size.height, box[2] * size.width, box[3] * size.height];
          await page.setContent(`<body style="margin:0"><img src="data:image/jpeg;base64,${bytes.toString('base64')}" style="display:block"><svg width="${size.width}" height="${size.height}" style="position:absolute;left:0;top:0"><rect x="${Math.max(2, l - pad)}" y="${Math.max(2, t - pad)}" width="${Math.min(size.width - 4, r - l + 2 * pad)}" height="${Math.min(size.height - 4, b - t + 2 * pad)}" rx="12" fill="none" stroke="#e00000" stroke-width="4"/></svg></body>`);
          made = await page.screenshot({ type: 'jpeg', quality: 80 });
          await page.close();
          m.ringed = true;
        } catch { /* the plain picture shows it too */ }
      }
      const name = `pictures/found/${i + 1}-${k + 1}-${basename(step.picture)}`;
      writeFileSync(join(out, name), made);
      f.pictures.push(name);
      m.plain = step.picture;
    }
  }
  await browser?.close();
}

/** Mends a finding's title and problem until foundFixProblems is silent, at most MENDS times. */
async function mendWords(f, { run, group, out }) {
  for (let i = 0; i < MENDS; i++) {
    const problems = foundFixProblems({ title: f.title, problem: f.problem });
    if (!problems.length) return f;
    const done = await run({ agent: `app-agents-${group}`, label: 'mend words', ...MEND, prompt: mendPrompt({ ...f, problems }), tools: [], cwd: sessionDir(out, 'mend') });
    const said = jsonOf(done.text);
    if (words(said?.title, 200)) f.title = words(said.title, 200);
    if (words(said?.problem, 1200)) f.problem = words(said.problem, 1200);
  }
  return f;
}

/** The lines of the sessions that a finding points to, for the second look. */
const notesOf = (sessions) => (f) => [...new Set(f.moments.map((m) => m.session))].map((id) => sessionText(sessions.find((s) => s.id === id))).join('\n\n').slice(0, 14_000);

/**
 * Reads the sessions and writes `<out>/findings.json`. `sessions` are { id, who, wish, phone, ended, true, minutes, steps,
 * answer, detour, after, person }. `situation` says what they were in, for the ops dashboard, and `extra` is more that code found, said to the lead. `ready` are findings that code made itself
 * (a screen that became slower): they skip the lead, not the count. No finding comes from the sessions in `leftOut`, and
 * `more` are records of who acted nobody (the supervisor). Also writes `judge.json`: what fell, and why.
 */
export async function judge({ group, out, sessions, situation = null, extra = '', ready = [], leftOut = [], more = [], run = claudeSession, log = console.log, minutes = LEAD.minutes, look = secondLooks, small = false }) {
  const seen = sessions.filter((s) => s.steps.length && !leftOut.includes(s.id));
  let proposed = [], usd = 0, lead = null;
  if (seen.length) {
    lead = await run({ agent: `app-agents-${group}`, label: 'lead', model: LEAD.model, effort: small ? 'medium' : LEAD.effort, minutes, system: leadSystem({ max: MAX_PROPOSED }),
      prompt: leadPrompt({ sessions: seen.map(sessionText), keys: [...new Set(seen.map(recordKey))], extra, dir: resolve(out), group }), tools: [`Read(/${resolve(out)}/**)`], cwd: sessionDir(out, 'lead'), addDirs: [resolve(out)] });
    usd += lead.used?.usd ?? 0;
    proposed = proposedOf(lead.text, seen);
    log(`The lead read ${seen.length} sessions and proposed ${proposed.length}.`);
  }
  await drawPictures(proposed, seen, out, log);
  const looked = proposed.length ? await look(proposed, { dir: out, group, run, notesOf: notesOf(seen) }) : [];
  const stood = [];
  for (const { finding, look: l } of looked) {
    usd += l.usd ?? 0;
    if (!l.stands) continue;
    const f = { ...finding, ...l.better };
    // A ring on the wrong thing misleads more than no ring: that picture goes back to the plain one.
    f.moments.forEach((m, i) => { if (m.ringed && l.rings[i] === false && f.pictures[i]) writeFileSync(join(out, f.pictures[i]), readFileSync(resolve(out, m.plain))); });
    stood.push(await mendWords(f, { run, group, out }));
  }
  const kept = [...ready, ...stood].filter((f) => !HIDDEN.test(JSON.stringify([f.title, f.problem, f.shows, f.change, f.steps]))).sort((a, b) => a.priority - b.priority).slice(0, MAX_FINDINGS);
  const findings = kept.map(({ title, problem, shows, change, priority, seen: n, steps, pictures, proof }) => ({ title, problem, shows, change, priority, seen: n, steps, pictures, proof: proof ?? { kind: 'pictures', file: null, command: null } }));
  const ran = [...more, ...recordsOf(sessions, { said: saidOf(lead?.text), led: kept.map((f) => (f.moments ?? []).map((m) => m.session)) })];
  writeFileSync(join(out, 'findings.json'), `${JSON.stringify({ group, situation: situation && !HIDDEN.test(situation) ? cut(situation, 600) : null, ran, findings }, null, 2)}\n`);
  writeFileSync(join(out, 'judge.json'), `${JSON.stringify({ lead: lead ? { ok: lead.ok, minutes: lead.minutes, said: proposed.length ? undefined : words(lead.text, 1500) } : null, looked: looked.filter(({ look: l }) => !HIDDEN.test(JSON.stringify([l.why, l.code]))).map(({ finding, look: l }) => ({ title: finding.title, stands: l.stands, why: l.why, code: l.code, pictures: finding.pictures })) }, null, 2)}\n`);
  log(`${findings.length} finding${findings.length === 1 ? '' : 's'} stood after the second look.`);
  return { findings, usd, leadOk: !seen.length || Boolean(lead?.ok) };
}

/** The place of a group's folder, made and open to read. */
export function outDir(path) {
  process.umask(0o022);
  const out = resolve(path);
  mkdirSync(dirname(out), { recursive: true });
  mkdirSync(out, { recursive: true });
  return out;
}
