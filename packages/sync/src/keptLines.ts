import {
  derivePassage, eventPassage, indexesOf, languageLines, LINES_VERSION, passageInMemory, passageLine, stateRevision, withoutParts,
  type AnyEvent, type LanguageState, type PassageLine, type PassageLines, type PassageOf
} from '@langquest-next/core';
import { KeptLanguage, LINE, PART_KINDS, RECORD_KINDS } from './keptLanguage';
import type { EventStore, KeptRecord, WriteBatch } from './types';

/** Passages worked out per read from disk: a bounded slice of the language in memory at once. */
const LINES_PER_BATCH = 25;

/** What is still to work out, kept beside the checkpoint so a pruned log never leaves a line behind. */
interface Owed {
  /** The `LINES_VERSION` and settings the kept lines were worked out under (`KeptLines.stamp`); absent when no line was ever kept. */
  settings?: string;
  /** Every line is owed (no lines yet, or the settings changed). */
  all: boolean;
  dirty: string[];
  unplaced: PassageOf[];
}

/**
 * One line per passage for a language kept on disk (decisions.md 143):
 * what Map, Progress, My Work and the Inbox read instead of every
 * passage's record. Lines are kept as rows beside the passages and held in
 * memory whole (a few hundred bytes a passage).
 *
 * A line is core's own reading of its passage (`passageLine`), worked out
 * from that passage's rows and memory, so it cannot disagree with the
 * passage's screen. An event marks its passage's line owed; a change to
 * the flow, its kinds or the teams marks every line owed, and so does a new
 * `LINES_VERSION`, whose code reads a passage differently: an update that
 * leaves it alone opens on the lines the phone has. What is owed is
 * written beside each checkpoint, since the checkpoint prunes the events
 * that would otherwise say so after a restart.
 */
export class KeptLines {
  private readonly lines = new Map<string, PassageLine>();
  private readonly dirty = new Set<string>();
  private unplaced: PassageOf[] = [];
  private all = false;
  private settings: string | undefined;
  /** Passages being worked out now: still owed if a checkpoint is written meanwhile. */
  private inFlight = new Set<string>();
  private defaults = { settings: '', template: null as PassageLine | null, byUnit: new Map<string, PassageLine>() };
  private current: PassageLines;
  private running: Promise<boolean> | null = null;
  private again = false;

  constructor(
    private readonly store: EventStore,
    private readonly orgId: string,
    private readonly streamId: string,
    private readonly kept: KeptLanguage,
    /** Writes go through the sync client's single writer. */
    private readonly commit: (batch: WriteBatch) => Promise<void>,
    private readonly live: () => LanguageState,
    /** A name for this launch, in development only: lines kept by another are all owed, so changed code is seen at once. */
    private readonly launch = ''
  ) {
    this.current = this.makeView();
  }

  /** What every line was worked out under: the code's `LINES_VERSION`, and the settings every line depends on. */
  private stamp(state: LanguageState): string {
    return `${LINES_VERSION}${this.launch}|${settingsStamp(state)}`;
  }

  /** The key the owed lines are kept under, beside the checkpoint. */
  owedKey(): string {
    return `linesOwed:${this.orgId}/${this.streamId}`;
  }

  /** Read the kept lines and what is owed. */
  async open(): Promise<void> {
    this.lines.clear();
    for (const row of await this.store.keptAll(this.orgId, this.streamId, LINE)) this.lines.set(row.unitId, JSON.parse(row.json) as PassageLine);
    let owed: Owed | null = null;
    try { owed = JSON.parse((await this.store.meta(this.owedKey())) || 'null') as Owed | null; } catch { owed = null; }
    if (!owed?.settings) this.all = true;
    else {
      this.settings = owed.settings;
      if (owed.all) this.all = true;
      for (const u of owed.dirty) this.dirty.add(u);
      this.unplaced.push(...owed.unplaced);
    }
    this.current = this.makeView();
  }

  /** What `open` reads back: written in the same commit as a checkpoint. */
  owed(): Record<string, string> {
    const owed: Owed = {
      ...(this.settings !== undefined ? { settings: this.settings } : {}),
      all: this.all, dirty: [...new Set([...this.dirty, ...this.inFlight])], unplaced: this.unplaced
    };
    return { [this.owedKey()]: JSON.stringify(owed) };
  }

  /** These events were folded: their passages' lines are owed. */
  touched(state: LanguageState, events: Iterable<AnyEvent>): void {
    this.touchedAt(state, (function* () { for (const e of events) yield eventPassage(e); })());
  }

  /** `touched`, from what each event names (core `eventPassage`): a fold of the log a page at a time keeps these, not the events. */
  touchedAt(state: LanguageState, named: Iterable<ReturnType<typeof eventPassage>>): void {
    for (const of of named) {
      if (of === null) continue;
      // A settings event changes the stamp `refresh` compares; nothing to mark.
      if (of === 'settings') continue;
      const unitId = passageInMemory(state, of);
      if (!unitId) this.unplaced.push(of);
      // A passage whose rows are still on the server keeps the server's line until they arrive, and is filled next (decisions.md 147).
      else if (!this.kept.isFilled(unitId)) this.kept.want([unitId]);
      else this.dirty.add(unitId);
    }
  }

  /** These passages' rows have all arrived: their lines are the phone's own from now on. */
  filledIn(unitIds: Iterable<string>): void {
    for (const u of unitIds) this.dirty.add(u);
  }

  /**
   * A first download from the server's cut (decisions.md 147): its lines
   * are every passage's until that passage's rows arrive. Answers what is
   * written beside the checkpoint and those lines: nothing owed, under the
   * shared part's settings, so a later change to them owes every filled
   * passage's line. Memory keeps the lines it has until `open` reads these
   * back after that commit: taken first, a failed write left the lists
   * reading the server's lines over the phone's own work.
   */
  adopt(shared: LanguageState): Record<string, string> {
    this.dirty.clear();
    this.unplaced = [];
    this.all = false;
    const owed: Owed = { settings: this.stamp(shared), all: false, dirty: [], unplaced: [] };
    return { [this.owedKey()]: JSON.stringify(owed) };
  }

  /** The server's newer lines, for the passages not filled in yet; the rows to write. */
  replaceUnfilled(lines: readonly PassageLine[]): KeptRecord[] {
    const rows: KeptRecord[] = [];
    for (const l of lines) {
      if (this.kept.isFilled(l.unitId)) continue;
      this.lines.set(l.unitId, l);
      rows.push(lineRow(l));
    }
    if (rows.length > 0) this.current = this.makeView();
    return rows;
  }

  /** Everything is owed: a fresh snapshot, a refold that undid an event. */
  invalidate(): void {
    this.all = true;
  }

  /** The lines as they stand: a new object whenever any changed. */
  view(): PassageLines {
    return this.current;
  }

  /**
   * Work out the owed lines and write them. Resolves to whether any line
   * changed. One run at a time; a call during a run runs again after it.
   */
  refresh(): Promise<boolean> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      let changed = false;
      try {
        do {
          this.again = false;
          if (await this.once()) changed = true;
        } while (this.again || this.owes());
      } finally {
        this.running = null;
      }
      return changed;
    })();
    return this.running;
  }

  private owes(): boolean {
    return this.all || this.dirty.size > 0 || this.unplaced.length > 0 || this.settings !== this.stamp(this.live());
  }

  private async once(): Promise<boolean> {
    const live = this.live();
    const stamp = this.stamp(live);
    let units: string[];
    const every = this.all || stamp !== this.settings;
    if (every) {
      const all = new Set([...this.lines.keys(), ...await this.store.keptUnits(this.orgId, this.streamId, PART_KINDS), ...languageLines(live).worked()]);
      this.all = false;
      this.dirty.clear();
      this.unplaced = [];
      // A passage not filled in keeps the server's line: what the phone holds of it is only part of its record.
      units = [...all].filter((u) => this.kept.isFilled(u));
    } else {
      const unplaced = this.unplaced;
      this.unplaced = [];
      // Owed again when finding their passages on disk fails, as after a failed write below.
      const placed = await this.kept.passagesOf(live, unplaced).catch((err: unknown) => { this.unplaced.push(...unplaced); throw err; });
      for (const u of placed) this.dirty.add(u);
      units = [...this.dirty].filter((u) => this.kept.isFilled(u));
      this.kept.want([...this.dirty].filter((u) => !this.kept.isFilled(u)));
      this.dirty.clear();
    }
    for (const u of units) this.inFlight.add(u);
    try {
      // A passage whose whole record is in memory reads off memory; the rest read their rows.
      const whole = languageLines(live);
      const fresh = await this.work(live, units.filter((u) => !this.kept.isWhole(u)), this.streamId);
      for (const u of units) if (this.kept.isWhole(u)) fresh.set(u, whole.get(u));
      // Held aside until the write lands: a line set in memory before a failed write
      // matched on the next try, so its row was skipped and the disk kept the old line.
      const next = new Map<string, PassageLine>();
      for (const [u, line] of fresh) {
        const was = this.lines.get(u);
        if (was && JSON.stringify(was) === JSON.stringify(line)) continue;
        next.set(u, line);
      }
      const rows = [...next.values()].map(lineRow);
      this.settings = stamp;
      for (const u of units) this.inFlight.delete(u);
      await this.commit({ meta: this.owed(), ...(rows.length ? { kept: { orgId: this.orgId, streamId: this.streamId, upsert: rows } } : {}) });
      for (const [u, line] of next) this.lines.set(u, line);
      const changed = next.size > 0;
      if (changed || settingsStamp(live) !== this.defaults.settings) this.current = this.makeView();
      return changed;
    } catch (err) {
      // Owed again; the next change tries once more. A run over every line cleared what else was
      // owed (passages not placed yet among them), so every line is owed again.
      for (const u of units) { this.inFlight.delete(u); this.dirty.add(u); }
      if (every) this.all = true;
      throw err;
    }
  }

  /**
   * Work out these passages' lines from memory and the rows kept under
   * `streamId` (a fresh snapshot's, before it is switched in), a slice at a
   * time.
   */
  async work(live: LanguageState, units: readonly string[], streamId: string): Promise<Map<string, PassageLine>> {
    const out = new Map<string, PassageLine>();
    if (units.length === 0) return out;
    // Only these passages are asked about: every recording row of the language, once per page
    // and per 200 passages of a build, was the cost (performance-audit-2026-10-26.md item 6).
    const recorded = new Set(await this.store.keptUnitsAmong(this.orgId, streamId, ['recording'], units));
    // A view shares live's units, template and hidden units, all the passage order reads: sorting
    // every unit again for each 25 passages made a full rebuild quadratic (same audit, item 5).
    const idx = indexesOf(live);
    for (let i = 0; i < units.length; i += LINES_PER_BATCH) {
      const batch = units.slice(i, i + LINES_PER_BATCH);
      const view = await this.kept.view(live, batch, RECORD_KINDS, streamId);
      const lines = languageLines(view, idx);
      for (const u of batch) {
        const line = lines.get(u);
        out.set(u, line.worked || !recorded.has(u) ? line : { ...line, worked: true });
      }
    }
    return out;
  }

  /**
   * Lines for a fresh snapshot, written under the stream its rows wait in until its checkpoint switches them in.
   * Memory keeps the lines it has until `open` reads these back after the switch: let go of first, a switch that
   * failed to write left every list reading each passage as having nothing on its record.
   */
  async build(lite: LanguageState, streamId: string): Promise<Record<string, string>> {
    const units = await this.store.keptUnits(this.orgId, streamId, PART_KINDS);
    const rows: KeptRecord[] = [];
    const flush = async () => {
      if (rows.length) await this.store.commit({ kept: { orgId: this.orgId, streamId, upsert: rows.splice(0) } });
    };
    for (let i = 0; i < units.length; i += LINES_PER_BATCH * 8) {
      for (const line of (await this.work(lite, units.slice(i, i + LINES_PER_BATCH * 8), streamId)).values()) rows.push(lineRow(line));
      await flush();
    }
    // What the switch writes beside the checkpoint: nothing owed.
    const owed: Owed = { settings: this.stamp(lite), all: false, dirty: [], unplaced: [] };
    this.dirty.clear();
    this.unplaced = [];
    this.all = false;
    return { [this.owedKey()]: JSON.stringify(owed) };
  }

  /**
   * A passage whose line is owed but whose whole record is in memory (the
   * one on screen, or one never written to disk) reads off memory at once,
   * so a list never shows it behind what the screen shows.
   */
  private makeView(): PassageLines {
    const lines = this.lines;
    const owedNow = (unitId: string) => (this.dirty.has(unitId) || this.inFlight.has(unitId)) && this.kept.isWhole(unitId);
    return {
      get: (unitId) => (owedNow(unitId) ? languageLines(this.live()).get(unitId) : lines.get(unitId) ?? this.fallback(unitId)),
      worked: () => {
        const owed = [...this.dirty, ...this.inFlight].filter((u) => !lines.has(u) && this.kept.isWhole(u));
        return owed.length ? new Set([...lines.keys(), ...owed]).values() : lines.keys();
      }
    };
  }

  /** The line of a passage with nothing on its record: the same for every such passage but its id. */
  private fallback(unitId: string): PassageLine {
    const live = this.live();
    const stamp = settingsStamp(live);
    if (this.defaults.settings !== stamp || !this.defaults.template) {
      this.defaults = { settings: stamp, template: passageLine(derivePassage(withoutParts(live), '')), byUnit: new Map() };
    }
    let line = this.defaults.byUnit.get(unitId);
    if (!line) this.defaults.byUnit.set(unitId, (line = { ...this.defaults.template!, unitId }));
    return line;
  }
}

export function lineRow(line: PassageLine): KeptRecord {
  return { kind: LINE, id: line.unitId, unitId: line.unitId, ref: '', json: JSON.stringify(line) };
}

/**
 * What every line depends on beyond its own passage: the flow, its steps
 * and kinds, which steps take shared links, and the review teams. A change
 * here owes every line.
 */
function settingsStamp(state: LanguageState): string {
  const revision = stateRevision(state);
  const hit = stamps.get(state);
  if (hit && hit.revision === revision) return hit.stamp;
  const stamp = stampOf(state);
  stamps.set(state, { revision, stamp });
  return stamp;
}

const stamps = new WeakMap<LanguageState, { revision: number; stamp: string }>();

function stampOf(state: LanguageState): string {
  const text = JSON.stringify([state.flow, state.flowSteps, state.removedSteps, state.reviewKinds, state.stepLinks ?? null, state.teams]);
  // Two 32-bit FNV-1a hashes, so a stamp is short and a collision is out of the question in practice.
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
  }
  return `${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
}
