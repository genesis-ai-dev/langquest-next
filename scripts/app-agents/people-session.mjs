// One person's turn with the phone (docs/app-agents.md, groups 1 and 2): a Claude session that may only run the phone
// tool and open its own pictures, and what code knows of it afterwards: the steps, the answer, the way it took.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { claudeSession } from './session.mjs';
import { jsonOf } from './people.mjs';
import { MAX_STEPS, personPrompt, personSystem } from './people-prompts.mjs';
import { sessionDir } from './people-work.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

/** The middle one of some numbers (the lower of two middles), or null of none. */
export function median(numbers) {
  const n = numbers.filter(Number.isFinite).sort((a, b) => a - b);
  return n.length ? n[Math.floor((n.length - 1) / 2)] : null;
}

/** Actions that are a step of a person: looking and ending are not. */
const ACTS = new Set(['tap', 'type', 'paste', 'enter', 'scroll', 'back', 'hold', 'drag', 'open']);
export const actsOf = (steps) => steps.filter((s) => ACTS.has(s.action)).length;

/**
 * How a session ended, for the issue and the lead: `done` when the person believes the wish came true and the server does
 * not say otherwise, `failed` when the session or the phone broke, else `stopped`, also when the time was over.
 */
export function endedOf({ ok, timedOut = false, answer, truth, steps }) {
  if (!steps.length || (!answer && !ok && !timedOut)) return 'failed';
  return (truth ?? answer?.reached === true) && answer?.reached !== false ? 'done' : 'stopped';
}

/** How far a way is from the shortest one we know, in words, or null when it is no detour: twice as long and 3 steps more. */
export function detourOf(acts, shortest, where = 'the shortest way we know') {
  if (!shortest || acts < shortest * 2 || acts < shortest + 3) return null;
  return `${acts} steps, and ${where} has ${shortest}`;
}

/** The trail of a phone as steps of a session: only what came after step `from`, with pictures as paths inside `out`. */
export function stepsOf(trail, out, from = 0) {
  return (trail ?? []).filter((s) => s.n > from).map((s) => ({
    n: s.n, action: s.action, target: s.target ?? null, name: s.name ?? null, screen: s.screen ?? null, settleMs: s.settleMs ?? null, problems: s.problems ?? [],
    picture: s.picture ? relative(resolve(out), resolve(out, s.picture)) : null, items: s.items ?? [], ...(s.said ? { said: s.said } : {}), ...(s.ended ? { ended: s.ended, why: s.why } : {})
  }));
}

/** The last number of a phone's trail, before a turn starts. */
export const lastStep = (trail) => Math.max(0, ...(trail ?? []).map((s) => s.n));

/**
 * One person uses the app. `phones` is startPhones' answer, `phone` the id of the phone in it, `out` the group's folder.
 * The session may run the phone tool and open the JPEGs of its own phone, and nothing else: the phone's trail.jsonl
 * holds names that a sighted person cannot see. Resolves the session as the lead reads it (sessionText), without `true`.
 */
export async function useTheApp({ phones, phone, id, person, me, wish, news, word, out, group, minutes, maxSteps = MAX_STEPS, model = 'sonnet', effort = 'low', run = claudeSession }) {
  const from = lastStep(await phones.trail(phone));
  await phones.control(phone, 'reset-end').catch(() => {});
  // Who has no account yet knows an address and a secret word of their own, as a person does.
  const mine = me ?? phones.world.people?.[phone];
  const pictures = join(dirname(phones.cli), phone);
  const done = await run({ agent: `app-agents-${group}`, label: id, model, effort, minutes, system: personSystem({ life: person.life, reads: person.reads, cli: phones.cli, maxSteps }),
    prompt: personPrompt({ wish, news, word, me: mine && !mine.id ? mine : null }),
    tools: [`Bash(node ${phones.cli}:*)`, `Read(/${pictures}/**/*.jpg)`], cwd: sessionDir(out, id), addDirs: [pictures], env: { PHONE_URL: phones.url, PHONE_KEY: phones.people[phone].key } });
  const typed = (s) => (mine?.password && s.target ? { ...s, target: s.target.replaceAll(mine.password, '•••') } : s);
  const steps = stepsOf(await phones.trail(phone), out, from).map(typed), end = steps.findLast((s) => s.ended);
  // A session that its time stopped has no last answer: what it told the phone at its end, if it did, is its answer.
  const answer = jsonOf(done.text) ?? (end ? { reached: end.ended === 'done', believes: end.why } : null);
  return { id, who: person.who ?? person.name, wish, news: news || null, phone: `${person.size}, speaks ${person.locale}, reads ${person.reads}`, locale: person.locale, minutes: done.minutes, steps, answer, ok: done.ok, timedOut: Boolean(done.timedOut), usd: done.used?.usd ?? 0 };
}

/** The world in a file of its own while `work` runs: it holds passwords of the local server, so never in the group's folder. */
export async function withWorldFile(world, work) {
  const dir = mkdtempSync(join(tmpdir(), 'app-agents-world-'));
  try {
    const file = join(dir, 'world.json');
    writeFileSync(file, JSON.stringify(world), { mode: 0o600 });
    return await work(file);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** Asks people-facts.mjs, which needs tsx: `op` is facts, invite or do. Rejects with its last line when it fails. */
export function askServer(worldFile, op, args = {}) {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, ['--import', 'tsx', join(HERE, 'people-facts.mjs'), worldFile, op, JSON.stringify(args)], { cwd: resolve(HERE, '..', '..'), stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '', err = '';
    child.stdout.on('data', (c) => (text += c));
    child.stderr.on('data', (c) => (err = (err + c).slice(-3000)));
    child.on('error', fail);
    child.on('close', (code) => {
      try {
        if (code === 0) return done(JSON.parse(text.trim().split('\n').at(-1)));
      } catch { /* said below */ }
      fail(new Error(`people-facts ${op}: ${err.split('\n').find((l) => /Error/.test(l)) ?? `ended with code ${code}`}`));
    });
  });
}

/** Whether this machine can run the group at all: the app answers on its port. */
export function appAnswers(port) {
  try { execFileSync('curl', ['-fsS', '-o', '/dev/null', '--max-time', '10', `http://localhost:${port}/version.json`], { stdio: 'ignore' }); return true; } catch { return false; }
}
