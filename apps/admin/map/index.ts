/**
 * The page "Videos and issues map" of the operations dashboard (docs/stage-map.md). `npm run build:map` makes one file
 * of this folder (src/generated/stageMapPage.ts), which the page loads only when a person opens the map. It lives in
 * a shadow root: its styles and ids and those of the dashboard never meet.
 */
import { Chat } from './chat';
import { icon } from './dom';
import { Drafts } from './drafts';
import { Editor } from './editor';
import { Full } from './full';
import { Group } from './group';
import { Hand } from './hand';
import type { Host } from './host';
import { Ideas } from './ideas';
import { Looks } from './looks';
import { Menus } from './menus';
import { Panel } from './panel';
import { Real } from './real';
import { Replay } from './replay';
import { Signs } from './signs';
import { STYLE } from './style';
import { TODAY } from './today';
import { Top } from './top';
import { View } from './view';
import { Waiting } from './waits';
import { Walk } from './walk';

export type { Host } from './host';
export { ChatError } from './host';

const PAGE = `<div id="map" tabindex="-1">
<header>
  <button id="draft" class="pill" aria-haspopup="menu" title="Today's map and the drafts"><span></span>${icon('down')}</button><button id="save" class="pill" title="Give this draft a name, and keep it for the team">Save</button><button id="apply" class="pill main" hidden title="Make the agents work as this draft says">Apply</button><button id="differences" class="pill" hidden aria-pressed="false" title="What this draft changes from today's map"></button><span id="saved" role="status"></span><span class="space"></span>
  <button id="throughput" class="pill" hidden aria-pressed="false" title="Show throughput">${icon('flow')}<span class="lab">Show throughput</span></button>
  <button id="past" class="pill" hidden aria-pressed="false" title="Replay 3 days">${icon('play')}<span class="lab">Replay 3 days</span></button>
  <button id="follow" class="pill" title="Follow one issue">${icon('walk')}<span class="lab">Follow one issue</span></button>
  <button id="ideas" class="pill" title="Suggestions">${icon('idea')}<span class="lab">Suggestions</span><b></b></button>
  <button id="checks" class="pill"><span>Checks</span><b></b></button>
  <button id="history" class="pill" title="History">${icon('history')}<span class="lab">History</span></button>
  <button id="open-side" class="pill" hidden title="Ask Claude">${icon('chat')}<span class="lab">Ask Claude</span></button>
  <button id="full" class="pill"></button>
</header>
<div id="legend" role="note" aria-label="What the signs say" hidden></div>
<main id="stage" aria-label="Map">
  <div id="world"><div id="areas"></div><svg id="wires" class="wires" aria-hidden="true"></svg><div id="nodes"></div><svg id="over" class="wires" aria-hidden="true"></svg><div id="rider" aria-hidden="true" hidden></div></div>
  <canvas id="dots" aria-hidden="true"></canvas>
  <div id="box" aria-hidden="true" hidden></div><div id="ltool" hidden></div><div class="bar" id="bar" role="toolbar" aria-label="Tools"></div><div id="replay" hidden></div>
  <div id="toast" role="status" hidden></div><div id="look" hidden></div><div id="walk" hidden></div>
</main>
<aside id="dock" aria-label="Details and chat">
  <div id="grip" role="separator" tabindex="0" aria-orientation="vertical" aria-label="Width of the side panel" title="Drag to change the width"></div>
  <button id="sheet" aria-label="Open or close the panel"></button>
  <section id="top" hidden><div id="topbar"><span></span><button id="close-top" class="ic" aria-label="Close the details">${icon('close')}</button></div><div id="body"></div></section>
  <section id="chat" aria-label="Chat with Claude">
    <div id="chatbar"><span>Claude</span><button id="talks" class="ic" aria-haspopup="menu" aria-label="Earlier conversations" title="Earlier conversations" hidden>${icon('history')}</button><button id="new-talk" class="quiet" title="Start a new conversation with Claude">${icon('plus')}New conversation</button><button id="close-side" class="ic" aria-label="Close the side panel" title="Close the side panel">${icon('hide')}</button></div>
    <div id="log" aria-live="polite"></div>
    <form id="ask"><div id="about" hidden></div><div><textarea id="say" rows="1" placeholder="Ask Claude, or tell Claude what to change" aria-label="Message to Claude"></textarea><button id="send" aria-label="Send"></button></div></form>
  </section>
</aside>
<div id="menu" role="menu" hidden></div>
<dialog id="sure" aria-labelledby="sure-name"></dialog>
</div>`;

/** How often the numbers are read again while the page is open. */
const AGAIN_MS = 300_000;

export interface Mounted {
  editor: Editor;
  /** Reads the numbers again, for the dashboard's Refresh. */
  refresh(fresh: boolean): Promise<void>;
  /** The page is on the screen again: its size can be different. */
  shown(): void;
  /** The dashboard has read the videos again. */
  videos(): void;
  /** Goes to a stage or an area of today's map, by its id. */
  goTo(id: string): void;
}

export function mount(el: HTMLElement, host: Host): Mounted {
  const root = el.shadowRoot ?? el.attachShadow({ mode: 'open' });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(STYLE);
  const work = new CSSStyleSheet();
  work.replaceSync(host.work.css + host.videos.css);
  root.adoptedStyleSheets = [sheet, work];
  root.innerHTML = PAGE;

  const editor = new Editor(root, host, TODAY);
  editor.top = new Top(editor);
  editor.menus = new Menus(editor);
  editor.view = new View(editor);
  editor.waiting = new Waiting(editor);
  editor.signs = new Signs(editor);
  editor.looks = new Looks(editor);
  editor.walk = new Walk(editor);
  editor.replay = new Replay(editor);
  editor.drafts = new Drafts(editor);
  editor.ideas = new Ideas(editor);
  editor.real = new Real(editor);
  editor.group = new Group(editor);
  editor.chat = new Chat(editor);
  editor.panel = new Panel(editor);
  editor.hand = new Hand(editor);

  // Where a link of the dashboard leads, until the first numbers are here: each drawing before them shows that place.
  let place: string | null = null;
  const show = () => { if (place) editor.goTo(place); else editor.view.showAll(); };
  const all = () => { editor.view.draw(); show(); };
  editor.panel.start();
  void editor.drafts.start().then(all);
  all();
  editor.panel.draw();
  editor.chat.startNew();
  editor.view.letFly();
  void document.fonts.ready.then(() => { if (editor.free) { editor.view.measureAgain(); show(); } });

  let readAt = 0;
  const read = async (fresh: boolean) => {
    readAt = Date.now();
    try {
      const { live, past, waits, look } = await host.load(fresh);
      const first = editor.live.days === 0;
      editor.live = live;
      editor.drafts.takeNumbers(TODAY, live.set);
      editor.replay.set(past);
      editor.waiting.set(waits ?? null, past);
      editor.looks.set(look);
      editor.signs.set(waits ?? null);
      // Somebody who drags, reads a version or replays keeps what they see; the numbers show with the next drawing.
      if (editor.free && !editor.hand.dragging) { editor.view.draw(); if (first) { show(); place = null; } if (editor.panelName !== 'stage') editor.panel.draw(); else editor.waiting.again(); }
      editor.ideas.drawButton();
    } catch (e) { editor.say(`The numbers are not here: ${e instanceof Error ? e.message : 'no answer'}`); }
  };
  const again = () => { if (el.clientWidth && !document.hidden && Date.now() - readAt > AGAIN_MS) void read(false); };
  editor.readAgain = read;
  // The buttons of the videos on the cards: the hand leaves them alone.
  editor.el('nodes').addEventListener('click', (ev) => { const button = (ev.target as Element).closest<HTMLElement>('button[data-video]'); if (button) void editor.pressVideo(button); });
  void read(false);
  setInterval(again, 60_000);

  // The whole map stays in view when the window changes, unless the person looks at a part of it.
  let width = el.clientWidth;
  editor.full = new Full(editor, el, () => { width = 0; });
  let timer: ReturnType<typeof setTimeout> | undefined;
  new ResizeObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      editor.replay.placeDots();
      if (!el.clientWidth || Math.abs(el.clientWidth - width) < 40) return;
      width = el.clientWidth;
      if (!editor.selected && !editor.line && !editor.walk.on) editor.view.showAll();
    }, 120);
  }).observe(editor.el('stage'));

  return { editor, refresh: (fresh) => read(fresh), videos: () => editor.videosChanged(), goTo: (id) => { width = el.clientWidth; if (editor.live.days === 0) place = id; editor.goTo(id); }, shown: () => { again(); if (el.clientWidth && Math.abs(el.clientWidth - width) >= 40) { width = el.clientWidth; all(); } } };
}
