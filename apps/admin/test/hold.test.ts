import { describe, expect, it } from 'vitest';
import { page } from '../src/page';
import { HOLD_CSS, HOLD_LOGIC, HOLD_SCRIPT } from '../src/pageHold';
import { START_SCRIPT } from '../src/pageStart';
import { ISSUE_SCRIPT } from '../src/pageIssues';
import { CARD_SCRIPT } from '../src/pageCards';
import { IL_SCRIPT } from '../src/pageIssueLine';
import { LN_SCRIPT } from '../src/pageLine';

const logic = new Function(`${HOLD_LOGIC}; return { holdOrder, holdStays, keepName, keepNamed };`)() as {
  holdOrder: (keys: string[], was?: string[]) => string[];
  holdStays: (cards: { key: string; hidden: boolean }[], seen: Set<string>) => string[];
  keepName: (card: string, words: string) => string;
  keepNamed: <T>(list: T[], nameOf: (x: T) => string) => [string, T][];
};

/** The page's script between two markers. */
function between(text: string, from: string, to: string): string {
  const a = text.indexOf(from);
  const b = text.indexOf(to, a + from.length);
  expect(a).toBeGreaterThanOrEqual(0);
  expect(b).toBeGreaterThan(a);
  return text.slice(a, b);
}

describe('the page moves only when the person scrolls', async () => {
  const html = await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'k' }, 'n').text();

  it('keeps a list in the order it had on the page: a new card comes first, a card that sorts again keeps its place', () => {
    expect(logic.holdOrder(['a', 'b', 'c'])).toEqual(['a', 'b', 'c']);
    // The part sorts again (an issue closed and went down the list).
    expect(logic.holdOrder(['c', 'b', 'a'], ['a', 'b', 'c'])).toEqual(['a', 'b', 'c']);
    // A new card comes first; a card that went is not kept.
    expect(logic.holdOrder(['b', 'n', 'a'], ['a', 'b', 'c'])).toEqual(['n', 'a', 'b']);
  });

  it('keeps on the screen a card that leaves the open tab, and only that card', () => {
    const cards = [{ key: 'LAN-1', hidden: true }, { key: 'LAN-2', hidden: true }, { key: 'LAN-3', hidden: false }];
    expect(logic.holdStays(cards, new Set(['LAN-1', 'LAN-3']))).toEqual(['LAN-1']);
    expect(logic.holdStays(cards, new Set())).toEqual([]);
  });

  it('draws a box again around the card the person reads, before the details and typed words come back', () => {
    const redraw = between(html, 'function redraw(el, html) {', '\nfunction show(id, s)');
    const before = redraw.indexOf('holdBefore(el)'), set = redraw.indexOf('el.innerHTML = html'), after = redraw.indexOf('holdAfter(el, seen)'), restore = redraw.indexOf('keepBack(el, kept)');
    expect(before).toBeGreaterThan(0);
    expect(set).toBeGreaterThan(before);
    expect(after).toBeGreaterThan(set);
    expect(restore).toBeGreaterThan(after);
    expect(html).toContain(HOLD_SCRIPT);
    expect(html).toContain(HOLD_CSS);
  });

  it('knows a card\'s Details by the card, not by its place in the list, and through a new count in its words', () => {
    // Before, Details was "the first Details on the page": a card that came first opened, and the one the person read closed.
    const was = logic.keepNamed([['LAN-1', 'Details'], ['LAN-2', 'Details'], ['LAN-2', 'Show 1 earlier step']], ([c, w]) => logic.keepName(c!, w!)).map(([k]) => k);
    const now = logic.keepNamed([['LAN-9', 'Details'], ['LAN-2', 'Details'], ['LAN-2', 'Show 12 earlier steps'], ['LAN-1', 'Details']], ([c, w]) => logic.keepName(c!, w!)).map(([k]) => k);
    expect(now[1]).toBe(was[1]);
    expect(now[2]).toBe(was[2]);
    expect(now[3]).toBe(was[0]);
    expect(was).not.toContain(now[0]);
    // Two parts with the same words in one card stay two.
    expect(logic.keepNamed(['a', 'a'], (x) => x).map(([k]) => k)).toEqual(['a#1', 'a#2']);
  });

  it('keeps what is open in a card in a window over a timeline, when the page behind it is drawn again', () => {
    for (const [script, from] of [[IL_SCRIPT, 'function ilCardAgain() {'], [LN_SCRIPT, 'function lnCardAgain(key) {']] as const) {
      const again = between(script, from, "document.addEventListener('click'");
      // The new card takes back what was open before the window gets its place: a closed card is too short for it.
      const back = again.indexOf(', kept);');
      expect(again).toMatch(/kept = keepOf\(/);
      expect(back).toBeGreaterThan(again.indexOf('kept = keepOf('));
      expect(again.indexOf('d.scrollTop = top')).toBeGreaterThan(back);
    }
  });

  it('holds the anchor after every change to the page, and lets go for the person and for the page\'s own scroll', () => {
    // The browser's own anchor lets go when a box is drawn again; the page holds its own.
    expect(HOLD_CSS).toContain('html { overflow-anchor: none; }');
    expect(HOLD_SCRIPT).toContain('new MutationObserver(hold).observe(main');
    expect(HOLD_SCRIPT).toContain('new ResizeObserver(hold).observe(main)');
    expect(HOLD_SCRIPT).toContain("for (const t of ['pointerdown', 'keydown']) document.addEventListener(t, holdFree, true);");
    // A new page starts at its top in the part's order; a link to a card scrolls to it.
    expect(between(START_SCRIPT, 'function route() {', 'const v = view();')).toContain('holdRoute();');
    expect(between(CARD_SCRIPT, 'function focusCard() {', 'el.scrollIntoView(')).toContain('holdFree();');
    // A tab the person chooses shows each card as its tab says.
    expect(ISSUE_SCRIPT).toContain('holdLetGo(box);');
  });
});

describe('a window over the page holds the page still (pageBase.ts)', () => {
  const html = async () => page({ supabaseUrl: 'https://x.supabase.co', anonKey: 'k' }, 'n').text();

  it('stops the page behind a modal window from scrolling, and keeps the room of its scroll bar', async () => {
    const h = await html();
    expect(h).toContain('html:has(dialog:modal) { overflow: hidden; scrollbar-gutter: stable; }');
    expect(h).toContain('dialog { overscroll-behavior: contain; }');
  });

  it('keeps a scroll at the end of a side panel or a box in that panel or box', async () => {
    expect(await html()).toMatch(/#detail, #mine-panel, \.rl-pop, \.rmedit \{ overscroll-behavior: contain; \}/);
  });
});
