/**
 * The page moves only when the person scrolls (docs/decisions/2026-11-30-dashboard-moves-only-when-you-scroll.md).
 * A live update (a part's new answer, a card that changes state, a card that
 * comes or goes, a picture that loads) never moves what the person reads:
 *
 * - The place: the card or row at the person's reading line is the page's
 *   anchor. After each change to the page (a mutation or a new size), the
 *   page scrolls by as much as the anchor moved, before the browser paints.
 *   A click or a key gives the page one second in which it moves as the
 *   person's action makes it, and the anchor is taken again.
 * - The order: a list of cards keeps the order it had on this page. A new
 *   card comes first; a card that sorts again keeps its place. A new page
 *   (a new address) shows the list in the order the part gives.
 * - The card the person reads: a card that leaves the open tab while it is on
 *   the screen stays, with "Moved to <tab>" on it, until the person chooses a
 *   tab or goes to another page.
 * - What the person opened: Details and every other part under a tap stay open,
 *   and a box scrolled sideways stays where it was, each by the name of its own
 *   card (Caleb Koster, 2026-12-22: "when I look at the details view for a
 *   while ..., suddenly the detailed view collapses. Make sure it stays open").
 *
 * A list that scrolls in its own box (pageMore.ts) keeps the row the person reads still too: a change above it in the
 * box scrolls the box, not the page, and the person's own scroll in a box never moves the page.
 *
 * Plain JavaScript inside page.ts's script; redraw() calls holdBefore and
 * holdAfter, keepOf and keepBack, and so do the windows over the timelines
 * (pageIssueLine.ts ilCardAgain, pageLine.ts lnCardAgain); route() calls holdRoute.
 */

/** The look, inside page.ts's style element. The browser's own anchor is off: it lets go when a box is drawn again. */
export const HOLD_CSS = String.raw`
html { overflow-anchor: none; }
.icard[data-held]::before { content: 'Moved to ' attr(data-held); justify-self: start; font-size: 12px; font-weight: 600; padding: 2px 9px; border-radius: 99px; background: var(--soft); color: var(--ink2); }
`;

/** Pure: the order of a list of cards, tested in apps/admin/test/hold.test.ts. */
export const HOLD_LOGIC = String.raw`
/** A list's cards in the order they had on this page: new cards first, in the part's order, then the known ones as before. */
function holdOrder(keys, was) {
  if (!was) return keys;
  const at = new Map(was.map((x, i) => [x, i]));
  return [...keys.filter((k) => !at.has(k)), ...keys.filter((k) => at.has(k)).sort((a, b) => at.get(a) - at.get(b))];
}
/** Which cards stay shown outside the open tab: those on the screen, or held already, that the new answer hides. */
function holdStays(cards, seen) {
  return cards.filter((c) => c.hidden && seen.has(c.key)).map((c) => c.key);
}
/** A part under a tap by its card and its words, without their counts: "Show 3 earlier steps" is the same part when it says 4. */
const keepName = (card, words) => card + '|' + String(words || '').trim().replace(/[0-9][0-9,.]*/g, '#').replace(/s\b/g, '');
/** Each thing with its name; the second with a name is that name's #2. */
function keepNamed(list, nameOf) {
  const seen = {};
  return list.map((x) => { const k = nameOf(x); seen[k] = (seen[k] || 0) + 1; return [k + '#' + seen[k], x]; });
}
`;

/** Uses ISSUE_TABS (pageIssues.ts) and HOLD_LOGIC. */
export const HOLD_SCRIPT = String.raw`
// ---- the page moves only when the person scrolls (pageHold.ts) ----
const HOLD = { at: [], free: 0, own: null, order: new Map(), held: new Set() };
const HOLD_KEYS = ['card', 'href'];
const HOLD_SKIP = '#out, .vkey, #menu';
/** A card or row's name on the page: its card id, its link or its id, and which of the same name it is. */
function holdKey(el) {
  for (const k of HOLD_KEYS) {
    const v = el.dataset && el.dataset[k];
    if (!v) continue;
    const all = [...document.querySelectorAll('[data-' + k + ']')].filter((x) => x.dataset[k] === v);
    return [k, v, all.indexOf(el)];
  }
  return el.id ? ['id', el.id, 0] : null;
}
function holdFind(key) {
  if (key[0] === 'id') return document.getElementById(key[1]);
  return [...document.querySelectorAll('[data-' + key[0] + ']')].filter((x) => x.dataset[key[0]] === key[1])[key[2]] || null;
}
const holdShown = (el) => !!el && el.isConnected && el.getClientRects().length > 0;
/** The cards at the person's reading lines: the nearest card, row or box with a name around each line. */
function holdTake() {
  const main = document.querySelector('main');
  HOLD.at = [];
  if (!main) return;
  const r = main.getBoundingClientRect();
  const x = Math.max(r.left + 24, Math.min(innerWidth - 24, r.left + r.width / 2));
  for (const y of [Math.min(120, innerHeight * 0.2), innerHeight * 0.4, innerHeight * 0.65]) {
    for (let el = document.elementFromPoint(x, y); el && el !== main && main.contains(el); el = el.parentElement) {
      if (el.closest(HOLD_SKIP)) break;
      const key = (el.dataset && (el.dataset.card || el.dataset.href)) || el.id ? holdKey(el) : null;
      if (!key) continue;
      const box = el.parentElement.closest('.lbox');
      HOLD.at.push({ key, top: el.getBoundingClientRect().top, box: box ? box.getBoundingClientRect().top : null });
      break;
    }
  }
}
/** After a change: scroll by as much as the first anchor that is still on the page moved. */
function hold() {
  if (performance.now() < HOLD.free || !HOLD.at.length) { holdTake(); return; }
  for (const a of HOLD.at) {
    const el = holdFind(a.key);
    if (!holdShown(el)) continue;
    const box = a.box === null ? null : el.parentElement.closest('.lbox');
    // In a list's own box, the box scrolls by what moved in it; the page scrolls by what the box itself moved.
    if (box) { const inside = (el.getBoundingClientRect().top - box.getBoundingClientRect().top) - (a.top - a.box); if (Math.abs(inside) >= 1) box.scrollTop += inside; }
    const d = box ? box.getBoundingClientRect().top - a.box : el.getBoundingClientRect().top - a.top;
    if (Math.abs(d) >= 1) { window.scrollTo(scrollX, scrollY + d); HOLD.own = scrollY; }
    break;
  }
  holdTake();
}
/** The page's own scroll (focusCard, a new page) moves it: no anchor holds it back for a second. */
function holdFree() { HOLD.free = performance.now() + 1000; }
function holdRoute() { holdFree(); HOLD.order.clear(); HOLD.held.clear(); }
for (const t of ['pointerdown', 'keydown']) document.addEventListener(t, holdFree, true);
window.addEventListener('scroll', () => {
  if (HOLD.own !== null && Math.abs(scrollY - HOLD.own) < 2) { HOLD.own = null; return; }
  HOLD.own = null;
  holdTake();
}, { passive: true });
// A scroll inside a box is the person's own too: the row at the reading line is another one now.
document.addEventListener('scroll', (e) => { if (e.target !== document) holdTake(); }, { passive: true, capture: true });
window.addEventListener('resize', hold);
{
  const main = document.querySelector('main');
  if (main) {
    new MutationObserver(hold).observe(main, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'open', 'class', 'style'] });
    if (window.ResizeObserver) new ResizeObserver(hold).observe(main);
  }
}

/** A list of cards: where it is, by the nearest id and its class. */
const holdList = (p) => { const o = p.closest('[id]'); return (o ? o.id : '') + '>' + p.className; };
const holdCardKey = (c) => c.dataset.card;
/** Before a box is drawn again: which cards with a tab are on the screen. */
function holdBefore(el) {
  const seen = new Set(HOLD.held);
  for (const c of el.querySelectorAll('[data-card][data-tab]')) {
    if (!holdShown(c)) continue;
    const r = c.getBoundingClientRect();
    if (r.bottom > 0 && r.top < innerHeight) seen.add(holdCardKey(c));
  }
  return seen;
}
/** After a box is drawn again: its lists keep their order, and a card on the screen stays in its tab. */
function holdAfter(el, seen) {
  const lists = new Set([...el.querySelectorAll('[data-card]')].map((c) => c.parentElement));
  for (const p of lists) {
    const k = holdList(p);
    const cards = [...p.children].filter((c) => c.dataset.card);
    const byKey = new Map(cards.map((c) => [holdCardKey(c), c]));
    const sorted = holdOrder(cards.map(holdCardKey), HOLD.order.get(k)).map((x) => byKey.get(x));
    if (sorted.some((c, i) => c !== cards[i])) {
      // Each card goes into a place a card had: other children (a heading, a line) stay where they are.
      const marks = cards.map((c) => { const m = document.createComment(''); p.replaceChild(m, c); return m; });
      marks.forEach((m, i) => p.replaceChild(sorted[i], m));
    }
    HOLD.order.set(k, sorted.map(holdCardKey));
  }
  const tabbed = [...el.querySelectorAll('[data-card][data-tab]')];
  for (const c of tabbed) if (!c.hidden) HOLD.held.delete(holdCardKey(c));
  const stays = new Set(holdStays(tabbed.map((c) => ({ key: holdCardKey(c), hidden: c.hidden })), seen));
  for (const c of tabbed) {
    if (!c.hidden || !stays.has(holdCardKey(c))) continue;
    const tab = ISSUE_TABS.find((t) => t[0] === c.dataset.tab);
    c.hidden = false;
    c.dataset.held = tab ? tab[1] : c.dataset.tab;
    HOLD.held.add(holdCardKey(c));
  }
}
/** The card a part is in, by its id or its fold's key; '' outside a card. */
function keepCard(el) {
  const c = el.closest('.icard, [data-card]'), f = c && c.querySelector('[data-fold]');
  return c ? c.dataset.card || (f ? f.dataset.fold : '') : '';
}
const keepDetails = (el) => keepNamed([...el.querySelectorAll('details')], (d) => { const s = d.querySelector('summary'); return d.dataset.hold || keepName(keepCard(d), s ? s.textContent : ''); });
const keepBoxes = (el) => keepNamed([...el.querySelectorAll('div, ol, ul, pre')], (x) => keepCard(x) + '|' + x.tagName + '|' + x.className);
/** What the person opened in a box, and how far they scrolled its parts sideways and down. */
function keepOf(el) {
  return { open: new Map(keepDetails(el).map(([k, d]) => [k, d.open])),
    at: new Map(keepBoxes(el).filter(([, x]) => x.scrollLeft > 0 || x.scrollTop > 0).map(([k, x]) => [k, [x.scrollLeft, x.scrollTop]])) };
}
/** The same in the box drawn again. A part that was not there keeps what its maker gave it. */
function keepBack(el, kept) {
  for (const [k, d] of keepDetails(el)) if (kept.open.has(k)) d.open = kept.open.get(k);
  if (kept.at.size) for (const [k, x] of keepBoxes(el)) if (kept.at.has(k)) [x.scrollLeft, x.scrollTop] = kept.at.get(k);
}
/** The person chose a tab: every card shows as its tab says. */
function holdLetGo(box) {
  HOLD.held.clear();
  for (const c of box.querySelectorAll('[data-held]')) delete c.dataset.held;
}
`;
