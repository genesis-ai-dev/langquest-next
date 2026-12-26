/**
 * The state of the page and the one way in for each change (docs/stage-map.md): a change of the process starts a draft
 * when today's map is open, and a change of the layout does not. Each can be undone, becomes a version, and is drawn. The parts of the page know each other through here.
 */
import { findingsOf, NO_LIVE, type Finding, type Live } from './checks';
import type { Chat } from './chat';
import type { Drafts } from './drafts';
import type { Full } from './full';
import type { Group } from './group';
import type { Hand } from './hand';
import type { Host, VideoHost } from './host';
import type { Ideas } from './ideas';
import { sameProcess } from './layout';
import type { Menus } from './menus';
import { allExits, copyOf, stageOf, type Exit, type Stage, type StageMap } from './model';
import type { Panel } from './panel';
import type { Real } from './real';
import type { Replay } from './replay';
import type { Point } from './shape';
import type { Looks } from './looks';
import type { Signs } from './signs';
import type { Top } from './top';
import type { View } from './view';
import type { Waiting } from './waits';
import type { Walk } from './walk';

/** Another map shown in place of the person's own, which stays safe: an earlier version, today's map beside a draft, or suggestions. */
export interface Look {
  of: 'version' | 'ideas' | 'today';
  map: StageMap;
  /** The version that is open. */
  version?: string;
  added: Set<string>;
  changed: Set<string>;
  /** Stages that the draft does not have. */
  gone?: Set<string>;
  /** Lines that are new, by key. */
  lines: Set<string>;
  /** The numbers of the suggestions that change a stage. */
  marks: Record<string, number[]>;
}
export type PanelName = 'throughput' | 'stage' | 'checks' | 'history' | 'ideas' | 'follow' | 'differences';
export type Author = 'You' | 'Claude';
export interface CommitOptions {
  by?: Author;
  glide?: boolean;
  /** Draw the panel again: off while a person types in it. */
  panel?: boolean;
  /** The map before, when it was already changed while a person dragged. */
  before?: string;
  /** A stage that keeps its place on the screen. */
  still?: string;
}
export interface Line { key: string; stage: Stage; exit: Exit }

export const lineKey = (stage: Stage, exit: Exit) => `${stage.id}/${exit.id}`;

export class Editor {
  map: StageMap;
  live: Live = NO_LIVE;
  findings: Finding[] = [];
  /** The stage or the line that is selected; `lineAt`: where a person selected the line. */
  selected: string | null = null;
  line: string | null = null;
  lineAt: Point | null = null;
  /** The part of the line that is selected (part i ends at point i), or none: the line as a whole. */
  linePart: number | null = null;
  /** Every line that joins it is selected with it. */
  wholeWire = false;
  /** A part that lines share moves for the selected line only. */
  alone = false;
  panelName: PanelName | null = null;
  look: Look | null = null;
  glowing = new Set<string>();
  private undone: [map: string, what: string][] = [];
  private done: [map: string, what: string][] = [];

  // Set once by index.ts.
  view!: View;
  full!: Full;
  hand!: Hand;
  menus!: Menus;
  panel!: Panel;
  drafts!: Drafts;
  chat!: Chat;
  ideas!: Ideas;
  real!: Real;
  group!: Group;
  top!: Top;
  waiting!: Waiting;
  signs!: Signs;
  looks!: Looks;
  walk!: Walk;
  replay!: Replay;
  /** Reads the numbers again. */
  readAgain: (fresh: boolean) => Promise<void> = async () => {};

  /** Today's map, with the layout that the team gave it (layout.ts). */
  today: StageMap;

  constructor(readonly root: ShadowRoot, readonly host: Host, /** today.ts, with the numbers that hold now (layout.ts withNumbers) */ public written: StageMap) {
    this.today = copyOf(written);
    this.map = copyOf(written);
  }

  /** An element of the page, which is there from the start. */
  el<T extends HTMLElement = HTMLElement>(id: string): T {
    return this.root.getElementById(id) as unknown as T;
  }
  /** The map on the screen: the person's own, or the one they look at. */
  get shown(): StageMap { return this.look?.map ?? this.map; }
  /** What the map marks as new or changed: in the map they look at, or in the draft while its differences are listed. */
  get marked(): Pick<Look, 'added' | 'changed' | 'gone' | 'lines'> | null { return this.look ?? (this.panelName === 'differences' ? this.real.marks : null); }
  /** What the dashboard knows of the stages of the videos, while today's map shows: a draft, a version and the past start nothing. */
  get videos(): VideoHost | null { return this.look || this.replay.on || this.drafts.open !== 'today' ? null : this.host.videos; }
  /** Whether a person can change the map now. */
  get free(): boolean { return !this.look && !this.walk.on && !this.replay.on; }
  get canUndo() { return this.done.length > 0; }
  get canRedo() { return this.undone.length > 0; }

  stage(id: string | null | undefined): Stage | undefined { return stageOf(this.shown, id); }
  lineOf(key: string | null): Line | undefined {
    if (!key) return undefined;
    const at = key.lastIndexOf('/');
    const stage = this.stage(key.slice(0, at));
    const exit = stage?.exits.find((e) => e.id === key.slice(at + 1));
    return stage && exit ? { key, stage, exit } : undefined;
  }

  check(): void { this.findings = findingsOf(this.shown, this.live); }

  /** Makes one change. Answers whether anything is different. */
  commit(what: string | string[], change: ((map: StageMap) => void) | null, options: CommitOptions = {}): boolean {
    if (!this.free) return false;
    const { by = 'You', glide = false, panel = true, still } = options;
    if (!options.before) this.view.holdLines();
    const before = options.before ?? JSON.stringify(this.map);
    change?.(this.map);
    if (JSON.stringify(this.map) === before) { this.view.draw(); return false; }
    if (this.drafts.open === 'today' && !sameProcess(this.today, this.map)) this.drafts.startFrom(JSON.parse(before) as StageMap);
    const words = Array.isArray(what) ? what : [what];
    this.done.push([before, words[words.length - 1] ?? '']);
    if (this.done.length > 120) this.done.shift();
    this.undone = [];
    const wasBad = new Set(this.findings.filter((f) => f.bad).map((f) => f.key));
    if (!stageOf(this.map, this.selected)) this.selected = null;
    if (!this.lineOf(this.line)?.exit.to) this.line = null;
    this.view.draw({ glide, still });
    this.view.holdLines();
    this.drafts.keep(by, words);
    if (panel) this.panel.draw();
    if (by === 'You') this.chat.warn(this.findings.filter((f) => f.bad && !wasBad.has(f.key)));
    return true;
  }
  undo(): void { this.step(this.done, this.undone, 'Undo: '); }
  redo(): void { this.step(this.undone, this.done, 'Redo: '); }
  private step(from: [string, string][], to: [string, string][], word: string): void {
    const last = this.free ? from.pop() : undefined;
    if (!last) return;
    const [map, what] = last;
    to.push([JSON.stringify(this.map), what]);
    this.map = JSON.parse(map) as StageMap;
    if (!stageOf(this.map, this.selected)) this.selected = null;
    this.line = null;
    this.view.draw({ glide: true });
    this.drafts.keep('You', [word + what]);
    this.panel.draw();
  }

  /** Shows a map as the person's own: today's, or a draft. */
  openMap(map: StageMap): void {
    this.closeLook();
    this.walk.stop();
    this.replay.stop();
    this.map = copyOf(map);
    this.done = [];
    this.undone = [];
    this.selected = this.line = null;
    this.group.clear();
    if (this.panelName === 'stage') this.panelName = null;
    this.view.draw();
    this.panel.draw();
    this.view.showAll();
  }

  /** Shows another map in place of the person's own, or their own again. */
  setLook(look: Look | null): void {
    this.selected = this.line = null;
    this.group.clear();
    this.look = look;
    this.view.draw({ glide: true });
    this.panel.draw();
  }
  closeLook(): void {
    if (this.look?.of === 'ideas') this.ideas.close();
    else if (this.look?.of === 'today') this.real.showToday(false);
    else if (this.look) { this.el('look').hidden = true; this.setLook(null); }
  }

  /** Selects a stage, and shows it in the panel. */
  select(id: string | null): void {
    if (this.walk.on) { this.walk.lead(id); return; }
    this.leaveField();
    this.line = null;
    this.group.clear();
    this.selected = id;
    // While a person looks at suggestions, a stage leads to its suggestion.
    if (this.look?.of === 'ideas') this.ideas.lead(id);
    else this.panelName = id ? 'stage' : this.panelName === 'stage' ? null : this.panelName;
    this.view.mark();
    this.view.paint();
    this.panel.draw();
    if (id && this.panelName) this.panel.open();
  }
  selectLine(key: string, at: Point | null, part: number | null = null, wholeWire = false): void {
    this.leaveField();
    this.selected = null;
    this.group.clear();
    if (key !== this.line || wholeWire) this.alone = false;
    this.line = key;
    this.lineAt = at;
    this.linePart = part;
    this.wholeWire = wholeWire;
    if (this.panelName === 'stage') this.panelName = null;
    this.view.mark();
    this.view.paint();
    this.panel.draw();
  }
  openPanel(name: PanelName | null): void {
    this.leaveField();
    if (name !== 'follow') this.walk.stop();
    if (this.look && !(this.look.of === 'ideas' && name === 'ideas')) this.closeLook();
    this.selected = null;
    this.panelName = name;
    if (name) this.panel.open();
    this.view.mark();
    this.view.paint();
    this.panel.draw();
  }

  /** What the dashboard knows of the videos is new: their buttons, and what the open panel says of them. The rest of the panel stays, with what a person types in it. */
  videosChanged(): void {
    if (this.free && !this.hand.dragging) this.view.draw();
    this.panel.drawVideos();
  }
  /** A press on one of the dashboard's buttons for the videos (host.ts VideoHost). */
  async pressVideo(button: HTMLElement): Promise<void> {
    const does = button.dataset.video!;
    const pressed = this.host.videos.press(button);
    const changed = await pressed;
    this.videosChanged();
    this.el('body').querySelector<HTMLElement>(`[data-video="${CSS.escape(does)}"]`)?.focus({ preventScroll: true });
    if (changed) await this.readAgain(true);
  }
  /** Goes to a stage or an area of today's map: a link of the dashboard led here. */
  goTo(id: string): void {
    this.closeLook();
    this.replay.stop();
    this.walk.stop();
    this.drafts.showToday();
    if (this.stage(id)) { this.select(id); this.view.show([id]); return; }
    this.openPanel(null);
    this.view.show(this.shown.stages.filter((s) => s.area === id).map((s) => s.id));
  }

  /** Marks stages for a moment, so that the eye finds them. */
  glow(ids: Iterable<string>): void {
    this.glowing = new Set(ids);
    this.view.mark();
    clearTimeout(this.glowTimer);
    this.glowTimer = setTimeout(() => { this.glowing = new Set(); this.view.mark(); }, 3600);
  }
  private glowTimer: ReturnType<typeof setTimeout> | undefined;

  say(text: string): void {
    const toast = this.el('toast');
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => { toast.hidden = true; }, 5000);
  }
  private toastTimer: ReturnType<typeof setTimeout> | undefined;

  /** What a person typed in the panel counts before anything else happens. */
  leaveField(): void {
    const at = this.root.activeElement;
    if (at instanceof HTMLElement && this.el('body').contains(at)) at.blur();
  }
  linesOfShown(): Line[] { return allExits(this.shown).map(({ stage, exit }) => ({ key: lineKey(stage, exit), stage, exit })); }
}
