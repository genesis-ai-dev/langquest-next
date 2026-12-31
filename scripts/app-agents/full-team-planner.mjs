// The planner of group 2 (docs/app-agents.md, "A full team"): one Claude session that invents this run's situation, the
// people in it and their turns, so that no two weeks are the same story and all the app's features get used over time.
// Caleb Koster, 2026-12-31: "the agentic user teams you're setting up should think of creative ways of using all the
// features of the app, while staying within the confines of one or two organizations, but they can make several projects.
// The given situation within those orgs should only ever be within the bounds of at least somewhat possible for what a
// real-world team might do." Code checks the plan (full-team-plan.mjs planProblems), a second session asks whether a real
// team could be in this situation, and when no plan stands the spare story runs.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { claudeSession } from './session.mjs';
import { APP_WORDS, jsonOf } from './people.mjs';
import { featureLines } from './people-features.mjs';
import { LEAVES, planProblems, readPlan, SIZES, spareRaw, SPEAKS, worldText } from './full-team-plan.mjs';
import { sessionDir } from './people-work.mjs';

const PLAN = { model: 'opus', effort: 'medium', minutes: 9 };
const REAL = { model: 'sonnet', effort: 'low', minutes: 3 };
/** Times the planner may write: its plan, and after what code or the second session found. */
const TRIES = 3;

const plannerSystem = `You plan a trial of LangQuest, an app in which teams of volunteers record Bible passages aloud in their own language, listen to each other and correct the work. Other Claude agents will act the people of your plan, each on a phone of their own, in turns. What they cannot do, or what gets lost between two people, is what the makers of the app want to know.

You invent the situation: who the people are, what they work on, and what happens in these weeks. It must be:
- possible: a real translation team, somewhere in the world, could be in it. Real teams have a shared phone, internet once a week, an elder who does not read, a leader who moves away, two organizations with dialects of one language, a team that starts again after a year, a translator who works from an old man's memory, a listening evening on market day, a church that wants numbers. Unusual mixes of the app's features are welcome. No jokes, no film plots, no impossible people, no crowds, nothing illegal, and no real person, organization or living language: invent every name.
- within one or two organizations, never more, and nobody makes another one. "Several projects" of a team are several languages, books or sets of stories inside these organizations.
- connected: most turns need what an earlier turn of ANOTHER person left (a recording to hear, a word to answer, a code to come in with). Work that passes between two people is what we look at most.
- different from the situations of the earlier runs.

A person hears only what a teammate would say or write, or what they want in life. They must find the way in the app themselves: never the name of a screen, a button or a step.`;

const SHAPE = `{
  "situation": "2 or 3 plain sentences, at most 550 characters: the team or teams, what they work on, what happens in these weeks",
  "possible": "1 or 2 sentences: why a real team could be in this situation",
  "orgs": { "one": "name of the first organization", "two": "name of the second one, or null" },
  "languages": { "A": "invented name", "B": "invented name", "C": "invented name, or null without a second organization" },
  "people": [{
    "id": "short, lower case", "name": "one invented first name", "account": "one of the accounts, or new", "language": "A, B or C: where they work most",
    "phone": "phone | small | wide (a computer)", "speaks": "the language of their phone: ${SPEAKS.join(', ')}", "reads": "all | little | none",
    "life": "3 to 5 sentences to the person, 'You are ...': age, work, what they know of phones and of this app, what they fear or want",
    "shares": null, or the id of the person whose phone they use too (only for an account new)
  }],
  "turns": [{
    "id": "1", "week": 1, "who": "a person's id", "after": ["ids of the earlier turns that this one needs"],
    "news": "what a teammate said or wrote to them, with the name, or an empty text",
    "wish": "what they want now, said to them, in 1 to 4 sentences, with book, chapter and verses where it is about a passage",
    "features": ["1 to 3 ids of the list that this turn needs"],
    "offline": true when the phone has no internet in this turn (it gets it back after it),
    "message": null, or { "from": "a person's id", "turn": "the earlier turn in which that person made the code, or null" } when a message with a link to come in reaches the person at the start of the turn,
    "leaves": null, or { "kind": "${Object.keys(LEAVES).join(' | ')}", "passage": "a passage's key or null", "says": "good | change or null", "to": "a person's id or null", "of": "a person's id or null" },
    "reaches": null, or { "who": "the person who should see it next", "words": "what must stand on that person's first screen, such as Luke 13:1-9" }
  }]
}`;

function planPrompt({ small, count, runs, earlier }) {
  const size = small ? SIZES.small : SIZES.full;
  return `Plan ${small ? 'a small trial' : 'four weeks of work, played in one afternoon'}: ${size.people.join(' to ')} people, ${size.turns.join(' to ')} turns, ${size.weeks === 1 ? 'one week' : `weeks 1 to ${size.weeks}`}, ${size.orgs === 1 ? 'one organization ("two" and "C" are null)' : 'one or two organizations'}, at least ${size.features} different features.

# The world at the start
${worldText()}

# What the app can do, the least used by the earlier runs first
Most of your features come from the upper half of this list. Weave them in where a person has a reason for them. Who can: the accounts; a person who came in by a message is a translator from the second turn on, and can do what TRANS can.
${featureLines({ count, runs })}

# Rules that code checks
- Each account is one person at most. OWNER2 works in language C. Only ADMIN is in both organizations.
- The first turn of an account "new" has a "message" and the feature come-in-by-message.
- "after" names earlier turns of your list. Turns that do not need each other are played at the same time, so say every need.
- "leaves" is what code reads on the server after the turn: ${Object.entries(LEAVES).map(([k, v]) => `${k} = ${v}`).join('; ')}. Use null when none fits. "passage" is a key of the list (P-...).
- One turn is one thing that a person can do in about ten minutes and 25 touches.
- In a turn with "offline" the phone holds the words of the work, and no sound of a Bible or of a teammate: the person only tells, says or writes.
- The turns must be possible by the state of the passages at that time: nobody hears what nobody recorded, and a passage passes its checks in their order.
- "news" and "wish" never hold these words: ${APP_WORDS.join(', ')}. Say "tell the story", "listen to it", "say what could be better", "bring her in", "how far we are".
${earlier.length ? `\n# Situations of the earlier runs (make another one)\n${earlier.map((s) => `- ${s}`).join('\n')}\n` : ''}
Answer with one JSON object and nothing else, in this shape:
${SHAPE}`;
}

const realPrompt = (plan) => `Below is a made-up situation of a volunteer team that translates Bible passages by voice, and what its people do in four weeks. Say whether a real team, somewhere in the world, could be in it. Unusual is fine; impossible is not: people who could not exist, numbers no team has, a joke, a film plot, something illegal, a person who acts against all sense, or a real person, organization or living language by name.

${JSON.stringify({ situation: plan.situation, possible: plan.possible, organizations: plan.orgs, languages: plan.languages, people: plan.people.map((p) => `${p.name}: ${p.life}`), turns: plan.turns.map((t) => `week ${t.week}, ${t.who}: ${t.news} ${t.wish}`) }, null, 1)}

Answer with one JSON object and nothing else: { "possible": true or false, "why": "one or two sentences", "change": ["what must change so that it is possible, one line each"] }`;

/** The situations of the earlier runs, the newest last, from their plan.json files. */
export function earlierSituations(folder) {
  try {
    return readdirSync(folder, { recursive: true }).map(String).filter((f) => /(^|[\\/])plan\.json$/.test(f)).sort().slice(-8)
      .map((f) => { try { return String(JSON.parse(readFileSync(join(folder, f), 'utf8')).situation ?? '').slice(0, 500); } catch { return ''; } }).filter(Boolean);
  } catch { return []; }
}

/**
 * This run's plan. Resolves { plan, by, usd }: `by` is 'planner', or 'spare' when no plan of a planner could be used.
 * `used` is usedBefore's answer (people-features.mjs).
 */
export async function makePlan({ out, small = false, used, earlier = [], run = claudeSession, log = console.log }) {
  let usd = 0, said = '';
  for (let i = 0; i < TRIES; i++) {
    const done = await run({ agent: 'app-agents-full-team', label: 'plan', ...PLAN, system: plannerSystem, prompt: `${planPrompt({ small, ...used, earlier })}${said}`, tools: [], cwd: sessionDir(out, 'plan') });
    usd += done.used?.usd ?? 0;
    const plan = readPlan(jsonOf(done.text));
    const { hard, soft } = planProblems(plan, { small, count: used.count });
    let wrong = [...hard, ...(i < TRIES - 1 ? soft : [])];
    if (!wrong.length) {
      const real = await run({ agent: 'app-agents-full-team', label: 'could it be real', ...REAL, prompt: realPrompt(plan), tools: [], cwd: sessionDir(out, 'plan') });
      usd += real.used?.usd ?? 0;
      const answer = jsonOf(real.text);
      if (answer?.possible === true) { log(`The planner's plan stands: ${plan.people.length} people, ${plan.turns.length} turns.`); return { plan, by: 'planner', usd }; }
      wrong = [`A real team could not be in this situation: ${String(answer?.why ?? 'no answer').slice(0, 400)}`, ...(Array.isArray(answer?.change) ? answer.change.map(String).slice(0, 6) : [])];
    }
    log(`Plan ${i + 1} was sent back (${wrong.length} things to change).`);
    said = `\n\nYou wrote this plan before:\n${plan ? JSON.stringify(plan) : '(nothing that could be read)'}\n\nChange it, so that each of these is mended, and answer with the whole plan again:\n${wrong.slice(0, 30).map((w) => `- ${w}`).join('\n')}`;
  }
  log('No plan could be used: the spare story runs.');
  return { plan: readPlan(spareRaw(small)), by: 'spare', usd };
}
