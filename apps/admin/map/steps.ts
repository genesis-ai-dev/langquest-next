/**
 * The steps that change a map: what Claude's chat and its suggestions may do (docs/stage-map.md). All steps of one
 * change work, or none does. Also: what differs between two maps, in words, and the map as Claude reads it.
 */
import { AREA_COLORS, allExits, BASE, CLAUDE_MAY, clearLine, copyOf, enterAt, forgetWays, hasLocked, isBase, KIND_COLORS, kindOf, likeOf, listOf, newStage, numberIn, refusal, stageOf, takeOut } from './model';
import type { Exit, Field, FieldType, RuleGroup, Side, Stage, StageMap, Which } from './model';
import { type Live } from './checks';

/** From one column of stages to the next. */
export const COLUMN = 306;
const ROW = 220;

/** A step as Claude sends it: `op`, and what that step needs. Nothing in it is trusted. */
export type Step = { op: string } & Record<string, unknown>;
type Later = (() => void)[];
type Do = (map: StageMap, step: Step, later: Later) => string;

class Refused extends Error {}
const refuse = (why: string): never => { throw new Refused(why); };
const text = (v: unknown) => String(v ?? '');
const given = (v: unknown) => v !== undefined && v !== null && v !== '';
function need(step: Step, ...keys: string[]): void {
  for (const k of keys) if (!given(step[k])) refuse(`${step.op} needs ${k}`);
}
const theStage = (map: StageMap, id: unknown): Stage => stageOf(map, text(id)) ?? refuse(`no stage ${text(id)}`);
const theExit = (stage: Stage, id: unknown): Exit => stage.exits.find((e) => e.id === text(id))
  ?? refuse(`"${stage.name}" has no exit ${text(id)}. It has: ${stage.exits.map((e) => e.id).join(', ') || 'none'}`);
const theArea = (map: StageMap, id: unknown) => map.areas.find((a) => a.id === text(id)) ?? refuse(`no area ${text(id)}`);
const pickColor = (colors: string[], asked: unknown, other: string) => (colors.includes(text(asked)) ? text(asked) : other);

function setSettings(map: StageMap, stage: Stage, settings: unknown): void {
  const fields = kindOf(map, stage.kind).fields;
  for (const [key, value] of Object.entries((settings ?? {}) as Record<string, unknown>)) {
    const field = fields.find((f) => f.key === key) ?? refuse(`a stage of the kind ${stage.kind} has no setting ${key}. It has: ${fields.map((f) => f.key).join(', ')}`);
    stage.settings[key] = settingFrom(map, field, value);
  }
}
function settingFrom(map: StageMap, field: Field, value: unknown) {
  if (field.type === 'many') return CLAUDE_MAY.filter((c) => listOf(value as string[]).includes(c));
  if (field.type === 'yesno') return value === true || value === 'true';
  const v = text(value);
  if (field.type === 'stage' && v) theStage(map, v);
  const values = (field.options ?? []).map((o) => (Array.isArray(o) ? o[0] : o));
  if (field.type === 'one' && !values.includes(v)) refuse(`${field.key} must be one of: ${values.map((o) => o || '(empty)').join(' | ')}`);
  return v;
}

/** Sets a check's groups of rules. A locked rule stays, first in its group, whatever the step says. */
function setRules(stage: Stage, step: Step): void {
  if (step.rules) {
    const locked = (stage.rules ?? []).flatMap((g) => g.any.filter((r) => r.locked).map((rule) => ({ to: g.to, rule })));
    const groups: RuleGroup[] = listOf(step.rules as { to: string; any: unknown[] }[]).map((g) => ({
      to: theExit(stage, g.to).id,
      any: listOf(g.any).map((r) => ({ text: text((r as { text?: string } | null)?.text ?? r) })).filter((r) => !locked.some((l) => l.rule.text === r.text))
    }));
    for (const l of [...locked].reverse()) {
      const at = groups.findIndex((g) => g.to === l.to);
      const [group] = at < 0 ? [{ to: l.to, any: [] } as RuleGroup] : groups.splice(at, 1);
      group!.any.unshift(l.rule);
      groups.unshift(group!);
    }
    stage.rules = groups.filter((g) => g.any.length);
  }
  if (given(step.otherwise)) stage.otherwise = theExit(stage, step.otherwise).id;
}

const connect: Do = (map, step) => {
  const stage = theStage(map, step.stage);
  const exit = theExit(stage, step.exit);
  const to = theStage(map, step.to);
  const why = refusal(map, stage, exit, to);
  if (why) refuse(`"${stage.name}" → "${to.name}": ${why}`);
  exit.to = to.id;
  clearLine(exit);
  return `Connected "${stage.name}" to "${to.name}"`;
};

const STEPS: Record<string, Do> = {
  add_stage(map, step, later) {
    need(step, 'id', 'kind', 'name');
    const id = text(step.id);
    if (stageOf(map, id)) refuse(`the id ${id} is in use`);
    if (!isBase(text(step.kind)) && !map.kinds.some((k) => k.id === step.kind)) refuse(`no kind ${text(step.kind)}`);
    const near = stageOf(map, text(step.after)) ?? stageOf(map, text(step.before));
    const area = given(step.area) ? theArea(map, step.area).id : near?.area ?? map.areas[0]!.id;
    const stage = newStage(map, text(step.kind), area, near ? near.x + (step.after ? COLUMN : -COLUMN) : 0, near?.y ?? 0);
    Object.assign(stage, { id, name: text(step.name), line: text(step.line), unplaced: 'near' });
    const exits = listOf(step.exits as { id?: string; label?: string; to?: string }[]);
    if (exits.length) stage.exits = exits.map((e, i) => ({ id: text(e.id || `e${i + 1}`), label: text(e.label || 'done'), to: null }));
    if (likeOf(map, stage) === 'end') stage.exits = [];
    map.stages.push(stage);
    setSettings(map, stage, step.settings);
    if (likeOf(map, stage) === 'check') setRules(stage, step);
    // Another step of the same change may add the stage this exit goes to.
    exits.forEach((e, i) => { if (e.to) later.push(() => connect(map, { op: 'connect', stage: id, exit: stage.exits[i]?.id, to: e.to }, later)); });
    return `Added "${stage.name}"`;
  },
  edit_stage(map, step) {
    const stage = theStage(map, step.id);
    if (given(step.name)) stage.name = text(step.name);
    if (step.line !== undefined && step.line !== null) stage.line = text(step.line);
    if (given(step.area)) { stage.area = theArea(map, step.area).id; stage.unplaced = 'near'; }
    setSettings(map, stage, step.settings);
    return `Changed "${stage.name}"`;
  },
  remove_stage(map, step) {
    const stage = theStage(map, step.id);
    if (hasLocked(stage)) refuse(`"${stage.name}" holds a locked rule that protects the data of the teams`);
    takeOut(map, stage.id);
    return `Removed "${stage.name}"`;
  },
  connect,
  disconnect(map, step) {
    const exit = theExit(theStage(map, step.stage), step.exit);
    exit.to = null;
    clearLine(exit);
    return `Disconnected "${exit.label}"`;
  },
  add_exit(map, step, later) {
    const stage = theStage(map, step.stage);
    if (['end', 'source'].includes(likeOf(map, stage))) refuse('a source has one exit and an end has none');
    need(step, 'id', 'label');
    if (stage.exits.some((e) => e.id === step.id)) refuse(`the exit ${text(step.id)} is in use`);
    stage.exits.push({ id: text(step.id), label: text(step.label), to: null });
    if (step.to) connect(map, { op: 'connect', stage: stage.id, exit: step.id, to: step.to }, later);
    return `Added the exit "${text(step.label)}" to "${stage.name}"`;
  },
  edit_exit(map, step) {
    const stage = theStage(map, step.stage);
    need(step, 'label');
    theExit(stage, step.exit).label = text(step.label);
    return `Renamed an exit of "${stage.name}"`;
  },
  order_exits(map, step) {
    const stage = theStage(map, step.stage);
    const first = listOf(step.exits as string[]).map((id) => theExit(stage, id));
    if (!first.length) refuse('order_exits needs "exits"');
    stage.exits = [...new Set([...first, ...stage.exits])];
    forgetWays(map, new Set([stage.id]));
    return `Changed the order of the exits of "${stage.name}"`;
  },
  remove_exit(map, step) {
    const stage = theStage(map, step.stage);
    const exit = theExit(stage, step.exit);
    if (hasLocked(stage, exit.id)) refuse('this exit holds a locked rule');
    stage.exits = stage.exits.filter((e) => e !== exit);
    if (stage.rules) stage.rules = stage.rules.filter((g) => g.to !== exit.id);
    if (stage.otherwise === exit.id) { if (stage.exits[0]) stage.otherwise = stage.exits[0].id; else delete stage.otherwise; }
    return `Removed the exit "${exit.label}"`;
  },
  set_rules(map, step) {
    const stage = theStage(map, step.stage);
    if (likeOf(map, stage) !== 'check') refuse('only a check has rules');
    setRules(stage, step);
    return `Changed the rules of "${stage.name}"`;
  },
  move_stage(map, step) {
    const stage = theStage(map, step.id);
    const beside = step.after ?? step.before ?? step.below ?? step.above;
    if (given(beside)) {
      const other = theStage(map, beside);
      stage.area = other.area;
      stage.x = other.x + (step.after ? COLUMN : step.before ? -COLUMN : 0);
      stage.y = other.y + (step.below ? ROW : step.above ? -ROW : 0);
    } else {
      if (given(step.x)) stage.x = numberIn(text(step.x));
      if (given(step.y)) stage.y = Math.max(0, numberIn(text(step.y)));
    }
    stage.unplaced = 'near';
    return `Moved "${stage.name}"`;
  },
  set_line(map, step) {
    const exit = theExit(theStage(map, step.stage), step.exit);
    clearLine(exit);
    if (['left', 'right', 'top', 'bottom'].includes(text(step.enter))) {
      const at = given(step.at) ? Math.max(0, Math.min(1, numberIn(text(step.at)) / 100)) : undefined;
      if (step.all && exit.to) enterAt(map, exit.to, step.enter as Side, at);
      else { exit.enter = step.enter as Side; if (at !== undefined) exit.at = at; }
    }
    if (step.leave === 'left' || step.leave === 'right') exit.leave = step.leave;
    return `Placed the line "${exit.label}"`;
  },
  arrange(map, step) {
    for (const stage of map.stages) {
      if (given(step.area) && stage.area !== step.area) continue;
      stage.unplaced = 'area';
      stage.exits.forEach(clearLine);
    }
    return 'Arranged the stages';
  },
  add_area(map, step) {
    need(step, 'id', 'name');
    if (map.areas.some((a) => a.id === step.id)) refuse(`the area ${text(step.id)} is in use`);
    const area = { id: text(step.id), name: text(step.name), unit: text(step.line), color: pickColor(AREA_COLORS, step.color, AREA_COLORS[map.areas.length % AREA_COLORS.length]!) };
    if (step.first) map.areas.unshift(area); else map.areas.push(area);
    return `Added the area "${area.name}"`;
  },
  edit_area(map, step) {
    const area = theArea(map, step.id);
    if (given(step.name)) area.name = text(step.name);
    if (step.line !== undefined) area.unit = text(step.line);
    area.color = pickColor(AREA_COLORS, step.color, area.color);
    return `Changed the area "${area.name}"`;
  },
  remove_area(map, step) {
    const area = theArea(map, step.id);
    if (map.stages.some((s) => s.area === area.id)) refuse(`"${area.name}" still holds stages`);
    if (map.areas.length < 2) refuse('a map needs one area');
    map.areas = map.areas.filter((a) => a !== area);
    return `Removed the area "${area.name}"`;
  },
  add_kind(map, step) {
    need(step, 'id', 'name', 'like');
    const id = text(step.id);
    if (isBase(id) || map.kinds.some((k) => k.id === id)) refuse(`the kind ${id} is in use`);
    const like = text(step.like);
    if (!isBase(like)) return refuse(`like must be one of ${Object.keys(BASE).join(', ')}`);
    const types: FieldType[] = ['long', 'number', 'yesno'];
    const fields = listOf(step.fields as { key?: string; label?: string; type?: FieldType }[]).map((f): Field => ({
      key: text(f.key || f.label).replace(/\W+/g, '_'), label: text(f.label || f.key), type: f.type && types.includes(f.type) ? f.type : 'text'
    }));
    map.kinds.push({ id, name: text(step.name), about: text(step.about), like, color: pickColor(KIND_COLORS, step.color, 'teal'), fields });
    return `Added the kind of stage "${text(step.name)}"`;
  },
  remove_kind(map, step) {
    if (map.stages.some((s) => s.kind === step.id)) refuse('stages of this kind are on the map');
    map.kinds = map.kinds.filter((k) => k.id !== step.id);
    return 'Removed a kind of stage';
  },
  add_limit(map, step) {
    need(step, 'why');
    if (!step.from && !step.to) refuse('say from or to');
    let n = 1;
    while (map.limits.some((l) => l.id === `l${n}`)) n += 1;
    map.limits.push({ id: `l${n}`, from: (step.from as Which) ?? null, to: (step.to as Which) ?? null, ...(step.across ? { across: true } : {}), why: text(step.why) });
    return 'Added a rule for lines';
  },
  remove_limit(map, step) {
    if (!map.limits.some((l) => l.id === step.id)) refuse(`no rule for lines ${text(step.id)}`);
    map.limits = map.limits.filter((l) => l.id !== step.id);
    return 'Removed a rule for lines';
  }
};
export const STEP_NAMES = Object.keys(STEPS);

/** `done`: the new map and what each step did, in words. `refused`: why nothing changed. The map given stays as it is. */
export type Applied = { map: StageMap; done: string[]; refused?: undefined } | { refused: string };

export function applySteps(map: StageMap, steps: unknown): Applied {
  const next = copyOf(map);
  const done: string[] = [];
  const later: Later = [];
  let at = '';
  try {
    listOf(steps as Step[]).forEach((step, i) => {
      at = `Step ${i + 1} (${text(step?.op)}): `;
      if (!step || !Object.hasOwn(STEPS, step.op)) refuse(`no step ${text(step?.op)}. The steps are: ${STEP_NAMES.join(', ')}`);
      done.push(STEPS[step.op]!(next, step, later));
    });
    at = '';
    later.forEach((f) => f());
  } catch (e) {
    if (e instanceof Refused) return { refused: `${at}${e.message}. Nothing changed.`.replace('..', '.') };
    return { refused: `${at}the step is not complete. Nothing changed.` };
  }
  forgetWays(next, new Set(next.stages.filter((s) => s.unplaced).map((s) => s.id)));
  return { map: next, done };
}

/** What changed from one map to another, in words, and the stages to mark. Places do not count. `of`: the stage that each sentence is about, or ''. The order of the exits is in it, though it is layout (layout.ts). */
export interface Difference { text: string[]; of: string[]; added: Set<string>; changed: Set<string> }

/** The rules as a person reads them. */
const words = (rules: RuleGroup[]) => rules.map((g) => [g.to, g.any.map((r) => r.text)]);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');

export function difference(from: StageMap, to: StageMap): Difference {
  const words: string[] = [];
  const of: string[] = [];
  const say = (stage: string, ...sentences: string[]) => { for (const s of sentences) { words.push(s); of.push(stage); } };
  const added = new Set<string>();
  const changed = new Set<string>();
  const nameIn = (map: StageMap, id: string | null) => { const name = stageOf(map, id)?.name; return name ? `"${name}"` : 'nowhere'; };
  for (const s of to.stages) {
    const was = stageOf(from, s.id);
    if (!was) {
      added.add(s.id);
      say(s.id, `Add "${s.name}" (${kindOf(to, s.kind).name}).${s.exits.map((e) => ` "${e.label}" goes to ${nameIn(to, e.to)}.`).join('')}`);
      continue;
    }
    const mine = stageDifference(from, to, was, s, nameIn);
    if (mine.length) changed.add(s.id);
    say(s.id, ...mine);
  }
  for (const s of from.stages) if (!stageOf(to, s.id)) say(s.id, `Remove "${s.name}".`);
  for (const a of to.areas) if (!from.areas.some((b) => b.id === a.id)) say('', `Add the area "${a.name}".`);
  for (const k of to.kinds) if (!from.kinds.some((b) => b.id === k.id)) say('', `Add the kind of stage "${k.name}".`);
  for (const l of to.limits) if (!from.limits.some((b) => b.id === l.id)) say('', `Add a rule for lines: ${l.why}`);
  return { text: words, of, added, changed };
}

function stageDifference(from: StageMap, to: StageMap, was: Stage, s: Stage, nameIn: (map: StageMap, id: string | null) => string): string[] {
  const out: string[] = [];
  const name = `"${s.name}"`;
  if (s.name !== was.name) out.push(`Rename "${was.name}" to ${name}.`);
  if (s.line !== was.line) out.push(`${name}: the line under the name is now "${s.line}".`);
  if (s.area !== was.area) out.push(`Move ${name} to ${to.areas.find((a) => a.id === s.area)?.name}.`);
  for (const f of kindOf(to, s.kind).fields) {
    if (same(s.settings[f.key], was.settings[f.key])) continue;
    const say = (map: StageMap, stage: Stage) => {
      const v = stage.settings[f.key];
      if (f.type === 'stage') return nameIn(map, String(v ?? ''));
      const words = Array.isArray(v) ? v.join('; ') : v === true ? 'yes' : v;
      return words ? `"${words}"` : 'nothing';
    };
    if (say(to, s) !== say(from, was)) out.push(`${name}: ${f.label}: ${say(to, s)}, not ${say(from, was)}.`);
  }
  if (s.rules && !(same(words(s.rules), words(was.rules ?? [])) && same(s.otherwise, was.otherwise))) {
    const label = (id?: string) => s.exits.find((e) => e.id === id)?.label ?? 'nowhere';
    out.push(`${name}: the rules are now: ${s.rules.map((g) => `"${label(g.to)}" when: ${g.any.map((r) => r.text).join('; ')}`).join('. ')}. If none is true: "${label(s.otherwise)}".`);
  }
  for (const e of s.exits) {
    const old = was.exits.find((o) => o.id === e.id);
    if (!old) { out.push(`${name}: add the exit "${e.label}" to ${nameIn(to, e.to)}.`); continue; }
    if (old.to !== e.to) out.push(`${name}: "${e.label}" goes to ${nameIn(to, e.to)}, not to ${nameIn(from, old.to)}.`);
    if (old.label !== e.label) out.push(`${name}: the exit "${old.label}" is now "${e.label}".`);
  }
  for (const old of was.exits) if (!s.exits.some((e) => e.id === old.id)) out.push(`${name}: remove the exit "${old.label}".`);
  const both = (a: Stage, b: Stage) => a.exits.map((e) => e.id).filter((id) => b.exits.some((e) => e.id === id));
  if (!same(both(s, was), both(was, s))) out.push(`${name}: the exits are now in this order: ${s.exits.map((e) => `"${e.label}"`).join(', ')}.`);
  return out;
}

/** The map as Claude reads it: names, settings that are set, rules, exits, and what each stage has now. */
export function mapForClaude(map: StageMap, live: Live): string {
  const filled = (settings: Stage['settings']) => Object.fromEntries(Object.entries(settings).filter(([, v]) => v !== '' && v !== false && !(Array.isArray(v) && !v.length)));
  return JSON.stringify({
    areas: map.areas.map((a) => ({ id: a.id, name: a.name })),
    kinds: map.kinds,
    limits: map.limits,
    stages: map.stages.map((s) => {
      const issues = Object.entries(live.issues[s.id] ?? {}).map(([source, list]) => [source, list?.length ?? 0]);
      return {
        id: s.id, kind: s.kind, area: s.area, name: s.name, line: s.line || undefined, settings: filled(s.settings),
        rules: s.rules?.map((g) => ({ to: g.to, any: g.any.map((r) => (r.locked ? { text: r.text, locked: true } : r.text)) })), otherwise: s.otherwise,
        exits: s.exits.map((e) => ({ id: e.id, label: e.label, to: e.to })),
        issuesThatWait: issues.length ? Object.fromEntries(issues) : undefined,
        videosThatWait: s.id === 'youtube' ? undefined : live.videos[s.id] || undefined,
        ofThemNotOnYouTubeAtAll: s.id === 'youtube' ? undefined : live.notUp?.[s.id] || undefined,
        dollarsOfTokens: live.cost[s.id] ? Math.round(live.cost[s.id]!) : undefined,
        howItDid: live.facts[s.id], note: s.note?.[1]
      };
    })
  });
}

/** How many exits of `map` go to a stage they did not go to in `before`, by the exit's line key. */
export function newLines(before: StageMap, map: StageMap): Set<string> {
  return new Set(allExits(map).filter(({ stage, exit }) => exit.to && stageOf(before, stage.id)?.exits.find((e) => e.id === exit.id)?.to !== exit.to).map(({ stage, exit }) => `${stage.id}/${exit.id}`));
}

/** The text for the fix team in a tool's input, checked as the app's Worker checks it (apps/web/worker/teamAsk.ts). */
export function teamAskGiven(input: unknown): { title: string; text: string } {
  const { title, text } = (input ?? {}) as { title?: unknown; text?: unknown };
  if (typeof title !== 'string' || !title.trim() || title.trim().length > 120) throw new Error('title must be 1 to 120 characters.');
  if (typeof text !== 'string' || !text.trim() || text.trim().length > 2000) throw new Error('text must be 1 to 2000 characters.');
  return { title: title.trim(), text: text.trim() };
}

/** The list in a tool's input. Nothing checked it before: Claude can send it as text, or leave it out. */
export function listGiven(input: unknown, key: string): unknown[] {
  let list = (input as Record<string, unknown> | null)?.[key];
  if (typeof list === 'string') { try { list = JSON.parse(list); } catch { throw new Error(`${key} is not valid JSON.`); } }
  if (!Array.isArray(list) || !list.length || list.some((x) => !x || typeof x !== 'object')) throw new Error(`${key} must be a list of objects.`);
  return list as unknown[];
}
