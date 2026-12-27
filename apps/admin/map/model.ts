/**
 * What the map of videos and issues is made of, and which lines it allows (docs/stage-map.md). No drawing here, and
 * nothing of the browser: the tests and the Worker read this file too.
 */

/** What a setting of a stage holds. `pick`: free text with examples. `one`: one of `options`. `stage`: another stage's id. */
export type FieldType = 'text' | 'long' | 'number' | 'yesno' | 'pick' | 'one' | 'many' | 'stage';
/** An option is its value, or its value and what the page shows for it. */
export type Option = string | [value: string, label: string];
export interface Field { key: string; label: string; type: FieldType; options?: Option[] }
export type Setting = string | boolean | string[];

/** The six kinds of stage every map has. A map can add its own, each of which works like one of these. */
export type BaseKind = 'source' | 'check' | 'claude' | 'person' | 'auto' | 'end';
export interface Kind { name: string; about: string; color: string; fields: Field[] }
export interface OwnKind extends Kind { id: string; like: BaseKind }

export type Side = 'left' | 'right' | 'top' | 'bottom';
/**
 * One part of a line a person placed (shape.ts): an upright part's x, or a flat part's y. Upright and flat parts take
 * turns, the first is upright. A flat part's y counts from the top of `area`, so it stays when an area above grows.
 */
export interface Bend { at: number; area?: string }
/**
 * The shape of a line. A line keeps it until a person or Claude changes the line, as a wire in LabVIEW does. Without
 * one, the line finds its way (route.ts). `auto`: the way it found itself, not one that a person placed.
 */
export interface Shape { leave: 'left' | 'right'; enter: Side; bends: Bend[]; auto?: boolean }

/**
 * One way out of a stage. `enter` and `leave`: the sides of the stages a person chose for its line. `at`: how far along
 * the side `enter` it goes in, from 0 to 1; without it, at the usual place.
 */
export interface Exit { id: string; label: string; to: string | null; shape?: Shape; enter?: Side; at?: number; leave?: 'left' | 'right' }
/**
 * `locked`: a rule that protects the teams' data, which nobody can take off the map. `is`: for a check that code decides,
 * which of the code's rules the words name (scripts/flow-code.mjs RULES). People do not see it.
 */
export interface Rule { text: string; locked?: boolean; is?: string }
/** A check's rules for one exit: one true rule is enough. */
export interface RuleGroup { to: string; any: Rule[] }

export interface Stage {
  id: string;
  kind: string;
  area: string;
  /** Its place; y counts from the top of its area. */
  x: number;
  y: number;
  name: string;
  line: string;
  settings: Record<string, Setting>;
  exits: Exit[];
  /** A check's groups of rules, read from the top, and the exit when no rule is true. */
  rules?: RuleGroup[];
  otherwise?: string;
  /** Words about the stage, for the panel: a heading and what it says. */
  note?: [heading: string, text: string];
  /** Where a developer finds it, and what an admin can change of it today. */
  where?: string;
  adminCanChange?: string[];
  /** Not placed yet: give it a free place near where it is, or a place with its whole area. */
  unplaced?: 'near' | 'area';
}

export interface Area { id: string; name: string; unit: string; color: string }
/** What a rule for lines is about: every filled field must fit. */
export interface Which { stage?: string; kind?: string; area?: string }
/** A line this map does not allow, and why. `across`: only between two areas. */
export interface Limit { id: string; from: Which | null; to: Which | null; across?: boolean; why: string }

export interface StageMap {
  v: 1;
  areas: Area[];
  kinds: OwnKind[];
  limits: Limit[];
  stages: Stage[];
  /** Checks a person hid (checks.ts Finding.key). */
  hidden?: string[];
  /** Only in the team's layout of today's map: the layout that today.ts had when the team changed it (layout.ts). */
  placedFrom?: Record<string, string>;
  /** Only in the approved flow: the approval that put it there (apps/web/worker/flowLaunch.ts). */
  launch?: string;
}

export const WHEN = ['At once', 'Every 15 minutes', 'Every hour', 'Every night at 3 AM', 'Every day at 9 AM', 'Every Monday at 9 AM'];
export const CLAUDE_MAY = ['Read the code', 'Change files', 'Run the tests', 'Read production, no personal data', 'Search the web'];

const field = (key: string, label: string, type: FieldType = 'text', options?: Option[]): Field => ({ key, label, type, ...(options ? { options } : {}) });

export const BASE: Record<BaseKind, Kind> = {
  source: {
    name: 'Source', about: 'Work starts here', color: 'ink',
    fields: [field('watches', 'Watches', 'long'), field('when', 'Looks', 'pick', WHEN), field('counts', 'Counts as new', 'long'), field('max', 'At most, each time')]
  },
  check: {
    name: 'Check', about: 'Decides where work goes next', color: 'blue',
    fields: [
      field('question', 'Question', 'long'), field('by', 'Who decides', 'one', ['Code', 'Claude']),
      field('guard', 'Protects', 'one', [['', 'Nothing, it only sorts'], ['tests', 'No merge without tests'], ['merge', 'No merge without a person or a rule'], ['both', 'Both']]),
      field('max', 'At most, each time'), field('perDay', 'Can do each day', 'number')
    ]
  },
  claude: {
    name: 'Claude', about: 'Claude does a job', color: 'violet',
    fields: [
      field('job', 'Instructions', 'long'), field('model', 'Model', 'one', ['Opus or Sonnet, by how hard it is', 'Opus', 'Sonnet', 'Haiku']),
      field('effort', 'Effort', 'one', ['Medium or High', 'Low', 'Medium', 'High']), field('when', 'Works', 'pick', WHEN),
      field('max', 'At most, each time'), field('tries', 'Tries, then stops', 'number'), field('limit', 'Time limit'),
      field('may', 'May', 'many', CLAUDE_MAY), field('mayChange', 'May change', 'long'),
      field('pauseMax', 'Stops while more than', 'number'), field('pauseAt', 'wait at', 'stage'), field('perDay', 'Can do each day', 'number')
    ]
  },
  person: {
    name: 'Person', about: 'Work waits for a person', color: 'amber',
    fields: [field('who', 'Who'), field('at', 'Where'), field('sees', 'Sees', 'long'), field('remind', 'Reminder after')]
  },
  auto: {
    name: 'Machine', about: 'GitHub, YouTube or the stores', color: 'grey',
    fields: [
      field('system', 'Machine'), field('does', 'Does', 'long'), field('when', 'Works', 'pick', WHEN), field('max', 'At most, each time'), field('days', 'Changes collect for'),
      field('tries', 'Tries, then stops', 'number'), field('limit', 'Time limit'), field('merges', 'Merges a change into the app', 'yesno'), field('perDay', 'Can do each day', 'number')
    ]
  },
  end: { name: 'End', about: 'Work stops here', color: 'green', fields: [field('state', 'People see'), field('means', 'Means', 'long')] }
};
/** The setting that says most about a stage of each kind, which its panel shows first. */
export const MAIN_FIELD: Record<BaseKind, string> = { check: 'question', claude: 'job', source: 'watches', auto: 'does', person: 'sees', end: 'means' };
export const KIND_COLORS = ['ink', 'blue', 'violet', 'amber', 'grey', 'green', 'pink', 'teal'];
export const AREA_COLORS = ['blue', 'sand', 'green', 'violet', 'grey'];

export const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
export const listOf = <T>(value: T | T[] | null | undefined): T[] => (Array.isArray(value) ? value : value ? [value] : []);
/** The number in a setting ("3", "1,200 films"), or 0. */
export function numberIn(value: Setting | undefined): number {
  const n = parseFloat(String(value ?? '').replace(',', ''));
  return Number.isFinite(n) ? n : 0;
}

export const isBase = (id: string): id is BaseKind => Object.hasOwn(BASE, id);
export const stageOf = (map: StageMap, id: string | null | undefined): Stage | undefined => map.stages.find((s) => s.id === id);
export const allExits = (map: StageMap): { stage: Stage; exit: Exit }[] => map.stages.flatMap((stage) => stage.exits.map((exit) => ({ stage, exit })));

/** The kind of a stage with all its settings: one of the six, or one the map adds. */
export function kindOf(map: StageMap, id: string): OwnKind {
  const own = map.kinds.find((k) => k.id === id);
  if (own) return { ...own, fields: [...BASE[own.like].fields, ...own.fields] };
  const like = isBase(id) ? id : 'auto';
  return { ...BASE[like], id, like };
}
/** Which of the six kinds a stage works like. */
export const likeOf = (map: StageMap, stage: Stage): BaseKind => kindOf(map, stage.kind).like;

export const changesFiles = (map: StageMap, stage: Stage) => likeOf(map, stage) === 'claude' && listOf(stage.settings.may as string[]).includes('Change files');

/** Whether work can go from a stage to a merge without passing a stage that `stops` names. */
function reachesMerge(map: StageMap, from: Stage, stops: (s: Stage) => boolean): boolean {
  const seen = new Set<string>();
  const todo = [from];
  for (let at = todo.pop(); at; at = todo.pop()) {
    for (const exit of at.exits) {
      const next = stageOf(map, exit.to);
      if (!next || seen.has(next.id)) continue;
      if (likeOf(map, next) === 'auto' && next.settings.merges) return true;
      if (stops(next)) continue;
      seen.add(next.id);
      todo.push(next);
    }
  }
  return false;
}
const guards = (map: StageMap, stage: Stage, what: 'tests' | 'merge') => likeOf(map, stage) === 'check' && [what, 'both'].includes(String(stage.settings.guard));
export const mergesUntested = (map: StageMap, from: Stage) => reachesMerge(map, from, (s) => guards(map, s, 'tests'));
export const mergesUnapproved = (map: StageMap, from: Stage) => reachesMerge(map, from, (s) => likeOf(map, s) === 'person' || guards(map, s, 'merge'));

const fits = (map: StageMap, which: Which | null, stage: Stage) => !which || (
  (!which.stage || which.stage === stage.id) && (!which.kind || which.kind === stage.kind || which.kind === likeOf(map, stage)) && (!which.area || which.area === stage.area));

/** Why this exit may not go to that stage, in words for a person, or ''. */
export function refusal(map: StageMap, stage: Stage, exit: Exit, to: Stage): string {
  const across = stage.area !== to.area;
  if (likeOf(map, to) === 'source') return 'Work starts at a source. Nothing can go into it.';
  if (to.id === stage.id) return 'A stage cannot send work to itself. Put a check between, with a limit of tries.';
  if (across && likeOf(map, stage) === 'source') return 'A source can only send work to a stage in its own area.';
  if (across && likeOf(map, to) === 'end') return 'Use an end in the same area.';
  const limit = map.limits.find((l) => fits(map, l.from, stage) && fits(map, l.to, to) && (!l.across || across));
  if (limit) return limit.why || 'This map does not allow this line.';
  // Only what this line would newly allow counts: a fault the map already has does not stop an unrelated line.
  const makers = map.stages.filter((s) => changesFiles(map, s));
  const risks = () => makers.map((s) => ({ untested: mergesUntested(map, s), unapproved: mergesUnapproved(map, s) }));
  const before = risks();
  const was = exit.to;
  exit.to = to.id;
  const after = risks();
  exit.to = was;
  if (after.some((r, i) => r.untested && !before[i]!.untested)) return "Claude's change would merge with no test. Go through a check with tests first.";
  if (after.some((r, i) => r.unapproved && !before[i]!.unapproved)) return "Claude's change would merge with no person and no merge rule. Go through one of them first.";
  return '';
}

/** Lines of these stages that nobody placed find their way again: the stages have other places now. */
export function forgetWays(map: StageMap, ids: ReadonlySet<string>): void {
  for (const { stage, exit } of allExits(map)) if (exit.shape?.auto && (ids.has(stage.id) || (exit.to && ids.has(exit.to)))) delete exit.shape;
}

/** The exits of a stage with one of them at `y`, as far down as the middles of the others are above it. `h`: how high each is. */
export function placed(others: readonly { exit: Exit; h: number }[], held: Exit, y: number): Exit[] {
  let top = 0;
  const above = others.filter(({ h }) => { top += h; return top - h / 2 < y; }).length;
  const exits = others.map(({ exit }) => exit);
  return [...exits.slice(0, above), held, ...exits.slice(above)];
}

/** Makes all lines to a stage go in at one place. Those that went in at another side find their way again. */
export function enterAt(map: StageMap, id: string, side: Side, at?: number): void {
  for (const { exit } of allExits(map)) {
    if (exit.to !== id) continue;
    if (exit.shape && (exit.shape.enter !== side || exit.shape.auto)) delete exit.shape;
    exit.enter = side;
    if (at === undefined) delete exit.at; else exit.at = at;
  }
}

/** Back to a line that finds its own way. */
export function clearLine(exit: Exit): void {
  delete exit.shape;
  delete exit.enter;
  delete exit.at;
  delete exit.leave;
}

export function freshId(map: StageMap, prefix: string): string {
  let n = 1;
  while (map.stages.some((s) => s.id === prefix + n || s.exits.some((e) => e.id === prefix + n))) n += 1;
  return prefix + n;
}

const FIRST_EXITS: Record<BaseKind, [id: string, label: string][]> = {
  source: [['out', 'done']], claude: [['out', 'done']], auto: [['out', 'done']], end: [],
  check: [['yes', 'yes'], ['no', 'no']], person: [['ok', 'accept'], ['no', 'reject']]
};

/** What a new stage starts with, so that it is safe before anyone reads its settings: 3 tries, and Claude only reads. */
function firstSetting(like: BaseKind, f: Field): Setting {
  if (f.type === 'many') return ['Read the code'];
  if (f.type === 'yesno') return false;
  if (like === 'claude' && f.key === 'max') return '3';
  return { when: 'At once', model: 'Sonnet', effort: 'Medium', tries: '3', by: 'Code', who: 'Any admin' }[f.key] ?? '';
}

export function newStage(map: StageMap, kindId: string, area: string, x: number, y: number): Stage {
  const kind = kindOf(map, kindId);
  const stage: Stage = {
    id: freshId(map, 'n'), kind: kindId, area, x: Math.round(x), y: Math.round(y), name: `New ${kind.name.toLowerCase()}`, line: '',
    settings: Object.fromEntries(kind.fields.map((f) => [f.key, firstSetting(kind.like, f)])),
    exits: FIRST_EXITS[kind.like].map(([id, label]) => ({ id, label, to: null }))
  };
  if (kind.like === 'check') {
    stage.rules = [{ to: 'yes', any: [{ text: '' }] }];
    stage.otherwise = 'no';
  }
  return stage;
}

/** Takes a stage off the map. Lines that came to it go on to where its first exit went, when the map allows that. */
export function takeOut(map: StageMap, id: string): void {
  const gone = stageOf(map, id);
  if (!gone) return;
  const next = gone.exits.find((e) => e.to && e.to !== id)?.to;
  map.stages = map.stages.filter((s) => s !== gone);
  for (const { stage, exit } of allExits(map)) {
    if (exit.to !== id) continue;
    exit.to = null;
    clearLine(exit);
    const to = stageOf(map, next);
    if (to && !refusal(map, stage, exit, to)) exit.to = to.id;
  }
  for (const s of map.stages) if (s.settings.pauseAt === id) s.settings.pauseAt = '';
}

export const hasLocked = (stage: Stage, exitId?: string) => (stage.rules ?? []).some((g) => (!exitId || g.to === exitId) && g.any.some((r) => r.locked));

/** Whether something read from a browser's store or the database is a map this page can show. */
export function isMap(value: unknown): value is StageMap {
  const map = value as StageMap | null;
  if (!map || map.v !== 1 || !Array.isArray(map.stages) || !Array.isArray(map.areas) || !map.areas.length || !Array.isArray(map.kinds) || !Array.isArray(map.limits)) return false;
  const kinds = new Set([...Object.keys(BASE), ...map.kinds.filter((k) => k && isBase(k.like) && Array.isArray(k.fields)).map((k) => k.id)]);
  const areas = new Set(map.areas.map((a) => a?.id));
  return map.stages.every((s) => !!s && !!s.id && !!s.settings && Array.isArray(s.exits) && Number.isFinite(s.x) && Number.isFinite(s.y) && areas.has(s.area) && kinds.has(s.kind));
}
