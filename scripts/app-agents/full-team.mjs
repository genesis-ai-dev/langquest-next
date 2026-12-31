#!/usr/bin/env node
// Group 2 of the agents that use the app (docs/app-agents.md): a full team. A planner invents one or two organizations,
// the people in them and four weeks of their work (full-team-planner.mjs), other than the runs before and with the parts
// of the app that those used least. Then each person's agent takes its turns on a phone of its own, in one made-up world:
// what one person leaves, the next one needs. After each turn code reads the local server, and looks at the phone of the
// person whom it should reach; a supervisor reads the turn before any that needs it starts (people-supervisor.mjs). The
// app's speed is measured too (full-team-speed.mjs). Then one lead, a second look, and at most three findings.
//
//   node scripts/app-agents/full-team.mjs <out-dir>
//        --plan <file>       play the plan in this file, and ask no planner
//        --only <id,id>      only these turns of the plan
//        --minutes <n>       at most this many minutes for one turn (default 11)
//        --no-judge          stop before the lead: the turns are in sessions.json
//        --judge-only        only the lead and the second look, on the sessions.json that is there
//   APP_AGENTS_SMALL=1       2 or 3 people, 2 or 3 turns, one organization: proves that the whole chain works
//   APP_AGENTS_EARLIER       the folder with the earlier runs' files: plan.json, features.json and speed.json
//
// Needs the local stack and the app on UI_PORT (e2e/ui-web.sh). The log says counts and names of steps only: it is public.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { randomBytes } from 'node:crypto';
import { usedBefore, usedIn } from './people-features.mjs';
import { judge, outDir } from './people-judge.mjs';
import { appAnswers, askServer, endedOf, useTheApp, withWorldFile } from './people-session.mjs';
import { supervisor } from './people-supervisor.mjs';
import { cameTrue, namesOf, planProblems, readPlan, readyTurns, repairOf } from './full-team-plan.mjs';
import { earlierSituations, makePlan } from './full-team-planner.mjs';
import { earlierRuns, itemsOf, measure, phoneDo, slowerSteps, slowFinding } from './full-team-speed.mjs';

const GROUP = 'full-team';
/** Turns at the same time: each has a browser page and a Claude, and the machine has 4 CPUs. */
const SIDE_BY_SIDE = 3;
/** A turn can hold two or three things to do, so a person has a few more steps here than a new one with one wish. */
const MAX_STEPS = 30;
/** After this long no turn starts, so that the last ones, the lead and the second look still end within 90 minutes. */
const START_UNTIL_MS = 48 * 60_000;
/** Who a person is, in the words of the lead and of the issue. */
const ROLES = {
  ADMIN: 'organization admin', COORD: 'coordinator', LADMIN: 'language lead', TRANS: 'translator', REV: 'reviewer', TREV: 'translator and reviewer', VIEW: 'viewer',
  KEPT: 'translator without an email address', NOORG: 'person with no team yet', OWNER2: 'organization admin of the second organization', new: 'new person'
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const first = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 200);
/** Words as people compare them: "Luke 13:1–9" and "Luke 13:1-9" are the same. */
const plain = (s) => String(s).replace(/[–—]/g, '-').replace(/\s+/g, ' ').toLowerCase();

/** The phones of a plan, for startPhones: one for each person who has one, and code's own, in English, to look at. */
export function phonesOf(plan) {
  const accountOf = (id) => plan.people.find((p) => p.id === id);
  const own = plan.people.filter((p) => !p.shares).map((p) => ({ id: p.id, locale: p.speaks, size: p.phone, reads: p.reads, start: p.account === 'new' ? 'new' : p.account === 'NOORG' ? 'no-team' : { account: p.account, language: p.language } }));
  const looked = [...new Map(plan.turns.filter((t) => t.reaches).map((t) => accountOf(t.reaches.who)).map((p) => [p.account, p])).values()].filter((p) => p.account !== 'NOORG');
  const code = [{ account: 'TRANS', language: 'A' }, ...looked.filter((p) => p.account !== 'TRANS')].map(({ account, language }) => ({ id: `code-${account.toLowerCase()}`, locale: 'en', size: 'phone', reads: 'all', start: { account, language } }));
  return [...own, ...code];
}

/** The newest link that a person's phone copied or sent in these steps, as they would paste it into a message. */
export function linkIn(steps) {
  const said = steps.flatMap((s) => s.said ?? []).reverse();
  return said.map((t) => String(t).match(/(?:https?|langquestnext):\/\/[^\s"<>]+/)?.[0]).find(Boolean) ?? null;
}

/** Opens the app afresh on a phone, as somebody does who takes it up days later. */
async function takeUp(phones, id) {
  await phones.control(id, 'close-app');
  await phones.control(id, 'open-app');
}

/**
 * Whether `words` stand on the first screen of the person whom a turn should reach, seen with code's own phone of the
 * same account. In words for the lead, with the picture. It never fails the turn.
 */
async function reached({ phones, plan, turn, out }) {
  const { who, words } = turn.reaches, person = plan.people.find((p) => p.id === who), id = `code-${person.account.toLowerCase()}`;
  if (!phones.people[id]) return '';
  try {
    let seen = false, more = '';
    for (let i = 0; i < 3 && !seen; i++) {
      if (i) await sleep(8_000);
      await takeUp(phones, id);
      let items = itemsOf(phoneDo(phones, id, 'look'));
      seen = items.some((x) => plain(x.words).includes(plain(words)));
      const rest = items.find((x) => /^\d+ more for you$/.test(x.words));
      if (!seen && rest) {
        items = itemsOf(phoneDo(phones, id, 'tap', rest.n));
        seen = items.some((x) => plain(x.words).includes(plain(words)));
        if (seen) more = `, but only after a touch on "${rest.words}"`;
      }
    }
    const picture = (await phones.trail(id)).at(-1)?.picture;
    return `on the first screen of ${person.name}, "${words}" ${seen ? `stands there${more}` : 'does NOT stand there'} (${picture ? relative(out, picture) : 'no picture'}).`;
  } catch (e) { return `the look at ${person.name}'s phone did not work (${first(e)}).`; }
}

/** One turn: the phone, the message, the person, what is true after it, and the supervisor's look. Never rejects. */
async function oneTurn({ turn, plan, phones, world, file, out, links, watch, minutes, maxSteps, run, log }) {
  const person = plan.people.find((p) => p.id === turn.who), phone = person.shares ?? person.id, id = `turn-${turn.id}-${person.id}`;
  const base = { id, person: person.id, turn: turn.id, week: turn.week, who: `${person.name}, ${ROLES[person.account]}`, wish: turn.wish, news: turn.news || null, features: turn.features };
  const notes = [];
  let session = null, before = null, read = false;
  const facts = () => askServer(file, 'facts').catch(() => askServer(file, 'facts'));
  try {
    await phones.control(phone, 'online').catch(() => {});
    await takeUp(phones, phone);
    if (turn.message) {
      const from = plan.people.find((p) => p.id === turn.message.from);
      let link = links.get(turn.message.turn);
      if (!link) {
        link = (await askServer(file, 'invite', { as: person.language === 'C' ? 'OWNER2' : 'COORD', name: person.name, language: person.language })).link;
        if (turn.message.turn) notes.push(`no link left ${from.name}'s phone, so code made the one in this message.`);
      }
      await phones.control(phone, 'link', { link, from: from.name, words: turn.news || 'This is for you. Open it, and you are with us.' });
    }
    if (turn.offline) {
      // The app is loaded and has its work before the internet goes, as on a phone that left the town an hour ago.
      phoneDo(phones, phone, 'look');
      await sleep(6_000);
      await phones.control(phone, 'offline');
    }
    before = await facts();
    const look = { life: `Your name is ${person.name}. ${person.life}`, reads: person.reads, size: person.phone, locale: person.speaks, who: base.who };
    // Two people can share a phone. The second one has an address of their own.
    const me = person.account === 'new' && person.shares ? { email: `${person.id}-${world.run ?? 'team'}@example.test`, password: `quiet-river-${randomBytes(2).toString('hex')}` } : undefined;
    session = await useTheApp({ phones, phone, id, person: look, me, wish: turn.wish, news: turn.message ? '' : turn.news, word: watch.word(person.id), out, group: GROUP, minutes, maxSteps, run });
    if (turn.offline) await phones.control(phone, 'online');
    const link = linkIn(session.steps);
    if (link) links.set(turn.id, link);

    // The app sends in the background: what the person left on the phone gets a moment to arrive.
    let truth = null, there = true, now = null;
    for (let i = 0; turn.leaves && i < 6 && !truth; i++) {
      if (i) await sleep(5_000);
      now = await facts();
      truth = cameTrue(turn, plan, now, before);
    }
    // Before code does or looks at anything more: what the person did goes through the supervisor.
    const seen = await watch.read({ ...session, ...base }, before, now ?? await facts().catch(() => null));
    read = true;
    if (seen.verdict !== 'go') notes.push(`the supervisor said ${seen.verdict}: ${seen.why}`);
    if (turn.leaves && !truth && !watch.stopped) {
      const mend = repairOf(turn, plan);
      there = Boolean(mend) && await askServer(file, 'do', mend).then(() => true, () => false);
      if (mend) {
        notes.push(there ? `after this turn code did "${turn.leaves.kind}" for ${person.name}, so that the next person had work.` : `code could not do "${turn.leaves.kind}" for ${person.name} either.`);
      }
    }
    if (turn.reaches && there && !watch.stopped) notes.push(await reached({ phones, plan, turn, out }));
    const ended = endedOf({ ok: session.ok, timedOut: session.timedOut, answer: session.answer, truth, steps: session.steps });
    log(`${id}: ${ended}, ${session.steps.length} steps, ${session.minutes} minutes`);
    return { ...session, ...base, true: truth, ended, after: notes.join(' ') };
  } catch (e) {
    log(`${id}: did not run (${first(e)})`);
    // What a person did goes through the supervisor also when something broke after it.
    if (session && !read) await watch.read({ ...session, ...base }, before, await facts().catch(() => null));
    await phones.control(phone, 'online').catch(() => {});
    return { ...base, phone: '', locale: person.speaks, minutes: 0, steps: [], answer: null, ok: false, true: null, ended: 'failed', after: notes.join(' '), usd: 0 };
  }
}

/** Plays the turns: each when the turns it needs have ended and its phone is free, and none once `stopped` says so. Resolves the sessions, in the plan's order. */
export async function playTurns(plan, { turn: play, until = Infinity, stopped = () => false, now = Date.now, log = console.log }) {
  const ended = new Set(), busy = new Map(), done = [];
  for (;;) {
    const ready = now() < until && !stopped() ? readyTurns(plan, ended, new Set(busy.keys())) : [];
    for (const t of ready.slice(0, SIDE_BY_SIDE - busy.size)) busy.set(t.id, play(t).then((s) => { done.push(s); busy.delete(t.id); ended.add(t.id); }));
    if (!busy.size) break;
    await Promise.race(busy.values());
  }
  const left = plan.turns.length - done.length;
  if (left) log(`${left} turns ${stopped() ? 'did not start, as the supervisor stopped the run' : 'had no time left'}.`);
  const order = plan.turns.map((t) => t.id);
  return done.sort((a, b) => order.indexOf(a.turn) - order.indexOf(b.turn));
}

/** What the lead hears of the whole story, before the turns. */
export const storyText = (plan, left, stopped = null) => `The situation that a planner invented for this run: ${plan.situation}
Why a real team could be in it: ${plan.possible}
The turns, with those each one needed: ${plan.turns.map((t) => `${t.id} (week ${t.week}, ${t.who}${t.after.length ? `, after ${t.after.join(' and ')}` : ''}${t.offline ? ', without internet' : ''})`).join('; ')}.${left.length ? ` Not played, as ${stopped ? `the supervisor stopped the run (${stopped})` : 'the time was over'}: ${left.join(', ')}.` : ''}
Each session begins with the app opened afresh. A turn that asks for something that an earlier turn did not leave is not a fault of the app. Beeps stand for voices.`;

export async function fullTeam({ out, port = Number(process.env.UI_PORT || 8787), small = Boolean(process.env.APP_AGENTS_SMALL), earlier = process.env.APP_AGENTS_EARLIER || null, plan: given = null, only = null, minutes, startPhones, run, log = console.log, withJudge = true }) {
  const started = Date.now();
  let usd = 0, plan = given, by = 'file';
  if (!plan) ({ plan, by, usd } = await makePlan({ out, small, used: usedBefore(earlier), earlier: earlierSituations(earlier), run, log }));
  if (only) plan = { ...plan, turns: plan.turns.filter((t) => only.includes(t.id)).map((t) => ({ ...t, after: t.after.filter((a) => only.includes(a)) })) };
  writeFileSync(join(out, 'plan.json'), `${JSON.stringify({ at: new Date().toISOString(), by, ...plan }, null, 1)}\n`);
  log(`Full team: ${plan.people.length} people, ${plan.turns.length} turns (plan by the ${by}).`);

  const phones = await startPhones({ out: join(out, 'pictures'), port, names: namesOf(plan), people: phonesOf(plan) });
  let sessions = [], slow = [], watch = null;
  try {
    // The speed first: the world is the same each week only as long as nobody has worked in it.
    try {
      const now = await measure(phones, 'code-trans', small ? 1 : 3), runs = earlierRuns(earlier);
      const check = slowerSteps(now, runs);
      const again = check.some((s) => s.kind === 'check') ? await measure(phones, 'code-trans', 3) : null;
      slow = again ? slowerSteps(now, runs, again) : check;
      writeFileSync(join(out, 'speed.json'), `${JSON.stringify({ ...now, small, again, compared: runs.length, slower: slow }, null, 1)}\n`);
      log(`Speed: ${Object.keys(now.steps).length} steps measured, ${runs.length} earlier runs, ${slow.length} slower.`);
    } catch (e) { log(`The speed was not measured (${first(e)}).`); }

    const links = new Map(), maxSteps = small ? 24 : MAX_STEPS;
    sessions = await withWorldFile(phones.world, async (file) => {
      const start = await askServer(file, 'facts').catch(() => null);
      // A stop ends the phones that are in use too, so that nobody works on.
      watch = supervisor({ plan, start, out, run, log, onStop: () => Promise.all(plan.people.map((p) => phones.control(p.id, 'end').catch(() => {}))) });
      return playTurns(plan, {
        until: started + START_UNTIL_MS, stopped: () => Boolean(watch.stopped), log,
        turn: (turn) => oneTurn({ turn, plan, phones, world: phones.world, file, out, links, watch, minutes: minutes ?? (small ? 6 : 11), maxSteps, run, log })
      });
    });
  } finally { await phones.stop().catch(() => {}); }

  writeFileSync(join(out, 'sessions.json'), `${JSON.stringify(sessions)}\n`);
  const planned = [...new Set(plan.turns.flatMap((t) => t.features))], used = [...new Set(sessions.flatMap((s) => usedIn(s.steps, s.locale)))];
  writeFileSync(join(out, 'features.json'), `${JSON.stringify({ at: new Date().toISOString(), situation: plan.situation, planned, used }, null, 1)}\n`);
  log(`${planned.length} features planned, ${used.length} used.`);
  usd += sessions.reduce((n, s) => n + s.usd, 0) + watch.usd;
  const record = watch.record(), leftOut = watch.leftOut();
  if (!withJudge) return { sessions, usd };
  const judged = await judgeTeam({ out, plan, sessions, slow, small, stopped: watch.stopped, leftOut, more: [record], run, log });
  log(`About US$${(usd + judged.usd).toFixed(2)} at list price, ${Math.round((Date.now() - started) / 60_000)} minutes.`);
  return { sessions, ...judged, usd: usd + judged.usd };
}

function judgeTeam({ out, plan, sessions, slow, small, stopped = null, leftOut = [], more = [], run, log }) {
  const left = plan.turns.map((t) => t.id).filter((id) => !sessions.some((s) => s.turn === id));
  return judge({ group: GROUP, out, sessions, situation: plan.situation, extra: storyText(plan, left, stopped), leftOut, more, ready: [slowFinding(slow)].filter(Boolean), run, log, small });
}

if (process.argv[1]?.endsWith('full-team.mjs')) {
  const [dir, ...rest] = process.argv.slice(2);
  const value = (name) => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : null; };
  if (!dir || dir.startsWith('--')) { console.error('usage: node scripts/app-agents/full-team.mjs <out-dir> [--plan file] [--only id,id] [--minutes n] [--no-judge | --judge-only]'); process.exit(2); }
  const out = outDir(dir), port = Number(process.env.UI_PORT || 8787), small = Boolean(process.env.APP_AGENTS_SMALL);
  const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
  let ok;
  if (rest.includes('--judge-only')) {
    if (!existsSync(join(out, 'sessions.json'))) { console.error('no sessions.json there'); process.exit(2); }
    const slow = existsSync(join(out, 'speed.json')) ? json(join(out, 'speed.json')).slower : [];
    ok = (await judgeTeam({ out, plan: json(join(out, 'plan.json')), sessions: json(join(out, 'sessions.json')), slow, small })).leadOk;
  } else {
    if (!appAnswers(port)) { console.error(`The app does not answer on port ${port} (e2e/ui-web.sh).`); process.exit(1); }
    const plan = value('--plan') ? readPlan(json(value('--plan'))) : null;
    if (value('--plan')) {
      const { hard } = planProblems(plan, { small });
      if (hard.length) { console.error(`This plan cannot be played:\n${hard.map((h) => `- ${h}`).join('\n')}`); process.exit(2); }
    }
    const { startPhones } = await import('../../e2e/agents/phones.mjs');
    const { sessions, leadOk = true } = await fullTeam({ out, port, startPhones, plan, small, only: value('--only')?.split(',') ?? null, minutes: Number(value('--minutes')) || undefined, withJudge: !rest.includes('--no-judge') });
    ok = sessions.some((s) => s.steps.length) && leadOk;
  }
  process.exit(ok ? 0 : 1);
}
