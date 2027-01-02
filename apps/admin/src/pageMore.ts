/**
 * A long list that a person opens scrolls in its own box, so the page keeps its length and what is under the list stays
 * near (docs/decisions/2027-01-01-an-opened-list-scrolls-in-its-own-box.md). Two ways in, one look:
 *
 * - A list with its first rows on the page and the rest behind a button ("40 more", "Show all 60 rows"): moreBox around
 *   the rows, data-rest on each row that waits, and moreButton right after the box. Open, the whole list is the box and
 *   the button says "Show fewer". What is open stays open over a refresh, by the list's key.
 * - A list that is all under one tap (a details), and the list of the Issues page, which a filter makes long: openList
 *   around it.
 *
 * Plain JavaScript inside page.ts's script. pageHold.ts keeps the row the person reads still inside a box too.
 */
export const MORE_CSS = String.raw`
.lbox { max-height: min(560px, 65vh); overflow: auto; }
.lbox::-webkit-scrollbar { width: 12px; height: 12px; } .lbox::-webkit-scrollbar-thumb { background: var(--grey); border: 3px solid transparent; border-radius: 6px; background-clip: padding-box; }
/* What was long before the tap (20 rows, 12 tiles) does not get shorter by it. */
.scroll.lbox, .uptiles.lbox, .itrows.lbox { max-height: 80vh; }
.lbox :focus-visible { outline-offset: -2px; }
.lbox thead th { position: sticky; top: 0; z-index: 1; background: var(--card); border-bottom: 0; box-shadow: inset 0 -1px var(--line); }
/* The panel at the side scrolls as a whole already. */
#detail .lbox { max-height: none; }
button.morerows { margin-top: 10px; min-height: 40px; }
@media (max-width: 760px) { button.morerows { min-height: 48px; } }
`;

/** What draws a list; page.ts's table and every part's lists use it, and the tests run it. */
export const MORE_LOGIC = String.raw`
/** The lists that are open, by their key. */
const MORE_OPEN = new Set();
/** The start of the box around a list's rows. */
const moreBox = (key, cls) => '<div class="' + cls + (MORE_OPEN.has(key) ? ' lbox' : '') + '">';
/** On each row, or around the rows, that wait behind the button. */
const moreRest = (key) => ' data-rest' + (MORE_OPEN.has(key) ? '' : ' hidden');
/** The button, right after the box: words while the list is short. */
const moreButton = (key, words, cls) => '<button type="button" class="' + cls + '" data-more-rows="' + esc(key) + '" data-more-words="' + esc(words) + '" aria-expanded="' + MORE_OPEN.has(key) + '">' + esc(MORE_OPEN.has(key) ? 'Show fewer' : words) + '</button>';
/** A list that is all under one tap. */
const openList = (html, cls) => '<div class="lbox' + (cls ? ' ' + cls : '') + '">' + html + '</div>';
`;

export const MORE_SCRIPT = String.raw`
// ---- a long list that a person opens scrolls in its own box (pageMore.ts) ----
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-more-rows]');
  if (!b) return;
  const key = b.dataset.moreRows, box = b.previousElementSibling, open = !MORE_OPEN.has(key);
  if (open) MORE_OPEN.add(key); else MORE_OPEN.delete(key);
  b.textContent = open ? 'Show fewer' : b.dataset.moreWords;
  b.setAttribute('aria-expanded', String(open));
  if (!box) return;
  box.classList.toggle('lbox', open);
  for (const x of box.querySelectorAll('[data-rest]')) x.hidden = !open;
});
`;
