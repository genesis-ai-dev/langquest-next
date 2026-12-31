/**
 * The picture on every issue's card: what a person sees today, beside what they see with the fix (docs/card-words.md
 * "The picture on a card"; docs/decisions/2026-12-31-each-issue-card-has-a-picture.md). Caleb Koster, 2026-12-31, on
 * a page that showed 24 fixes this way: "this artifact and its illustrations are amazing and should be employed in the
 * issue cards on the dashboard".
 *
 * A picture is data: one sentence and two scenes of small pieces (a phone, a computer, a box, a person, an arrow,
 * spoken words). scripts/card-picture.mjs holds the closed list of pieces and every limit; the job that draws
 * (.github/workflows/card-pictures.yml), the Worker that keeps it and the page's own read (sources/ops.ts) all check
 * against it. This file only turns a picture into HTML, with every text escaped: a piece it does not know draws nothing.
 *
 * Plain JavaScript inside page.ts's script (inside pageIssues.ts's ISSUE_LOGIC). scripts/card-pictures.mjs draws a
 * picture to an image with the same code, so what the second Claude looks at is what a person sees. The page's
 * security rule blocks style attributes: a size that differs (a bar, a sound wave) is an attribute of an svg.
 */

/** The picture's look. It has its own colours, so the scenes look the same on every page, light and dark. */
export const PICTURE_CSS = String.raw`
.dw { container-type: inline-size; min-width: 0; --dwink:#1d1535; --dwsoft:#5b5275; --dwbrand:#6b46c9; --dwnow:#ffe0d8; --dwfix:#e4dcff; --dwdev:#fff; --dwedge:#2b2050; --dwman:#2b2050; --dwline:#d8cfee; --dwrow:#f3effc; --dwfill:#e9e3f7; --dwbad:#c22d18; --dwbadbg:#ffeae5; --dwwarn:#8a5300; --dwwarnbg:#fff1d8; --dwon:#fff; }
@media (prefers-color-scheme: dark) { .dw { --dwink:#f3effc; --dwsoft:#b9afd6; --dwbrand:#a98bff; --dwnow:#4b2430; --dwfix:#33246b; --dwdev:#221a3f; --dwedge:#8d7bc9; --dwman:#cbbcff; --dwline:#4a3d78; --dwrow:#33285e; --dwfill:#43366f; --dwbad:#ff9a86; --dwbadbg:#55242b; --dwwarn:#ffc774; --dwwarnbg:#4a3614; --dwon:#1a1330; } }
.dw p.dw-say { margin: 0 0 12px; font-size: 16px; line-height: 1.45; color: var(--ink); max-width: 70ch; text-wrap: balance; }
.dw-pair { display: grid; grid-template: auto 1fr auto / minmax(0, 1fr) minmax(0, 1fr); border-radius: 16px; overflow: hidden; color: var(--dwink); }
.dw-pair figure { margin: 0; padding: 14px 16px 16px; min-width: 0; display: grid; grid-row: span 3; grid-template-rows: subgrid; row-gap: 14px; background: var(--dwnow); }
.dw-pair figure.dw-fix { background: var(--dwfix); }
.dw-pair figure > b { font-size: 15px; font-weight: 700; }
.dw-pair figcaption { font-size: 15px; font-weight: 600; line-height: 1.4; text-wrap: pretty; }
.dw-scene { min-width: 0; display: flex; align-items: center; justify-content: center; gap: 8px; min-height: 200px; padding-top: 6px; font-size: 14px; line-height: 1.25; font-weight: 600; overflow-wrap: anywhere; }
.dw-scene svg { fill: currentColor; display: block; }
.dw-in { flex: 0 1 158px; min-width: 0; } .dw-in.dw-who { flex-basis: 110px; } .dw-in.dw-talk { flex-basis: 140px; } .dw-in.dw-ar { flex: 0 0 62px; min-width: min-content; }
.dw-ph, .dw-pc, .dw-box { position: relative; background: var(--dwdev); }
.dw-ph { min-height: 176px; border: 3px solid var(--dwedge); border-radius: 22px; padding: 22px 9px 10px; }
.dw-ph::before { content: ""; position: absolute; top: 8px; left: calc(50% - 18px); width: 36px; height: 5px; border-radius: 3px; background: var(--dwedge); }
.dw-pc, .dw-box { border: 2px solid var(--dwline); border-radius: 12px; padding: 12px 10px; }
.dw-pc { min-height: 110px; border-color: var(--dwedge); border-top-width: 14px; } .dw-box { text-align: center; }
.dw-t { display: block; margin: 0 0 6px; font-weight: 700; }
.dw-row { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin: 6px 0; padding: 8px 9px; border-radius: 10px; background: var(--dwrow); }
.dw-box .dw-row, .dw-box .dw-wave { justify-content: center; }
.dw-scene small { display: block; font-size: 13px; font-weight: 400; color: var(--dwsoft); }
.dw-row.bad { background: var(--dwbadbg); color: var(--dwbad); } .dw-row.warn { background: var(--dwwarnbg); color: var(--dwwarn); } .dw-row.bad small, .dw-row.warn small { color: inherit; }
.dw-row.gone { background: none; border: 2px dashed var(--dwline); color: var(--dwsoft); } .dw-row.focus { outline: 3px solid #ff7a1a; outline-offset: 2px; }
.dw-btn { margin: 8px 0; padding: 8px; border-radius: 99px; border: 2px solid var(--dwbrand); color: var(--dwbrand); text-align: center; font-weight: 700; }
.dw-btn.on { background: var(--dwbrand); color: var(--dwon); } .dw-btn.red { border-color: var(--dwbad); color: var(--dwbad); }
.dw-note { margin: 5px 0; font-weight: 400; } .dw-note.bad { color: var(--dwbad); font-weight: 600; }
.dw-ask { margin: 8px 0; padding: 10px; border-radius: 12px; border: 2px solid var(--dwbrand); font-weight: 700; }
.dw-code { margin: 8px 0; padding: 10px 4px; border-radius: 12px; background: var(--dwbrand); color: var(--dwon); text-align: center; font-size: 21px; font-weight: 700; letter-spacing: .06em; }
.dw-wave { display: flex; align-items: center; gap: 6px; margin: 8px 0; color: var(--dwbrand); } .dw-wave > svg { flex: 0 1 67px; min-width: 0; height: 16px; opacity: .6; }
.dw-play { flex: none; display: grid; place-items: center; width: 30px; height: 30px; border-radius: 50%; background: var(--dwbrand); color: var(--dwon); } .dw-play svg { width: 18px; height: 18px; }
.dw-play.film { width: 52px; height: 52px; margin: 10px auto; } .dw-play.film svg { width: 28px; height: 28px; }
.dw-mic { display: grid; place-items: center; width: 60px; height: 60px; margin: 14px auto 8px; border-radius: 50%; background: #d63b40; color: #fff; } .dw-mic svg { width: 30px; height: 30px; } .dw-mic.off { background: #7d7395; }
.dw-bar { width: 100%; height: 16px; margin: 3px 0 6px; border-radius: 8px; background: var(--dwfill); color: var(--dwbrand); } .dw-bar.bad { color: var(--dwbad); } .dw-bar.warn { color: var(--dwwarn); }
.dw-lines { width: 100%; height: 76px; margin: 6px 0; color: var(--dwbad); } .dw-lines.one { color: var(--dwfill); } .dw-lines .hit { fill: var(--dwbrand); }
.dw-mark { flex: none; display: inline-grid; place-items: center; width: 22px; height: 22px; border-radius: 50%; color: #fff; background: #0a7a54; } .dw-mark.no { background: #c22d18; } .dw-mark svg { width: 15px; height: 15px; }
.dw-in > * > .dw-mark { position: absolute; right: -8px; top: -12px; width: 30px; height: 30px; } .dw-in > * > .dw-mark svg { width: 19px; height: 19px; }
.dw-who { text-align: center; } .dw-man { position: relative; color: var(--dwman); } .dw-man > svg { width: 60px; margin: 0 auto 4px; } .dw-in > .dw-man > .dw-mark { right: calc(50% - 44px); top: -4px; } .dw-who .dw-wave { justify-content: center; }
.dw-arrow { overflow-wrap: break-word; text-align: center; font-size: 13px; line-height: 1.2; color: var(--dwsoft); } .dw-arrow svg { width: 44px; max-width: 100%; margin: 4px auto 0; }
.dw-arrow.back svg { transform: scaleX(-1); } .dw-arrow.heavy svg { width: 58px; color: var(--dwbad); } .dw-arrow.slow { color: var(--dwwarn); }
.dw-arrow.cut svg > path { opacity: .4; } .dw-arrow .x { color: var(--dwbad); }
.dw-says { padding: 11px; border: 2px solid var(--dwline); border-radius: 14px 14px 14px 2px; background: var(--dwdev); line-height: 1.35; }
@container (max-width: 680px) { .dw-pair { grid-template: none / minmax(0, 1fr); } .dw-scene { min-height: 0; gap: 6px; hyphens: auto; hyphenate-limit-chars: 10 4 4; } .dw-pair figure { padding-inline: 12px; } .dw-in.dw-ar { flex-basis: 48px; } }
@container (max-width: 380px) { .dw-pair figure { padding-inline: 9px; } .dw-scene { gap: 5px; font-size: 13px; } .dw-scene small { font-size: 12px; } .dw-ph, .dw-pc, .dw-box { padding-inline: 6px; } .dw-row { padding-inline: 7px; } .dw-wave { gap: 4px; } .dw-says { padding: 8px; } .dw-arrow { font-size: 12px; } .dw-code { font-size: 18px; } }
`;

/** Pure: a picture as HTML. Uses the page's esc. The tests and scripts/card-pictures.mjs run the same code. */
export const PICTURE_LOGIC = String.raw`
const dwSvg = (box, inside, cls) => '<svg' + (cls ? ' class="' + cls + '"' : '') + ' viewBox="0 0 ' + box + '" preserveAspectRatio="none" focusable="false">' + inside + '</svg>';
const dwLine = (d, width) => '<path d="' + d + '" fill="none" stroke="currentColor" stroke-width="' + width + '" stroke-linecap="round" stroke-linejoin="round"/>';
const DW_PLAY = dwSvg('24 24', '<path d="M8 5l11 7-11 7z"/>');
const DW_MARKS = { ok: dwLine('M5 12.5l4.5 4.5L19 7.5', 3), no: dwLine('M6 6l12 12M18 6L6 18', 3) };
/** One of a piece's own looks, never a word from the picture itself: '' for a look the list does not have. */
const dwLook = (thing, looks) => (looks.includes(thing.look) ? ' ' + thing.look : '');
const dwMark = (thing) => (thing.mark === 'ok' || thing.mark === 'no' ? '<span class="dw-mark ' + thing.mark + '">' + dwSvg('24 24', DW_MARKS[thing.mark]) + '</span>' : '');
const dwSmall = (thing) => (thing.small ? '<small>' + esc(thing.small) + '</small>' : '');
const DW_WAVE = dwSvg('67 16', [5, 9, 14, 8, 12, 16, 9, 6, 13, 7].map((h, i) => '<rect x="' + i * 7 + '" y="' + (16 - h) / 2 + '" width="4" height="' + h + '" rx="2"/>').join(''));
/** What stands inside a phone, a computer or a box (scripts/card-picture.mjs PARTS). */
const DW_PARTS = {
  row: (p) => '<div class="dw-row' + dwLook(p, ['bad', 'warn', 'gone', 'focus']) + '"><span>' + esc(p.text) + dwSmall(p) + '</span>' + dwMark(p) + '</div>',
  button: (p) => '<div class="dw-btn' + dwLook(p, ['on', 'red']) + '">' + esc(p.text) + '</div>',
  note: (p) => '<div class="dw-note' + dwLook(p, ['bad']) + '">' + esc(p.text) + '</div>',
  question: (p) => '<div class="dw-ask">' + esc(p.text) + dwSmall(p) + '</div>',
  code: (p) => '<div class="dw-code">' + esc(p.text) + '</div>',
  sound: () => '<div class="dw-wave"><span class="dw-play">' + DW_PLAY + '</span>' + DW_WAVE + '</div>',
  film: () => '<div class="dw-play film">' + DW_PLAY + '</div>',
  mic: (p) => '<div class="dw-mic' + dwLook(p, ['off']) + '">' + dwSvg('24 24', '<rect x="9" y="3" width="6" height="11" rx="3"/>' + dwLine('M6 11a6 6 0 0012 0M12 17v4', 2)) + '</div>',
  lines: (p) => dwSvg('100 76', [0, 1, 2, 3, 4].map((i) => '<rect' + (p.look === 'one' && i === 2 ? ' class="hit"' : '') + ' x="0" y="' + i * 16 + '" width="100" height="12" rx="3"/>').join(''), 'dw-lines' + dwLook(p, ['one'])),
  bar: (p) => dwSvg('100 16', '<rect width="' + Math.max(0, Math.min(100, Number(p.full) || 0)) + '" height="16"/>', 'dw-bar' + dwLook(p, ['bad', 'warn']))
};
const dwOf = (list, thing) => (thing && Object.prototype.hasOwnProperty.call(list, thing.kind) ? list[thing.kind](thing) : '');
const dwParts = (thing) => (Array.isArray(thing.parts) ? thing.parts : []).map((p) => dwOf(DW_PARTS, p)).join('');
const dwCase = (cls) => (p) => '<div class="dw-in"><div class="' + cls + '"><span class="dw-t">' + esc(p.text) + '</span>' + dwParts(p) + dwMark(p) + '</div></div>';
/** The pieces of a scene (scripts/card-picture.mjs PIECES). */
const DW_PIECES = {
  phone: dwCase('dw-ph'), computer: dwCase('dw-pc'), box: dwCase('dw-box'),
  person: (p) => '<div class="dw-in dw-who"><div class="dw-man">' + dwSvg('64 72', '<circle cx="32" cy="20" r="13"/><path d="M8 70c0-18 10-29 24-29s24 11 24 29z"/>') + '<span>' + esc(p.text) + '</span>' + dwMark(p) + '</div>' + dwParts(p) + '</div>',
  arrow: (p) => '<div class="dw-in dw-ar"><div class="dw-arrow' + dwLook(p, ['cut', 'back', 'heavy', 'slow']) + '">' + esc(p.text || '') + dwSvg('40 16', dwLine('M1 8h34M28 2l7 6-7 6', 2.5) + (p.look === 'cut' ? '<g class="x">' + dwLine('M13 2l12 12M25 2L13 14', 3) + '</g>' : '')) + '</div></div>',
  speech: (p) => '<div class="dw-in dw-talk"><div class="dw-says">' + esc('“' + String(p.text || '').replace(/^["“”]+|["“”]+$/g, '') + '”') + '</div></div>'
};
/** A picture's two names: what is true now, and what the second scene is. */
const PICTURE_LABELS = { now: 'Today', before: 'Before', fix: 'With the fix', none: 'What should happen' };
/**
 * A picture: its sentence, then the two scenes side by side (one under the other on a narrow card). The sentence and
 * the two captions are text for everybody; the drawing says the same, so a screen reader passes over it. labels: the
 * names of the two sides. '' for no picture.
 */
function pictureHtml(picture, labels) {
  if (!picture || !picture.now || !picture.fix) return '';
  const side = (cls, label, s) => '<figure class="' + cls + '"><b>' + esc(label) + '</b><div class="dw-scene" aria-hidden="true">' + (s.scene || []).map((p) => dwOf(DW_PIECES, p)).join('') + '</div><figcaption>' + esc(s.caption) + '</figcaption></figure>';
  return '<div class="dw"><p class="dw-say">' + esc(picture.say) + '</p><div class="dw-pair">' + side('dw-now', labels[0], picture.now) + side('dw-fix', labels[1], picture.fix) + '</div></div>';
}
/**
 * The picture of an issue for its card's face, from the User issues part's answer, which has one only while the card's
 * words are the ones it was drawn from (diag.ops_issue_pictures). o.fixed: a fix is written, so the second scene is
 * what the person gets, and not only what should happen. o.over: the page knows that the problem is over (it does not
 * show now, or a new film ended it). Then, and when the issue is closed, the first scene is not today any more.
 */
function issuePicture(issue, o) {
  const d = issue && typeof userIssuesData === 'function' ? userIssuesData() : null;
  const got = d && d.pictures && Object.prototype.hasOwnProperty.call(d.pictures, issue) ? d.pictures[issue] : null;
  return got ? pictureHtml(got.picture, [o.over || !got.open ? PICTURE_LABELS.before : PICTURE_LABELS.now, o.fixed ? PICTURE_LABELS.fix : PICTURE_LABELS.none]) : '';
}
`;
