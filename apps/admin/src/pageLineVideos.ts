/**
 * The Tutorial videos page's timeline (pageLine.ts; docs/decisions/2026-12-15-timelines-on-research-videos-and-uploads.md),
 * its Timeline tab: each change asked of a video (a suggestion from a held or failed film, a comment or a screen
 * change, or an admin's instruction) is one bar, from when it was asked to the film that has it. The moments come
 * from the server (sources/videoLine.ts). A tap on a bar opens, in a window over the page, the change's cards that
 * wait on someone (with their buttons, as on Waits on you and Automatic) and what happened to it.
 */

/** The colours of the states. Each class is a spec's colour (lnc-), and its variable gives the strip its colour. */
export const VL_CSS = String.raw`
.ln-box.ln-vid { --lnc-vl-you: #E8A317; --lnc-vl-claude: #5A43D4; --lnc-vl-test: #6E8FE8; --lnc-vl-film: #1D5FD6; --lnc-vl-app: #A48BF0; }
@media (prefers-color-scheme: dark) { .ln-box.ln-vid { --lnc-vl-you: #C98B0E; --lnc-vl-claude: #8C74F0; --lnc-vl-test: #4D6FC9; --lnc-vl-film: #3987E5; --lnc-vl-app: #6E58C9; } }
.lnc-vl-you { background: var(--lnc-vl-you); color: #1d1f24; }
.lnc-vl-claude { background: var(--lnc-vl-claude); }
.lnc-vl-test { background: repeating-linear-gradient(135deg, var(--lnc-vl-test) 0 4px, transparent 4px 7px); color: #1d1f24; }
.lnc-vl-film { background: var(--lnc-vl-film); }
.lnc-vl-app { background: repeating-linear-gradient(135deg, var(--lnc-vl-app) 0 4px, transparent 4px 7px); color: #1d1f24; }
.vl-what { list-style: none; margin: 8px 0 0; padding: 0; }
.vl-what li { display: grid; grid-template-columns: 150px 1fr; gap: 12px; padding: 7px 0; border-top: 1px solid var(--line); font-size: 14px; }
.vl-what li small { color: var(--muted); }
`;

/** Pure: the words of each state and end. */
export const VL_LOGIC = String.raw`
const VL_STATES = { you: 'Waits on you', claude: 'Claude writes the change', test: 'Test film and checks, then it merges itself', film: 'Merged: waits for the next film', app: 'Claude fixes the app' };
const VL_ENDS = { filmed: ['✓', 'Filmed again'], unneeded: ['✓', 'No change needed'], rejected: ['×', 'Rejected', true], closed: ['×', 'Closed with no merge', true], linear: ['L', 'Sent to Linear as an app issue', true] };
/** A change's bar (pageLine.ts lnParts) from its moments (sources/videoLine.ts). */
const vlLife = (c, now) => lnParts((c.moments || []).map((m) => ({ t: Date.parse(m.at), st: m.st })), Object.keys(VL_ENDS), now);
`;

/** Uses pageOpsVideos.ts VIDEOS and cardId, pageVideos.ts withSends, pageIssues.ts adminCard, and page.ts's esc, when and languageName. */
export const VL_SCRIPT = String.raw`
// ---- the Tutorial videos page's timeline (pageLineVideos.ts) ----
/** The window's card: the change's own cards that wait on someone, then what happened to it, as on its bar. */
function vlCard(id) {
  if (!VIDEOS) return null;
  const d = withSends(VIDEOS);
  const c = (d.line || []).find((x) => x.id === id);
  if (!c) return null;
  const cards = d.admin.filter((a) => a.sid === id).map(adminCard).join('');
  const said = (st) => VL_STATES[st] || (VL_ENDS[st] || [0, st])[1];
  return (cards ? '<div class="icards vq">' + cards + '</div>' : '') +
    '<article class="icard"><header class="ihead"><div class="ihl"><p class="itags"><span class="tag">' + esc(languageName(c.language)) + '</span></p>' +
    '<h4>' + esc(c.video) + '</h4><p class="imeta">' + esc(c.change) + '</p></div></header>' +
    '<ul class="vl-what">' + (c.moments || []).map((m, i) => '<li><small>' + when(m.at) + '</small><span>' + (i === 0 ? 'Asked. ' : '') + esc(said(m.st)) + '</span></li>').join('') + '</ul></article>';
}
lnSpec({
  key: 'videos', cls: 'ln-vid', list: 'Timeline', aria: 'Tutorial videos',
  states: Object.fromEntries(Object.keys(VL_STATES).map((k) => [k, [VL_STATES[k], 'lnc-vl-' + k]])),
  legend: Object.keys(VL_STATES), ends: VL_ENDS,
  say: 'Tap a change to open its card.', gap: 8,
  items() {
    if (!VIDEOS) return 'Reading the videos…';
    if (!VIDEOS.line) return 'The server has not sent the changes yet. They come with the next update of the dashboard.';
    const now = Date.now();
    return VIDEOS.line.map((c) => ({ id: c.id, tag: languageName(c.language), title: c.video + ': ' + String(c.change).split('\n')[0], ...vlLife(c, now) }));
  },
  open: vlCard, again: vlCard,
  redraw() {}
});
/** From pageVideos.ts videoPart: the frame of the Timeline tab. */
function videoLine() {
  lnLater('videos');
  return lnFrame('videos');
}
`;
