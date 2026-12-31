#!/usr/bin/env node
// Group 1 of the agents that use the app (docs/app-agents.md): new people. Each agent is one person who gets only a wish
// ("Say the story of Luke 13 ...") and a phone, and does not know the app. Ten sessions a week, a different mix each week
// (people.mjs), then one lead, a second look at what it proposes, and at most three findings.
//
//   node scripts/app-agents/new-people.mjs <out-dir>            this week's mix
//        --week <n>          the mix of another week (people.mjs weekNumber)
//        --only <id,id>      only these sessions of the mix, or any "<goal>-<person>"
//        --minutes <n>       at most this many minutes for one person (default 14)
//        --no-judge          stop before the lead: the sessions are in sessions.json
//        --judge-only        only the lead and the second look, on the sessions.json that is there
//   APP_AGENTS_SMALL=1       two people, one wish each, few steps: proves that the whole chain works
//
// Needs the local stack and the app on UI_PORT (e2e/ui-web.sh). Each person has a world of their own, so that nobody
// finds what another one did. The log says counts and names of sessions only: it is public.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { atMost } from './session.mjs';
import { GOALS, mixOf, NAMES, PEOPLE, weekNumber } from './people.mjs';
import { usedIn } from './people-features.mjs';
import { judge, outDir } from './people-judge.mjs';
import { actsOf, appAnswers, askServer, detourOf, endedOf, median, useTheApp, withWorldFile } from './people-session.mjs';

const GROUP = 'new-people';
/** Sessions at the same time: each has a browser of its own, and the machine has 4 CPUs. */
const SIDE_BY_SIDE = 3;
/** After this long no new person starts, so that the lead and the second look still fit in 90 minutes. */
const START_UNTIL_MS = 50 * 60_000;
/** The small run: one person who reads English and one who reads Swahili. */
const SMALL = [{ id: 'say-it-is-good-ana', goal: 'say-it-is-good', person: 'ana' }, { id: 'say-story-neema', goal: 'say-story', person: 'neema' }];

/** The sessions that the command asks for. */
export function chosenOf({ week, only = null, small = false }) {
  if (only) {
    return only.map((id) => {
      const goal = Object.keys(GOALS).find((g) => id.startsWith(`${g}-`)), person = goal && id.slice(goal.length + 1);
      if (!PEOPLE[person]) throw new Error(`no session ${id}`);
      return { id, goal, person };
    });
  }
  return small ? SMALL : mixOf(week);
}

/** Marks detours: against the way we know, or else the middle one of those who reached the same wish. */
export function withDetours(sessions, goals = GOALS) {
  return sessions.map((s) => {
    const others = sessions.filter((o) => o.goal === s.goal && o.id !== s.id && o.ended === 'done').map((o) => actsOf(o.steps));
    const known = goals[s.goal].known;
    const detour = known ? detourOf(actsOf(s.steps), known) : detourOf(actsOf(s.steps), median(others), 'another person who reached the same wish');
    return { ...s, detour };
  });
}

/** What the people were in, for the ops dashboard. */
export const situationOf = (sessions) => `${sessions.length} people who had never seen the app each got one wish and a phone. The invented organization "${NAMES.org}" tells the stories of Luke in the invented language ${NAMES.languages.A}. Some people are in its team, and some come in new.`;

/** One person, one world, one phone. Never rejects: a person whose phone did not start is a session with no steps. */
async function onePerson({ id, goal: goalId, person: personId }, { startPhones, out, port, minutes, maxSteps, run, log }) {
  const goal = GOALS[goalId], person = PEOPLE[personId];
  const empty = { id, goal: goalId, who: person.who, wish: '', phone: '', minutes: 0, steps: [], answer: null, true: null, ended: 'failed', usd: 0 };
  let phones = null;
  try {
    phones = await startPhones({ out: join(out, 'pictures', id), port, names: NAMES, people: [{ id: personId, start: goal.start, locale: goal.locale ?? person.locale, size: person.size, reads: person.reads }] });
    return await withWorldFile(phones.world, async (file) => {
      const w = phones.world;
      if (goal.message) await phones.control(personId, 'link', { link: (await askServer(file, 'invite', { name: person.name })).link, from: w.accounts.COORD.name, words: goal.message });
      const before = goal.true ? await askServer(file, 'facts') : null;
      const wish = goal.say(w);
      const session = await useTheApp({ phones, phone: personId, id, person: { ...person, locale: goal.locale ?? person.locale }, wish, out, group: GROUP, minutes, maxSteps, run });
      // The app sends in the background: what the person left on the phone gets a moment to arrive.
      let truth = null;
      if (goal.true) {
        for (let i = 0; i < 4 && !truth; i++) {
          if (i) await new Promise((r) => setTimeout(r, 5_000));
          truth = Boolean(goal.true(await askServer(file, 'facts'), phones.world, before));
        }
      }
      const ended = endedOf({ ok: session.ok, timedOut: session.timedOut, answer: session.answer, truth, steps: session.steps });
      log(`${id}: ${ended}, ${session.steps.length} steps, ${session.minutes} minutes`);
      return { ...session, goal: goalId, true: truth, ended };
    });
  } catch (e) {
    log(`${id}: did not run (${String(e?.message ?? e).split('\n')[0].slice(0, 200)})`);
    return empty;
  } finally {
    await phones?.stop().catch(() => {});
  }
}

export async function newPeople({ out, port = Number(process.env.UI_PORT || 8787), week = weekNumber(), only = null, small = Boolean(process.env.APP_AGENTS_SMALL), minutes, startPhones, run, log = console.log, withJudge = true }) {
  const started = Date.now();
  const chosen = chosenOf({ week, only, small });
  log(`New people, week ${week}: ${chosen.length} sessions.`);
  const opts = { startPhones, out, port, minutes: minutes ?? (small ? 6 : 14), ...(small ? { maxSteps: 16 } : {}), run, log };
  const sessions = withDetours(await atMost(SIDE_BY_SIDE, chosen.map((c) => async () => {
    if (Date.now() - started > START_UNTIL_MS) { log(`${c.id}: no time left`); return null; }
    return onePerson(c, opts);
  })).then((all) => all.filter(Boolean)));
  writeFileSync(join(out, 'sessions.json'), `${JSON.stringify(sessions)}\n`);
  const planned = [...new Set(chosen.flatMap((c) => GOALS[c.goal].features))], used = [...new Set(sessions.flatMap((s) => usedIn(s.steps, s.locale)))];
  writeFileSync(join(out, 'features.json'), `${JSON.stringify({ at: new Date().toISOString(), planned, used }, null, 1)}\n`);
  const usd = sessions.reduce((n, s) => n + s.usd, 0);
  if (!withJudge) return { sessions, usd };
  const judged = await judge({ group: GROUP, out, sessions, situation: situationOf(sessions), run, log, small });
  log(`About US$${(usd + judged.usd).toFixed(2)} at list price, ${Math.round((Date.now() - started) / 60_000)} minutes.`);
  return { sessions, ...judged, usd: usd + judged.usd };
}

if (process.argv[1]?.endsWith('new-people.mjs')) {
  const [dir, ...rest] = process.argv.slice(2);
  const value = (name) => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : null; };
  if (!dir || dir.startsWith('--')) { console.error('usage: node scripts/app-agents/new-people.mjs <out-dir> [--week n] [--only id,id] [--minutes n] [--no-judge | --judge-only]'); process.exit(2); }
  const out = outDir(dir), port = Number(process.env.UI_PORT || 8787), small = Boolean(process.env.APP_AGENTS_SMALL);
  let ok;
  if (rest.includes('--judge-only')) {
    if (!existsSync(join(out, 'sessions.json'))) { console.error('no sessions.json there'); process.exit(2); }
    const sessions = JSON.parse(readFileSync(join(out, 'sessions.json'), 'utf8'));
    ok = (await judge({ group: GROUP, out, sessions, situation: situationOf(sessions), small })).leadOk;
  } else {
    if (!appAnswers(port)) { console.error(`The app does not answer on port ${port} (e2e/ui-web.sh).`); process.exit(1); }
    const { startPhones } = await import('../../e2e/agents/phones.mjs');
    const { sessions, leadOk = true } = await newPeople({ out, port, startPhones, week: Number(value('--week') ?? weekNumber()), only: value('--only')?.split(',') ?? null, small, minutes: Number(value('--minutes')) || undefined, withJudge: !rest.includes('--no-judge') });
    // Its work was not done when nobody got to use the app, or nobody read what they did.
    ok = sessions.some((s) => s.steps.length) && leadOk;
  }
  process.exit(ok ? 0 : 1);
}
