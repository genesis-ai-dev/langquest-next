/**
 * Drafts and versions (docs/stage-map.md). The process on today's map never changes on the page: the first change of it
 * starts a draft, and every change makes a version of it. The layout of today's map is kept as a draft is, under an id
 * of its own (layout.ts). A draft is kept in the browser at once, and a moment later with the team's
 * drafts (ops.map_drafts), where every admin finds it.
 */
import { capital, esc, icon } from './dom';
import type { Author, Editor } from './editor';
import type { Version } from './host';
import { LAYOUT_ID, placesOf, sameProcess, withLayout, withNumbers } from './layout';
import { copyOf, isMap, type StageMap } from './model';
import { processDifferences, type Sent } from './request';
import { difference } from './steps';

interface Draft {
  id: string;
  name: string;
  at: number;
  map: StageMap;
  versions: Version[];
  /** The last version the team's drafts have, and the ids already sent. */
  sent: string | null;
  /** Whether every version the server has is here. */
  full?: boolean;
  /** Changed here since it was last sent. */
  unsent?: boolean;
}

const KEPT = 'lq-map-drafts';
/** A person's changes in the same two minutes become one version. */
const ONE_VERSION_MS = 120_000;
const MOST_VERSIONS = 60;
/** How long after the last change a draft goes to the browser's store and to the team. */
const SAVE_MS = 900;

const freshId = () => crypto.randomUUID();
const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const day = (at: number) => (new Date(at).toDateString() === new Date().toDateString() ? 'Today' : new Date(at).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' }));

export class Drafts {
  /** 'today', or the id of the draft on the page. */
  open = 'today';
  private drafts = new Map<string, Draft>();
  private saving: ReturnType<typeof setTimeout> | undefined;
  private sending = false;

  constructor(private readonly editor: Editor) {
    editor.el('draft').addEventListener('click', () => this.menu());
    editor.el('save').addEventListener('click', () => this.askSave());
    editor.el('history').addEventListener('click', () => {
      editor.openPanel(editor.panelName === 'history' ? null : 'history');
      if (editor.panelName === 'history') void this.readVersions();
    });
  }

  private get draft(): Draft | undefined { return this.drafts.get(this.open); }
  /** What the history shows: the open draft, or the layout of today's map. */
  private get kept(): Draft | undefined { return this.draft ?? this.drafts.get(LAYOUT_ID); }
  get name(): string { return this.draft?.name ?? "Today's map"; }

  /** Takes the drafts of this browser, then those of the team. */
  async start(): Promise<void> {
    try {
      const kept = JSON.parse(localStorage.getItem(KEPT) ?? 'null') as { open?: string; drafts?: Draft[] } | null;
      for (const d of kept?.drafts ?? []) if (d?.id && isMap(d.map) && Array.isArray(d.versions)) this.drafts.set(d.id, d);
      if (kept?.open && this.drafts.has(kept.open)) this.open = kept.open;
    } catch { /* A store that cannot be read is an empty one. */ }
    this.takeLayout();
    this.editor.map = copyOf(this.draft?.map ?? this.editor.today);
    await this.readShared();
  }
  /** Today's map gets the numbers that hold now. Not while the person can still undo a change of it: the next reading does it. */
  takeNumbers(flow: StageMap, set: Record<string, { max: number }> | undefined): void {
    const { editor } = this;
    const written = withNumbers(flow, set), today = this.open === 'today';
    if (JSON.stringify(written) === JSON.stringify(editor.written) || (today && (editor.canUndo || editor.canRedo || !editor.free))) return;
    editor.written = written;
    this.takeLayout();
    if (today) editor.map = copyOf(editor.today);
  }
  private takeLayout(): void { this.editor.today = withLayout(this.editor.written, this.drafts.get(LAYOUT_ID)?.map); }
  private async readShared(): Promise<void> {
    if (!this.editor.host.shared) return;
    try {
      const list = await this.editor.host.shared.list();
      for (const s of list) {
        const mine = this.drafts.get(s.id);
        if (!isMap(s.map) || mine?.unsent || (mine && mine.sent === s.version)) continue;
        this.drafts.set(s.id, { id: s.id, name: s.name, at: s.at, map: s.map, versions: [{ id: s.version, at: s.at, by: s.by, what: ['The last version'], map: s.map }], sent: s.version });
        if (this.open === s.id) this.editor.openMap(s.map);
        if (s.id === LAYOUT_ID) { this.takeLayout(); if (this.open === 'today') this.editor.openMap(this.editor.today); }
      }
      // A draft somebody removed goes here too, unless it holds something nobody else has.
      for (const [id, d] of this.drafts) if (d.sent && !d.unsent && !list.some((s) => s.id === id)) { this.drafts.delete(id); if (this.open === id) this.show('today'); }
      this.editor.menus.drawBars();
      this.save();
    } catch { this.say('The drafts of the team are not here now. Your changes stay in this browser.'); }
  }

  private add(map: StageMap, from: string): Draft {
    let n = 1;
    while ([...this.drafts.values()].some((d) => d.name === `Draft ${n}`)) n += 1;
    const draft: Draft = { id: freshId(), name: `Draft ${n}`, at: Date.now(), map: copyOf(map), sent: null, unsent: true, versions: [{ id: freshId(), at: Date.now(), by: 'You', what: [`Started from ${from}`], map: copyOf(map) }] };
    this.drafts.set(draft.id, draft);
    this.open = draft.id;
    return draft;
  }
  /** The open draft and its last version, as a message to Claude names them. */
  get last(): Sent | null {
    const { draft } = this;
    return draft ? { name: draft.name, id: draft.id, version: draft.versions[draft.versions.length - 1]!.id } : null;
  }
  /** Gives the last version a name, if it has none, so that it is always kept, and sends it to the team's drafts now. */
  keepAs(name: string): Sent | null {
    const { draft, last } = this;
    if (!draft) return null;
    draft.versions[draft.versions.length - 1]!.name ??= name;
    draft.unsent = true;
    clearTimeout(this.saving);
    void this.saveNow();
    return last;
  }
  /** Keeps today's map as a draft, without opening it: the way back when another process goes live. */
  keepToday(name: string): void {
    const { open } = this;
    const draft = this.add(this.editor.today, "today's map");
    draft.name = name;
    draft.versions[0]!.name = name;
    this.open = open;
    this.save();
  }
  /** The first change to the process of today's map starts a draft. */
  startFrom(before: StageMap): void {
    const draft = this.add(before, "today's map");
    this.editor.say(`This changes the process, so it is now ${draft.name}. Today's map stays as it is.`);
  }
  /** Keeps the map as it is now as a version. A change by Claude is always a version of its own. */
  keep(by: Author, what: string[]): void {
    if (this.open === 'today') this.keepLayout();
    const draft = this.kept;
    if (!draft) return;
    const now = Date.now();
    draft.map = this.draft ? copyOf(this.editor.map) : { ...copyOf(this.editor.today), placedFrom: placesOf(this.editor.written) };
    draft.at = now;
    draft.unsent = true;
    const last = draft.versions[draft.versions.length - 1];
    if (by === 'You' && last?.by === 'You' && !last.name && draft.versions.length > 1 && now - last.at < ONE_VERSION_MS && last.id !== draft.sent) {
      last.map = draft.map;
      last.what = [...last.what, ...what.filter((w) => w !== last.what[last.what.length - 1])].slice(-12);
    } else draft.versions.push({ id: freshId(), at: now, by, what, map: draft.map });
    draft.versions = draft.versions.filter((v, i, all) => v.name || i >= all.length - MOST_VERSIONS);
    this.save();
  }

  /** Today's map has the layout that the person sees now, for the whole team. */
  private keepLayout(): void {
    const first = !this.drafts.has(LAYOUT_ID);
    this.editor.today = copyOf(this.editor.map);
    if (first) this.drafts.set(LAYOUT_ID, { id: LAYOUT_ID, name: "Layout of today's map", at: Date.now(), map: this.editor.today, sent: null, versions: [{ id: freshId(), at: Date.now(), by: 'You', what: ['The layout before'], map: copyOf(this.editor.written) }] });
    if (!this.told) this.editor.say('Only the layout is different, so this is still today\'s map. The team sees it too.');
    this.told = true;
  }
  private told = false;
  /** Gives today's map the layout of the open draft, whose process is the same, and opens it. */
  useLayout(): void {
    const { draft, editor } = this;
    if (!draft || !sameProcess(editor.today, draft.map)) return;
    const map = copyOf(draft.map);
    const { name } = draft;
    this.show('today');
    this.told = true;
    editor.commit(`Took the layout of "${name}"`, () => { editor.map = map; }, { glide: true });
    editor.say("Today's map has this layout now, for the whole team.");
  }

  // ---- keeping ----

  private say(text: string): void { this.editor.el('saved').textContent = text; }
  private save(): void {
    if (this.open !== 'today' || this.drafts.get(LAYOUT_ID)?.unsent) this.say('Saving…');
    clearTimeout(this.saving);
    this.saving = setTimeout(() => { void this.saveNow(); }, SAVE_MS);
  }
  /** Answers whether the draft is in a store now. */
  private async saveNow(): Promise<boolean> {
    const here = this.keepHere();
    const there = await this.send();
    if (this.open === 'today' && !this.drafts.has(LAYOUT_ID)) this.say('');
    else this.say(there ? 'Saved' : here ? 'Saved in this browser' : 'Not saved. Keep this page open.');
    return there || here;
  }
  private keepHere(): boolean {
    // A full store takes fewer versions.
    for (const versions of [40, 12, 3]) {
      try {
        localStorage.setItem(KEPT, JSON.stringify({ open: this.open, drafts: [...this.drafts.values()].map((d) => ({ ...d, full: false, versions: d.versions.slice(-versions) })) }));
        return true;
      } catch { /* try with fewer */ }
    }
    return false;
  }
  /** Sends each changed draft's last version to the team's drafts. */
  private async send(): Promise<boolean> {
    const { shared } = this.editor.host;
    if (!shared || this.sending) return false;
    this.sending = true;
    try {
      for (const draft of [...this.drafts.values()].filter((d) => d.unsent)) {
        const version = draft.versions[draft.versions.length - 1]!;
        draft.unsent = false;
        try {
          const answer = await shared.save({ id: draft.id, name: draft.name }, version, draft.sent);
          if (answer === 'changed') this.split(draft); else draft.sent = version.id;
        } catch (e) { draft.unsent = true; throw e; }
      }
      this.keepHere();
      return true;
    } catch { return false; } finally { this.sending = false; }
  }
  /** Somebody else changed the draft at the same time: this person's work goes on as a draft of its own. */
  private split(draft: Draft): void {
    this.drafts.delete(draft.id);
    if (draft.id === LAYOUT_ID) {
      this.editor.say('Somebody else changed the layout at the same time. You see theirs now.');
      void this.readShared();
      return;
    }
    const open = this.open === draft.id;
    const mine: Draft = { ...draft, id: freshId(), name: `${draft.name}, mine`.slice(0, 60), sent: null, unsent: true };
    this.drafts.set(mine.id, mine);
    if (open) this.open = mine.id;
    this.editor.say(`Somebody else changed "${draft.name}" at the same time. Your changes are now in "${mine.name}".`);
    this.editor.menus.drawBars();
    this.save();
    void this.readShared();
  }
  private async readVersions(): Promise<void> {
    const draft = this.kept;
    const { shared } = this.editor.host;
    if (!shared || !draft?.sent || draft.full) return;
    try {
      const known = new Set(draft.versions.filter((v) => v.what[0] !== 'The last version').map((v) => v.id));
      const more = (await shared.versions(draft.id)).filter((v) => !known.has(v.id) && isMap(v.map));
      draft.versions = [...draft.versions.filter((v) => known.has(v.id)), ...more].sort((a, b) => a.at - b.at);
      draft.full = true;
      if (this.editor.panelName === 'history') this.editor.panel.draw();
    } catch { /* the versions of this browser show */ }
  }

  /**
   * "Save": every change is kept without it. A person looks for this button all the same (Caleb Koster, 2026-12-23), so
   * it gives the draft a name that they know again, and says that the draft is kept and where it is.
   */
  private askSave(): void {
    const { editor } = this;
    if (editor.look) editor.closeLook();
    const { draft } = this;
    editor.menus.askName(editor.el('save'), draft?.name ?? '', (name) => {
      const kept = draft ?? this.add(editor.map, "today's map");
      kept.name = name;
      kept.unsent = true;
      editor.menus.drawBars();
      clearTimeout(this.saving);
      this.say('Saving…');
      void this.saveNow().then((safe) => editor.say(safe ? `"${name}" is saved, and each later change to it too. Open it again from the menu at the top left.` : 'This is not saved. Keep this page open.'));
    });
  }

  // ---- the menu of drafts ----

  showToday(): void { if (this.open !== 'today') this.show('today'); }
  private show(id: string): void {
    this.open = this.drafts.has(id) ? id : 'today';
    this.say('');
    this.editor.openMap(this.draft?.map ?? this.editor.today);
    this.keepHere();
    if (this.editor.panelName === 'history') void this.readVersions();
  }
  private menu(): void {
    const { editor } = this;
    if (editor.look) editor.closeLook();
    const button = editor.el('draft');
    const { draft } = this;
    const when = (at: number) => new Date(at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const row = (d: Draft) => `<button data-open="${esc(d.id)}">${icon('arrange')}<span>${esc(d.name)}${d === draft ? ' (open)' : ''}<small>${esc(when(d.at))}</small></span></button>`;
    const html = `<button data-open="today">${icon('lock')}<span>Today's map<small>How it works now. You can change its layout.</small></span></button>`
      + [...this.drafts.values()].filter((d) => d.id !== LAYOUT_ID).sort((a, b) => b.at - a.at).map(row).join('')
      + `<p>${draft ? `"${esc(draft.name)}". ` : ''}Each change is saved by itself.</p><button data-new="1">${icon('plus')}<span>${draft ? 'New draft from this one' : 'New draft'}</span></button>`
      + (draft ? `<button data-rename="1">${icon('check')}<span>Rename</span></button><button data-delete="1" class="c-red">${icon('close')}<span>Delete this draft</span></button>` : '');
    editor.menus.openUnder(button, html, (d) => {
      if (d.open) this.show(d.open);
      if (d.new) { this.add(editor.map, draft ? `"${draft.name}"` : "today's map"); this.show(this.open); this.save(); }
      if (d.rename && draft) editor.menus.askName(button, draft.name, (name) => { draft.name = name; draft.unsent = true; this.save(); editor.menus.drawBars(); });
      if (d.delete && draft) this.remove(draft);
    });
  }
  private remove(draft: Draft): void {
    const { editor } = this;
    this.drafts.delete(draft.id);
    this.show('today');
    if (draft.sent) void editor.host.shared?.remove(draft.id).catch(() => editor.say('The team still has this draft. Delete it again later.'));
    editor.chat.note(`I deleted "${draft.name}".`, [['Bring it back', () => {
      const again: Draft = { ...draft, id: freshId(), sent: null, unsent: true };
      this.drafts.set(again.id, again);
      this.show(again.id);
      this.save();
    }]]);
  }

  // ---- the history ----

  historyHtml(): string {
    const { editor } = this;
    const draft = this.kept;
    const today = this.open === 'today';
    const about = "<p>This is how the work goes now. When you move a stage or a line, today's map keeps the new layout. When you change the process, a draft starts.</p>";
    if (!draft) return about;
    const n = today ? 0 : processDifferences(editor.today, editor.map).length;
    let lastDay = '';
    const rows = [...draft.versions].reverse().map((v) => {
      const heading = day(v.at) === lastDay ? '' : `<h3>${esc(day(v.at))}</h3>`;
      lastDay = day(v.at);
      return `${heading}<button class="rev" data-version="${esc(v.id)}"${editor.look?.version === v.id ? ' aria-current="true"' : ''}><time>${esc(clock(v.at))}</time><span>${v.name ? `<b>${esc(v.name)}</b><br>` : ''}${esc(v.what[v.what.length - 1])}`
        + `<small>${esc(v.by)}${v.what.length > 1 ? `, and ${v.what.length - 1} more` : ''}</small></span></button>`;
    }).join('');
    if (today) return `${about}${rows}`;
    return '<p class="buttons"><button class="pill" data-name-version>Name this version</button><button class="pill" data-copy-changes>Copy my changes</button></p>'
      + `<p class="hint">${n ? `${n} ${n === 1 ? 'difference' : 'differences'} from today's map.` : "The process is the same as on today's map."}</p>${rows}`;
  }
  press(d: DOMStringMap, button: HTMLElement): void {
    const { editor } = this;
    const draft = this.kept;
    if (!draft) return;
    if (d.version) {
      const version = draft.versions.find((v) => v.id === d.version);
      if (editor.look?.version === d.version || !version) editor.closeLook(); else this.lookAt(version);
    }
    if (d.nameVersion !== undefined) {
      const last = draft.versions[draft.versions.length - 1]!;
      editor.menus.askName(button, last.name ?? '', (name) => { last.name = name; draft.unsent = true; this.save(); editor.panel.draw(); });
    }
    if (d.copyChanges !== undefined) {
      const { text } = difference(editor.today, editor.map);
      navigator.clipboard.writeText(`Changes to the map of videos and issues (${draft.name}):\n${text.map((t, i) => `${i + 1}. ${t}`).join('\n')}`)
        .then(() => editor.say('Copied'), () => editor.say('The browser did not allow the copy.'));
    }
  }
  /** Shows an earlier version. Green: it has this stage and the map now has not. Amber: the stage is different. */
  private lookAt(version: Version): void {
    const { editor } = this;
    if (editor.look) editor.closeLook();
    editor.walk.stop();
    editor.replay.stop();
    const { text, added, changed } = difference(editor.map, version.map);
    editor.setLook({ of: 'version', map: copyOf(version.map), version: version.id, added, changed, lines: new Set(), marks: {} });
    const bar = editor.el('look');
    bar.hidden = false;
    bar.innerHTML = `<span><b>${esc(clock(version.at))}</b> ${text.length ? `${text.length} ${text.length === 1 ? 'difference' : 'differences'} from now` : 'The same as now'}</span><button class="pill main" data-look="back">Go back to this</button><button class="pill" data-look="draft">New draft from this</button><button class="ic" data-look="close" aria-label="Close">${icon('close')}</button>`;
    bar.onclick = (ev) => {
      const does = (ev.target as Element).closest('button')?.dataset.look;
      if (!does) return;
      editor.closeLook();
      if (does === 'back') editor.commit(`Went back to ${clock(version.at)}`, () => { editor.map = copyOf(version.map); }, { glide: true });
      if (does === 'draft') { this.add(version.map, `"${this.name}", ${capital(day(version.at))} ${clock(version.at)}`); this.show(this.open); this.save(); }
    };
  }
}
