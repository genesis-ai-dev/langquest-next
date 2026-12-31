// What the code can do with the flow of the team's work (docs/stage-map.md, "The flow runs the agents"). The flow itself
// is scripts/flow.json: the stages, the lines, the rules of each check and the limits. The map on the ops dashboard
// draws that file, and the agents' scripts ask this one where work goes next. So a path is written in one place only.
// Plain Node with no import, and nothing of a file or a browser: the map, the tests and the scripts all read it. The
// workflows copy it beside the scripts before Claude runs. Types: flow-code.d.mts.
//
// A change to the flow that these tables allow works at once, with no code. For any other change, `codeNeeds` says what
// is missing: Claude writes it and adds it to the tables, in the same pull request as the new flow.

// ---- reading the flow ------------------------------------------------------------------------------

export const stageIn = (flow, id) => flow.stages.find((s) => s.id === id) ?? null;
/** The stage an exit goes to, or null. */
export const goesTo = (flow, id, exit) => stageIn(flow, id)?.exits.find((e) => e.id === exit)?.to ?? null;

/** The first number in the words of a setting ("3 issues", "at most 24 hours", "1,200 films"), or null when it has none. */
export function numberIn(value) {
  const m = /\d[\d,]*(\.\d+)?/.exec(String(value ?? ''));
  return m ? Number(m[0].replaceAll(',', '')) : null;
}

/**
 * The limits the code reads from the flow, each with the least and the most it may be. A number outside them, or none,
 * is a fault of the flow (flowFaults), so a typing mistake never starts 300 agents or stops a limit of tries.
 */
export const LIMITS = {
  fix: { max: [0, 10], tries: [1, 10], limit: [20, 300] },
  day: { limit: [1, 168] },
  merge: { tries: [1, 10], limit: [1, 168] },
  gone: { max: [1, 10] },
  film: { max: [1, 8], days: [1, 60] },
  look: { max: [5, 100] },
  change: { max: [1, 6], tries: [1, 10], limit: [20, 120] },
  vmerge: { limit: [1, 168] }
};
export function limitOf(flow, id, key) {
  const n = numberIn(stageIn(flow, id)?.settings[key]);
  const [least, most] = LIMITS[id][key];
  if (n === null || n < least || n > most) throw new Error(`The flow has no limit ${key} from ${least} to ${most} at the stage ${id}.`);
  return n;
}

/**
 * How often Claude tries one change of a video before a person answers: the tries of the stage `change`, or one when
 * the check "Is the fault gone?" sends no failed change back to it. ops.tutorial_fix_retries counts to the same number.
 */
export const videoTries = (flow) => (goesTo(flow, 'passed', 'no') === 'change' ? limitOf(flow, 'change', 'tries') : 1);

// ---- the checks that code decides ------------------------------------------------------------------

/**
 * The rules the code can tell true from false, by check, and the exits each may stand under. The flow names them in
 * `is`; the words beside it are for people. The code of each: `who` in user-issues-text.mjs (whoFacts), `tests` and
 * `may` in agent-team.mjs (gate, retryOf).
 */
export const RULES = {
  who: {
    worked: ['person'], told: ['claude'],
    watch: ['claude', 'person'], film: ['claude', 'person'], research: ['claude', 'person'], nightly: ['claude', 'person'], found: ['claude', 'person']
  },
  tests: { good: ['yes'], tried: ['stop'], 'person-first': ['stop'] },
  may: {
    paths: ['person'], deep: ['day', 'person'],
    looks: ['person', 'day', 'alone'], review: ['person', 'day', 'alone'], choice: ['person', 'day', 'alone'], 'real-phone': ['person', 'day', 'alone'], claimed: ['person', 'day', 'alone'], 'ask-first': ['person', 'day', 'alone'], told: ['person', 'day', 'alone'],
    own: ['alone', 'day', 'person'], film: ['alone', 'day', 'person'], 'fix-it': ['alone', 'day', 'person']
  }
};
/** The rules nothing works without: they keep the teams' data safe, and keep Claude from trying for ever. */
const MUST = { who: ['worked', 'told'], tests: ['good', 'tried'], may: ['paths'] };
/** The exit a check may not take when no rule is true: there, a change would go on untested, or work no code reads. */
const NEVER_OTHERWISE = { who: ['claude'], tests: ['yes'], may: [] };

/** What a check of the flow decides: the groups from the top, the first with a true rule, else `otherwise`. */
export function decide(flow, id, facts) {
  const stage = stageIn(flow, id);
  if (!stage) throw new Error(`The flow has no stage ${id}.`);
  for (const group of stage.rules ?? []) {
    const rule = group.any.find((r) => r.is && facts[r.is] === true);
    if (rule) return { stage: id, exit: group.to, rule: rule.is, to: goesTo(flow, id, group.to) };
  }
  return { stage: id, exit: stage.otherwise, rule: null, to: goesTo(flow, id, stage.otherwise) };
}

/** The way work takes from a check, through every check that code decides, to the first stage that is not one. */
export function walk(flow, from, facts) {
  const way = [];
  for (let at = from; Object.hasOwn(RULES, at ?? '');) {
    if (way.some((step) => step.stage === at)) throw new Error(`The flow goes round for ever at the stage ${at}.`);
    const step = decide(flow, at, facts[at] ?? {});
    way.push(step);
    at = step.to;
  }
  return way;
}

/** The rules of a check that send work to `to`, by their `is`. */
export function rulesTo(flow, id, to) {
  return (stageIn(flow, id)?.rules ?? []).filter((g) => goesTo(flow, id, g.to) === to).flatMap((g) => g.any.flatMap((r) => (r.is ? [r.is] : [])));
}

// ---- what the code can do without a change ---------------------------------------------------------

/** Where a line may go besides where it goes today, with the code as it is. Any other line needs code. */
export const LINES = {
  who: { claude: ['fix', 'start'] },
  tests: { yes: ['may', 'yes'], no: ['fix', 'yes'] },
  may: { alone: ['merge', 'day', 'yes'], day: ['day', 'yes'] },
  passed: { no: ['change', 'vperson'] }
};
/** Stages the code goes on without: the lines around them then go to a stage that LINES names. */
const MAY_GO = ['may', 'day'];
/** Stages whose job, question and rules Claude reads in the flow itself before it works: new words there need no code. */
export const TOLD = ['real', 'fix', 'gone', 'look', 'change'];
const TOLD_KEYS = ['job', 'question'];
/** Settings that only say something to a person who looks at the map. */
const SAID_KEYS = ['perDay', 'means'];

/** Settings that no code reads since 2026-12-31: a draft from before still names them. */
const RETIRED = ['pauseMax', 'pauseAt'];

/**
 * A draft with each rule's `is`, which people do not see: a rule has it while its words are the words of a rule of the
 * same check in today's flow. A rule with other words means something else, until Claude read it and says it does not.
 */
export function withRules(today, draft) {
  return {
    ...draft,
    stages: draft.stages.map((stage) => {
      const s = { ...stage, settings: Object.fromEntries(Object.entries(stage.settings).filter(([key]) => !RETIRED.includes(key))) };
      if (!s.rules) return s;
      const known = (stageIn(today, s.id)?.rules ?? []).flatMap((g) => g.any);
      return {
        ...s,
        rules: s.rules.map((g) => ({
          ...g,
          any: g.any.map(({ is: _, ...rule }) => {
            const same = known.find((k) => k.text.trim() === rule.text.trim());
            return same?.is ? { ...rule, is: same.is } : rule;
          })
        }))
      };
    })
  };
}

const same = (a, b) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');
const plain = (rules) => (rules ?? []).map((g) => [g.to, g.any.map((r) => r.text)]);

/**
 * What the code cannot do yet of a draft (withRules), against today's flow, each as a sentence. Empty: the draft can
 * run the agents as soon as it is approved.
 */
export function codeNeeds(today, draft) {
  const out = [];
  const nameOf = (flow, id) => stageIn(flow, id)?.name ?? 'nowhere';
  for (const s of today.stages) if (!stageIn(draft, s.id) && !MAY_GO.includes(s.id)) out.push(`"${s.name}" is not in the draft. Code must stop its work.`);
  for (const s of draft.stages) {
    const was = stageIn(today, s.id);
    const name = `"${s.name}"`;
    if (!was) { out.push(`${name} is a new stage. No code does its work yet.`); continue; }
    if (s.kind !== was.kind) out.push(`${name} is another kind of stage now. No code does that work yet.`);
    if (s.area !== was.area) out.push(`${name} is in another area now. No code brings that work there yet.`);
    for (const e of s.exits) {
      const old = was.exits.find((o) => o.id === e.id);
      if (!old) out.push(`${name}: no code uses the new exit "${e.label}" yet.`);
      else if (old.to !== e.to && !LINES[s.id]?.[e.id]?.includes(e.to)) out.push(`${name}: no code takes work from "${e.label}" to "${nameOf(draft, e.to)}" yet.`);
    }
    for (const old of was.exits) if (!s.exits.some((e) => e.id === old.id)) out.push(`${name}: code still uses the exit "${old.label}".`);
    for (const key of new Set([...Object.keys(was.settings), ...Object.keys(s.settings)])) {
      if (same(s.settings[key], was.settings[key]) || SAID_KEYS.includes(key) || LIMITS[s.id]?.[key]) continue;
      if (TOLD.includes(s.id) && TOLD_KEYS.includes(key)) continue;
      out.push(`${name}: the code does not read the setting "${key}" from the flow yet.`);
    }
    if (RULES[s.id]) {
      for (const g of s.rules ?? []) for (const r of g.any) {
        if (!r.is || !RULES[s.id][r.is]) out.push(`${name}: no code knows if this rule is true: "${r.text}"`);
        else if (!RULES[s.id][r.is].includes(g.to)) out.push(`${name}: this rule cannot send work to "${s.exits.find((e) => e.id === g.to)?.label}" yet: "${r.text}"`);
      }
      if (NEVER_OTHERWISE[s.id].includes(s.otherwise)) out.push(`${name}: no code sends all other work to "${s.exits.find((e) => e.id === s.otherwise)?.label}" yet.`);
    } else if (!TOLD.includes(s.id) && !(same(plain(s.rules), plain(was.rules)) && same(s.otherwise, was.otherwise))) out.push(`${name}: the code does not read these rules from the flow yet.`);
  }
  return out;
}

/** What makes a flow unsafe to run, each as a sentence. The agents never run a flow with one of these. */
export function flowFaults(flow) {
  const out = [];
  for (const [id, limits] of Object.entries(LIMITS)) {
    for (const [key, [least, most]] of Object.entries(limits)) {
      const stage = stageIn(flow, id);
      const n = numberIn(stage?.settings[key]);
      if (stage && (n === null || n < least || n > most)) out.push(`"${stage.name}": the setting "${key}" must have a number from ${least} to ${most}.`);
    }
  }
  for (const [id, must] of Object.entries(MUST)) {
    const stage = stageIn(flow, id);
    if (!stage) continue;
    const has = (stage.rules ?? []).flatMap((g) => g.any.map((r) => r.is));
    for (const is of must) if (!has.includes(is)) out.push(`"${stage.name}" must keep its rule "${WORDS[is]}".`);
  }
  return out;
}
const WORDS = {
  worked: 'A developer already works on it', told: 'An admin told Claude what to do', good: 'The tests pass, the cause has a proof, and the second Claude agrees',
  tried: 'Claude tried as many times as the fix stage allows', paths: 'It changes the database, sign-in, permissions, privacy, what a phone saved, packages or the agents'
};
