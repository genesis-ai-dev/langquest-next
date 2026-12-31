/**
 * One card format for what a person answers (docs/decisions/2026-11-18-ops-dashboard-menu-and-overview.md,
 * amended): a user issue on the User issues page, and a question about a
 * tutorial video on the Tutorial videos page. A card has, left to right: its
 * pictures (when it has them), its title with Context, Issue and Solution
 * lines, and at the right who acts next, its steps as dots, the talk with
 * Claude (the admin's words, then Claude's answer) and the box to tell Claude
 * what to do. Each word and dot comes from what a part answered: a card never
 * shows a step that nothing recorded. Plain JavaScript inside page.ts's
 * script, like pageStart.ts; everything shown is escaped.
 */

import { FLOW_LIMITS } from '../../../server/flow';
import { PICTURE_LOGIC } from './pageCardPicture';
import { FACE_CSS, FACE_LOGIC } from './pageFace';
import { TRACK_LOGIC, TRACK_SCRIPT } from './pageTrack';

/** The cards' look, inside page.ts's style element; the face's look (pageFace.ts) after it. */
export const ISSUE_CSS = String.raw`
.itabs { display: flex; flex-wrap: wrap; gap: 4px; padding: 4px; margin: 12px 0; background: var(--soft); border-radius: 12px; width: fit-content; max-width: 100%; }
.itabs button { min-height: 40px; padding: 0 12px; border: 0; border-radius: 9px; background: none; color: var(--ink2); font-weight: 500; font-size: 13.5px; display: inline-flex; gap: 8px; align-items: center; }
.itabs button[aria-pressed="true"] { background: var(--raised); color: var(--ink); font-weight: 600; box-shadow: 0 1px 2px rgb(0 0 0 / .1); }
.itabs .count { font-size: 11.5px; font-weight: 600; padding: 1px 7px; border-radius: 999px; background: var(--line); color: var(--ink); font-variant-numeric: tabular-nums; }
.itabs button[aria-pressed="true"] .count { background: var(--ink); color: var(--card); }
.icards, #il-dlgcard, #ln-dlgcard { container-type: inline-size; }
.icard { display: grid; gap: 16px; padding: 20px 22px; margin: 14px 0; background: var(--raised); border: 1px solid var(--line); border-radius: 16px; box-shadow: 0 1px 2px rgb(0 0 0 / .04), 0 4px 16px rgb(0 0 0 / .03); }
.icard[hidden] { display: none; }
.ihead { display: flex; gap: 12px 20px; align-items: flex-start; justify-content: space-between; }
.ihl { min-width: 0; }
.iprog { padding: 12px 14px 10px; background: var(--bg); border-radius: 12px; }
.igrid { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr); gap: 20px 28px; align-items: start; }
.imain { min-width: 0; display: grid; gap: 14px; align-content: start; }
.italk { border-top: 1px solid var(--line); padding-top: 14px; display: grid; gap: 10px; }
.italk > h5, .iside > h5 { margin: 0; font-size: 11px; font-weight: 600; letter-spacing: .09em; text-transform: uppercase; color: var(--muted); }
.ipics { min-width: 0; } .ipics .vpics { margin: 0; } .ipics .vpic, .ipics .vpic.zoom { max-width: 100%; }
.ipics > p { margin: 0 0 6px; } .ipics > img { display: block; max-width: 100%; margin: 0 0 10px; border: 1px solid var(--line); border-radius: 8px; cursor: pointer; }
.idiagram { list-style: none; margin: 0; padding: 0; display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 26px; }
.idiagram li { position: relative; padding: 10px 12px; border: 1px solid var(--line); border-radius: 12px; background: var(--card); font-size: 13px; line-height: 1.4; }
.idiagram li:not(:last-child)::after { content: "→"; position: absolute; right: -21px; top: 50%; transform: translateY(-50%); color: var(--muted); font-size: 16px; line-height: 20px; }
.idiagram li b { display: block; font-size: 10.5px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); margin: 0 0 3px; }
.idiagram li.wrong { border: 2px solid var(--red); background: var(--redbg); } .idiagram li.wrong b { color: var(--red); }
.ipics figure { margin: 0 0 10px; } .ipics figcaption { font-size: 12px; font-weight: 600; color: var(--ink2); margin: 0 0 4px; }
.ipics figure img { display: block; width: 100%; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); min-height: 60px; }
.iresearch { margin-top: 28px; } .iresearch h3 { margin: 0 0 4px; }
ul.lsn { list-style: none; margin: 0 0 8px; padding: 0; } ul.lsn li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 12px; align-items: center; padding: 10px 0; border-top: 1px solid var(--line); }
ul.lsn li p { margin: 0; font-size: 14px; } ul.lsn li small { grid-column: 1; } ul.lsn li button { grid-row: 1 / span 2; grid-column: 2; min-height: 48px; }
.ifix p { margin: 0 0 6px; } .ifix b { font-weight: 600; } .ifix details { margin-top: 2px; } .ifix details[open] > summary { margin-bottom: 4px; }
.ifixpics { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 0 0 10px; }
.ifixpics figure { margin: 0; min-width: 0; } .ifixpics figcaption { font-size: 12px; font-weight: 600; color: var(--ink2); margin: 0 0 4px; }
.ifixpics img { display: block; width: 100%; border: 1px solid var(--line); border-radius: 8px; background: var(--bg); min-height: 60px; }
.ibody { min-width: 0; }
/* A card's picture at its left, as the prayer-robin console shows one: before and after the fix, or the diagram (fixPictures). */
.ishort { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 14px 24px; align-items: start; }
.ishort > .ipic { min-width: 0; max-width: 340px; }
.ishort > div { min-width: 0; }
.shots { display: flex; flex-wrap: nowrap; align-items: center; gap: 8px; }
.shots .arrow { color: var(--muted); font-size: 18px; }
.shotbox { position: relative; display: grid; place-items: center; height: 188px; min-width: 92px; max-width: 150px; padding: 0; border: 1px solid var(--line); border-radius: 10px; background: var(--soft); overflow: hidden; cursor: zoom-in; }
.shotbox img { display: block; height: 188px; width: auto; max-width: 100%; object-fit: contain; }
.shotbox img:not([src]) { width: 92px; }
.shotbox .cap { position: absolute; left: 6px; top: 6px; font-size: 11px; font-weight: 600; line-height: 1; padding: 4px 6px; border-radius: 6px; background: rgb(0 0 0 / .62); color: #fff; }
.shotbox:hover, .shotbox:focus-visible { border-color: var(--primary); }
.shotbox.none { width: 96px; border-style: dashed; background: transparent; padding: 30px 8px 8px; text-align: center; cursor: default; }
.shotbox.none .cap { background: var(--soft); color: var(--muted); }
.shotbox.none small { color: var(--muted); font-size: 12px; line-height: 1.35; }
.shotsays { margin: 0; display: grid; gap: 4px; justify-items: start; max-width: 150px; }
.shotsays figcaption { font-size: 12px; line-height: 1.35; }
.shotbox.none.big { width: auto; height: 240px; padding: 16px; }
.ishort > .ipic .idiagram { grid-auto-flow: row; gap: 22px; width: 260px; }
.ishort > .ipic .idiagram li:not(:last-child)::after { content: "↓"; right: auto; left: 50%; top: auto; bottom: -21px; transform: translateX(-50%); }
#shotsdlg { width: min(1040px, calc(100vw - 32px)); max-height: calc(100vh - 32px); border: 0; border-radius: 16px; padding: 16px 20px 20px; background: var(--raised); color: var(--ink); }
#shotsdlg::backdrop { background: rgb(0 0 0 / .5); }
#shotsdlg .bigtop { display: flex; justify-content: space-between; align-items: center; margin: 0 0 12px; }
#shotsdlg .bigtop button { min-height: 40px; min-width: 40px; font-size: 20px; border: 0; background: none; color: var(--ink); }
.bigshots { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; align-items: start; }
.bigshots.one { grid-template-columns: minmax(0, 480px); justify-content: center; }
.bigshot { margin: 0; display: grid; gap: 6px; }
.bigshot img { display: block; width: 100%; max-height: 72vh; object-fit: contain; border: 1px solid var(--line); border-radius: 10px; background: var(--soft); }
.bigshot figcaption { font-size: 13.5px; color: var(--ink2); }
@media (max-width: 640px) { .bigshots { grid-template-columns: 1fr; } }
dl.three { display: grid; grid-template-columns: 76px minmax(0, 1fr); gap: 10px 14px; margin: 0; font-size: 15px; line-height: 1.45; }
dl.three dt { font-size: 11px; font-weight: 600; letter-spacing: .09em; text-transform: uppercase; color: var(--muted); padding-top: 3px; }
dl.three dd { margin: 0; min-width: 0; overflow-wrap: anywhere; } dl.three dd p { margin: 0; } dl.three dd small { display: block; font-size: 12.5px; margin-top: 2px; }
.ibar { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.ibar > a.button { display: inline-flex; align-items: center; text-decoration: none; font-size: 14px; min-height: 44px; }
.ibar a.button.dark { background: var(--ink); border-color: var(--ink); color: var(--card); }
.imore { flex-basis: 100%; } .imore > summary { cursor: pointer; min-height: 40px; display: inline-flex; align-items: center; font-size: 13.5px; color: var(--primary); font-weight: 600; }
.imore[open] > summary { margin-bottom: 8px; } .imore > div { display: grid; gap: 14px; } .imore h5.imh { margin: 0 0 3px; font-size: 11px; font-weight: 600; letter-spacing: .09em; text-transform: uppercase; color: var(--muted); } .imore p { margin: 0 0 4px; }
.ibar > .button + .imore { flex-basis: auto; } .ibar:has(.imore[open]) .imore { flex-basis: 100%; } .ibar > ul, .ibar > p { flex-basis: 100%; margin: 0; }
.itags { display: flex; flex-wrap: wrap; gap: 6px 8px; align-items: center; margin: 0 0 6px; font-size: 12px; color: var(--muted); }
.itags .tag { margin: 0; background: var(--soft); color: var(--ink2); } .itags .tag.bad { color: var(--red); background: var(--redbg); } .itags .tag.good { color: var(--green); background: var(--greenbg); }
.itags a.lin { font-weight: 600; color: var(--ink); text-decoration: none; letter-spacing: .02em; } .itags a.lin:hover, .itags a.lin:focus-visible { color: var(--primary); text-decoration: underline; }
.icard a.pr, dl.kv a { color: var(--primary); font-weight: 600; }
dl.kv dd > small { display: block; font-size: 12.5px; line-height: 1.45; margin-top: 2px; }
.icard h4 { font-size: 18px; font-weight: 600; line-height: 1.3; margin: 0; overflow-wrap: anywhere; letter-spacing: -.005em; }
.imeta { font-size: 13px; color: var(--muted); margin: 4px 0 0; }
dl.kv { display: grid; gap: 14px; margin: 0; font-size: 14px; line-height: 1.5; }
dl.kv > div { min-width: 0; }
dl.kv dt { font-size: 11px; font-weight: 600; letter-spacing: .09em; text-transform: uppercase; color: var(--muted); margin: 0 0 3px; }
dl.kv dd { margin: 0; min-width: 0; overflow-wrap: anywhere; } dl.kv dd p { margin: 0 0 4px; } dl.kv dd ul { margin: 4px 0 0; padding-inline-start: 18px; }
.iside { display: grid; gap: 12px; align-content: start; min-width: 0; padding: 14px 16px; border-radius: 12px; background: var(--card); border: 1px solid var(--line); }
.ipill { flex: none; font-size: 12px; font-weight: 600; padding: 4px 12px; border-radius: 999px; background: var(--soft); color: var(--ink2); white-space: nowrap; }
.ipill.you { background: var(--amberbg); color: var(--amber); } .ipill.claude { background: var(--soft); color: var(--primary); } .ipill.done { background: var(--greenbg); color: var(--green); }
ol.steps { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); list-style: none; margin: 0; padding: 0; }
ol.steps li { position: relative; padding-top: 20px; font-size: 12px; line-height: 1.3; color: var(--muted); text-align: center; overflow-wrap: anywhere; }
ol.steps li::before { content: ''; position: absolute; top: 6px; left: 0; right: 0; height: 2px; background: var(--line); }
ol.steps li:first-child::before { left: 50%; } ol.steps li:last-child::before { right: 50%; }
ol.steps li::after { content: ''; position: absolute; top: 0; left: 50%; transform: translateX(-50%); width: 14px; height: 14px; border-radius: 50%; background: var(--card); border: 2px solid var(--line); box-sizing: border-box; }
ol.steps li.done { color: var(--ink2); } ol.steps li.done::before { background: var(--green); } ol.steps li.done::after { background: var(--green); border-color: var(--green); }
ol.steps li.now { color: var(--ink); font-weight: 600; } ol.steps li.now::before { background: linear-gradient(to right, var(--green) 50%, var(--line) 50%); }
ol.steps li.now:first-child::before { background: var(--line); }
ol.steps li.now:last-child::before { background: var(--green); }
ol.steps li.now::after { background: var(--primary); border-color: var(--primary); box-shadow: 0 0 0 4px var(--soft); }
.istep { margin: 8px 0 0; font-size: 13px; color: var(--ink2); text-align: center; }
.iside a.button { display: flex; align-items: center; justify-content: center; gap: 6px; text-decoration: none; font-size: 14px; min-height: 44px; }
.iside a.button.dark { background: var(--ink); border-color: var(--ink); color: var(--card); }
.iside .ibtns { display: flex; flex-wrap: wrap; gap: 8px; margin: 0; }
.iside details > summary, .ifix details > summary { cursor: pointer; min-height: 40px; display: flex; align-items: center; font-size: 13px; color: var(--primary); font-weight: 600; }
.talk { display: grid; gap: 4px; }
.said.you, .said.claude { max-width: min(560px, 88%); margin: 0; padding: 10px 14px; border-radius: 16px; font-size: 14px; line-height: 1.45; white-space: pre-line; overflow-wrap: anywhere; }
.said.you { justify-self: end; background: var(--primary); color: #fff; border-end-end-radius: 4px; }
.said.claude { justify-self: start; background: var(--soft); color: var(--ink); border-end-start-radius: 4px; }
.said.claude { white-space: normal; display: grid; gap: 8px; }
.said.claude > * { margin: 0; } .said.claude strong { font-weight: 650; }
.said.claude ol, .said.claude ul { padding-inline-start: 22px; display: grid; gap: 6px; } .said.claude li::marker { color: var(--muted); font-weight: 600; }
.said code { font: 12.5px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; background: var(--bg); border: 1px solid var(--line); border-radius: 5px; padding: 1px 5px; overflow-wrap: anywhere; }
.said pre { position: relative; margin: 0; padding: 10px 64px 10px 12px; background: var(--bg); border: 1px solid var(--line); border-radius: 10px; white-space: pre-wrap; overflow-wrap: anywhere; }
.said pre code { background: none; border: 0; padding: 0; }
.said pre .copy { position: absolute; top: 6px; right: 6px; min-height: 30px; padding: 0 10px; font-size: 12px; border-radius: 7px; }
.talk small { font-size: 11.5px; color: var(--muted); margin-bottom: 6px; } .talk small.you { justify-self: end; }
.ioffer { justify-self: start; max-width: min(560px, 88%); display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px 12px; align-items: center; margin: 2px 0 4px; padding: 10px 12px 10px 14px; border: 1px dashed var(--primary); border-radius: 12px; font-size: 13.5px; line-height: 1.4; }
.ioffer p { margin: 0; color: var(--ink); } .ioffer button { min-height: 48px; padding: 0 16px; border-radius: 10px; }
.tell { display: grid; grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "t b" "s s"; gap: 6px 10px; align-items: end; }
.vproblem .ibar > .tell { flex-basis: 100%; }
.tell textarea { grid-area: t; min-height: 52px; background: var(--card); font-size: 14px; border-radius: 12px; resize: vertical; }
.tell small { grid-area: s; font-size: 12px; color: var(--muted); } .tell button { grid-area: b; min-height: 52px; padding: 0 18px; border-radius: 12px; }
.iside .tell, .iside details .tell { grid-template-columns: minmax(0, 1fr); grid-template-areas: "t" "s" "b"; } .iside .tell button { justify-self: start; min-height: 44px; }
/* A user issue's card folded to its line (foldCard): its title with the line under it, so about 20 fit on a screen; the line opens it. */
.icard.fold { padding: 0; gap: 0; margin: 3px 0; border-radius: 10px; box-shadow: none; }
.icard.fold.open { margin: 12px 0; border-radius: 16px; box-shadow: 0 1px 2px rgb(0 0 0 / .04), 0 4px 16px rgb(0 0 0 / .03); }
.icard.fold[data-held]::before { margin: 8px 16px 0; }
.icard h4.ifoldh { margin: 0; font-size: inherit; font-weight: inherit; letter-spacing: 0; }
.ifold { display: grid; grid-template-columns: 10px 5.4em minmax(0, 1fr) auto minmax(9.5em, auto); grid-template-areas: "c n t a p" "c n m a p"; gap: 0 14px; align-items: center; width: 100%; min-height: 40px; padding: 3px 16px; border: 0; border-radius: inherit; background: none; color: var(--ink); font-weight: 400; text-align: start; }
.fold.open .ifold { border-radius: 16px 16px 0 0; padding: 18px 22px 8px; }
.ifold.nonum { grid-template-columns: 10px minmax(0, 1fr) auto minmax(9.5em, auto); grid-template-areas: "c t a p" "c m a p"; }
.ifold:hover { background: var(--soft); }
.ifold:focus-visible { outline: 2px solid var(--primary); outline-offset: -2px; }
.ichev { grid-area: c; width: 7px; height: 7px; border-right: 2px solid var(--muted); border-bottom: 2px solid var(--muted); transform: rotate(-45deg); transition: transform .15s; }
.fold.open .ichev { transform: rotate(45deg); }
.inum { grid-area: n; font-size: 13px; font-weight: 600; color: var(--ink2); font-variant-numeric: tabular-nums; letter-spacing: .02em; white-space: nowrap; }
.ititle { grid-area: t; align-self: end; min-width: 0; font-size: 14px; font-weight: 600; line-height: 1.3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ifold .imeta { grid-area: m; align-self: start; min-width: 0; margin: 0; font-size: 12px; line-height: 1.35; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fold.open .ititle, .fold.open .ifold .imeta { white-space: normal; overflow-wrap: anywhere; }
.ifold .ipill { grid-area: p; justify-self: start; padding: 2px 10px; }
.ifold .tag.iarea { grid-area: a; margin: 0; padding: 2px 10px; background: var(--soft); color: var(--ink2); white-space: nowrap; }
.ifoldbody { display: grid; gap: 16px; padding: 6px 22px 20px; }
.ifoldbody[hidden] { display: none; }
.ifoldtop .itags { margin: 0; }
@media (prefers-reduced-motion: reduce) { .ichev { transition: none; } }
@container (max-width: 640px) {
  .ifold { grid-template-columns: 10px max-content minmax(0, 1fr) fit-content(8.5em); grid-template-areas: "c n a p" ". t t t" ". m m m"; gap: 2px 8px; padding: 8px 14px; }
  .ifold.nonum { grid-template-columns: 10px minmax(0, 1fr) auto; grid-template-areas: "c t p" ". m a"; }
  .ititle, .ifold .imeta { white-space: normal; }
  /* A long state ("Merges when checks pass") takes two lines, so the card is never wider than the phone. */
  .ifold .ipill { white-space: normal; border-radius: 14px; } .ifold .tag.iarea { justify-self: end; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
  .ifoldbody { padding: 6px 14px 16px; }
  .fold.open .ifold { padding: 16px 14px 8px; }
}
@container (max-width: 760px) {
  .igrid { grid-template-columns: minmax(0, 1fr); }
  .ishort { grid-template-columns: minmax(0, 1fr); }
  .idiagram { grid-auto-flow: row; gap: 22px; }
  .idiagram li:not(:last-child)::after { content: "↓"; right: auto; left: 50%; top: auto; bottom: -21px; transform: translateX(-50%); }
  .tell { grid-template-columns: minmax(0, 1fr); grid-template-areas: "t" "s" "b"; } .tell button { justify-self: start; }
  .ihead { flex-direction: column; }
}
${FACE_CSS}
`;

/** Pure: apps/admin/test/issues.test.ts runs these with new Function. */
export const ISSUE_LOGIC = String.raw`${FACE_LOGIC}
${PICTURE_LOGIC}
${TRACK_LOGIC}
/**
 * Where the watch found a user issue, from the family of its first key (scripts/watch-model.mjs FAMILIES).
 * A person who sent it wins over every other key: a report the watch added to an issue it filed for a
 * phone's records keeps "A person sent it", though its key does not come first.
 */
const ISSUE_SOURCES = { job: 'Server jobs', worker: 'Web traffic', feedback: 'A person sent it', ops: 'The ops dashboard', nightly: 'The nightly tests', found: 'Claude found it' };
const PHONE_FAMILIES = ['error', 'sync', 'transfer', 'auth', 'expected', 'audio', 'fill', 'device', 'slow', 'snapshot'];
function issueSource(keys) {
  if ((keys || []).some((k) => String(k).startsWith('feedback:'))) return ISSUE_SOURCES.feedback;
  const family = String((keys || [])[0] || '').split(':')[0];
  return ISSUE_SOURCES[family] || (PHONE_FAMILIES.includes(family) ? 'Phones and browsers' : '');
}

/**
 * A user issue's steps, each with the words for an issue that waits at it. A third entry 'sure' marks the step from
 * which the rest is decided: before a fix exists nobody knows that something will merge, so stepsHtml shows no step
 * after the one it waits at (docs/decisions/2026-12-26-a-list-of-next-steps-holds-only-claudes-own.md).
 * Linear's state Live is what the pipeline sets after the deploy (scripts/linear-sync.mjs).
 */
const ISSUE_STEPS = [['Found', ''], ['Issue', 'not an issue yet'], ['Fix written', 'no fix yet'], ['Merged', 'the fix waits on its merge', 'sure'], ['Live', 'the fix is not live yet']];
/**
 * Where one user issue is: its tab, the words for who acts next, its step
 * ('at' is the step it waits at, counted from 1; one more than the last step
 * when all are done; 0 when the steps do not apply) and its pull request.
 * prs are the pull requests that name a Linear issue (sources/fixes.ts: open
 * ones and those merged in the last 14 days), or null before they are read:
 * then an open issue says only that it is open. fix is the agent team's
 * record of the issue (sources/ops.ts UserIssueFix), when it has one: 'claude'
 * is true for a fix that merges, or merged, without a person.
 *
 * An open pull request waits on a person only until its merge started: with auto-merge on, GitHub merges it when its
 * checks pass, whoever wrote it. Caleb Koster, 2026-12-22, on LAN-295: the dots said "Checks run" and "Nothing for you
 * to do now", and the pill, What to do and the timeline said "Waits on you".
 *
 * The pill always says who acts next. That the page does not show the problem now (r.gone, pageFixes.ts goneIssues) is
 * a fact beside it (gone on the way), never a state of its own: Caleb Koster, 2026-12-27, on five issues with the pill
 * "Gone from the page": "The dashboard isn't clear about what action I should take here, if any."
 */
function issueWay(r, prs, notes, fix) {
  const naming = r.issue ? (prs || []).filter((p) => (p.issues || []).includes(r.issue)) : [];
  // The pull request Claude's record names as the fix comes first: another one can name the issue only as an example
  // (LAN-295, 2026-12-22: the card followed 1383, a change to the cards, while the fix, 1381, was a draft).
  // Once that one merged and the issue waits on its deploy, an open one that names the issue is another issue's
  // (LAN-552, 2026-12-27: "Waits on you" for pull request 1360, the draft fix of LAN-551, after its own fix merged).
  const linearMerged = MERGED_STATES.test(String(r.state || ''));
  const opened = naming.filter((p) => p.state === 'open' && !(linearMerged && fix && fix.pr && Number(fix.pr) !== Number(p.number)));
  const open = opened.find((p) => fix && Number(fix.pr) === Number(p.number)) || opened[0] || null;
  const merged = naming.filter((p) => p.state === 'merged' && p.mergedAt).sort((a, b) => Date.parse(b.mergedAt) - Date.parse(a.mergedAt))[0] ||
    (r.fixedBy ? { number: r.fixedBy, url: '', mergedAt: r.fixedAt || null } : null);
  if (!r.issue) return { tab: 'closed', pill: 'Already fixed', level: 'done', at: 0, pr: merged };
  const byClaude = (pr) => !!fixFor(fix, pr) && fix.decision === 'merge';
  if (r.closedAt) {
    // Closed in Linear, but its line shows on the page past its check (pageFixes.ts withLiveLines): no fix yet, and Claude looks again.
    if (r.back) return { tab: 'nofix', pill: 'Claude looks again', level: 'claude', at: 3, pr: null, back: true };
    const dropped = /^(cancell?ed|duplicate)$/i.test(String(r.state || ''));
    return { tab: 'closed', pill: dropped ? r.state : 'Closed', level: dropped ? '' : 'done', at: dropped ? 0 : ISSUE_STEPS.length + 1, pr: merged, claude: !dropped && byClaude(merged) };
  }
  // An instruction Claude has not answered: Claude acts next, so the issue leaves "Waits on you" (as on Research): that
  // tab, the menu and the list count only what waits on a person.
  const asked = (notes || []).some((n) => n.state === 'waiting' || n.state === 'working');
  const next = (way) => (asked ? { ...way, tab: way.tab === 'you' ? 'nofix' : way.tab, pill: 'Claude acts next', level: 'claude' } : way);
  const later = !!mergesLater(open, fix);
  if (open && (byClaude(open) || later || (open.autoMerge && !prStuck(open)))) return next({ tab: 'claude', pill: later ? 'Merges by itself' : 'Merges when checks pass', level: 'claude', at: 4, pr: open, claude: byClaude(open) });
  // The daily check gave it back to Claude: it is no question until the new version is there (docs/agent-team.md).
  if (open && open.rewriting) return { tab: 'nofix', pill: 'Claude writes it again', level: 'claude', at: 4, pr: open };
  if (open) return next({ tab: 'you', pill: 'Waits on you', level: 'you', at: 4, pr: open });
  // Merged is what Linear says (docs/decisions/2026-11-24-a-merge-closes-the-issues-it-fixes.md): the fix merged and
  // waits on its deploy (Deploying, Verifying). A pull request merged so lately that the watch did not read Linear
  // since counts too. A merged pull request that names an issue Linear still has open was a part of the work.
  if (linearMerged || (merged && merged.mergedAt && Date.now() - Date.parse(merged.mergedAt) < LINEAR_READ_MS)) {
    return next({ tab: 'merged', pill: merged && byClaude(merged) ? 'Merged by Claude' : 'Merged', level: 'claude', at: 5, pr: merged, claude: !!merged && byClaude(merged) });
  }
  const part = merged || null, gone = r.gone ? { gone: true } : {};
  if (!prs) return next({ tab: 'open', pill: 'Open', level: '', at: 3, pr: null, part });
  // The cause is not proven yet, and Claude carries out its plan to prove it: Claude acts next, not a developer.
  if (fixFor(fix, null) && fix.decision === 'none' && planGoing(fix)) return next({ tab: 'nofix', pill: writesAgain(fix) ? 'Claude acts next' : 'Claude proves the cause', level: 'claude', at: 3, pr: null, part, ...gone });
  // Its pull request is no longer open, the issue is open again, and no run takes it (sources/ops.ts withOver): LAN-423,
  // 2026-12-31, stood 14 days as "merges when its checks pass". A person says if Claude tries again.
  if (r.over) return next({ tab: 'you', pill: 'Waits on you', level: 'you', at: 3, pr: null, part, over: r.over, ...gone });
  // The team looked and changed nothing: a developer decides what happens next.
  if (fixFor(fix, null) && fix.decision === 'none') return next({ tab: 'you', pill: 'Waits on you', level: 'you', at: 3, pr: null, part, ...gone });
  return next({ tab: 'nofix', pill: 'No fix yet', level: '', at: 3, pr: null, part, ...gone });
}
/**
 * Marks each open issue whose fix is a pull request that is no longer open, and that nobody has (row.over), as the
 * server marks the merged ones (sources/ops.ts withOver): GitHub says that this one closed (LAN-629, 2026-12-31: "Fix
 * waits on you" for pull request 1620, which was closed). github: sources/fixes.ts; ud: the User issues part's answer.
 */
function markOver(rows, fixes, github, ud) {
  if (!github || !Array.isArray(github.open) || !ud || !Array.isArray(ud.order)) return rows || [];
  const open = new Set(github.open.map(Number)), line = new Set(ud.order.map((o) => o.issue));
  return (rows || []).map((r) => {
    const fix = (r.issue && fixes && fixes[r.issue]) || null, n = fix && Number(fix.pr);
    if (!n || r.over || r.closedAt || open.has(n) || line.has(r.issue) || planGoing(fix) || MERGED_STATES.test(String(r.state || '')) || /^in (progress|review)$/i.test(String(r.state || ''))) return r;
    // Merged so lately that the watch did not read it since, or handed to a run after that record.
    if ((github.prs || []).some((p) => Number(p.number) === n && Date.now() - Date.parse(p.mergedAt || '') < LINEAR_READ_MS)) return r;
    if (((ud.steps || {})[r.issue] || []).some((s) => (s.kind === 'handed' || s.kind === 'taken') && Date.parse(s.at) > Date.parse(fix.at))) return r;
    return { ...r, over: n };
  });
}
/** What to do about an issue that is open again after its pull request (way.over): the line, and the button that sends the words. */
function overNext(n, issue) {
  return { todo: 'Pull request ' + n + ' is not open now, but ' + (issue || 'the issue') + ' is open. Claude does not start again by itself. Tap Try again.',
    ask: { label: 'Try again', text: 'Try again: pull request ' + n + ' is not open now, but this issue is open. Find what is still wrong, prove it, and fix it. If nothing is wrong now, close the issue.' } };
}
/**
 * How many answers the ways that wait on you need: one pull request that fixes five issues is one answer (LAN-694 to
 * LAN-698, 2026-12-31), and one that Claude works on now (your message, or a repair it writes again) needs none. The
 * menu, the Overview and each page count with this; a tab counts its cards.
 */
const waitsOnYou = (w) => w.tab === 'you' && w.level !== 'claude';
function decisions(ways) {
  const seen = new Set();
  return ways.filter((w) => {
    if (!waitsOnYou(w)) return false;
    const n = w.pr && Number(w.pr.number);
    if (n && seen.has(n)) return false;
    if (n) seen.add(n);
    return true;
  }).length;
}
/** Why a tab holds more cards than the menu counts: which pull request fixes several issues. rows: { issue, way }. '' when none does. */
function decisionsSaid(rows) {
  const by = new Map();
  for (const x of rows) { const n = waitsOnYou(x.way) && x.way.pr ? Number(x.way.pr.number) : 0; if (n) by.set(n, (by.get(n) || []).concat(x.issue)); }
  const many = [...by].filter((x) => x[1].length > 1);
  if (!many.length) return '';
  const all = rows.filter((x) => waitsOnYou(x.way)).length, need = decisions(rows.map((x) => x.way));
  return '<p class="muted">The ' + all + ' cards that wait on you need ' + need + (need === 1 ? ' answer. ' : ' answers. ') +
    many.map((x) => outLink(PR_URL + x[0], 'Pull request ' + esc(x[0])) + ' is for ' + x[1].length + ' of them: ' + esc(x[1].join(', ')) + '.').join(' ') + '</p>';
}
/**
 * What a card says when the page does not show its problem now (pageFixes.ts goneIssues): that, and what it does not
 * mean. A person or a merge closes the issue; the card never says it is fixed. What to do says who acts next.
 */
function goneSaid(r, pr) {
  if (pr && pr.number) return 'The problem is not on this page now. Pull request ' + pr.number + ' still waits, to stop it coming back.';
  return 'The problem is not on this page now, and no pull request fixed it, so it can come back.';
}
/** The Linear states of a fix that merged and waits on its deploy (scripts/merge-issues.mjs MERGED_STATES). */
const MERGED_STATES = /^(deploying|verifying)$/i;
/** The watch reads Linear each 15 minutes: a merge younger than this may not show in Linear's state on the page yet. */
const LINEAR_READ_MS = 30 * 60000;

/**
 * The agent team's record, when it is about the pull request the card shows
 * (or about no pull request, on a card without one); else null, so a card
 * never puts Claude's reasons for one change under another.
 */
function fixFor(fix, pr) {
  if (!fix) return null;
  return (fix.pr ? !!pr && Number(pr.number) === Number(fix.pr) : !pr) ? fix : null;
}
/**
 * The manager's own proof of the cause (fix.json card.causeProof): what it read or ran that shows the cause, in numbers.
 * '' when it wrote none: then nothing on the card says the cause is proven.
 * docs/decisions/2026-12-15-a-cause-is-proven-only-with-its-proof.md.
 */
function causeProofOf(record) {
  const p = record && record.verdict !== 'unconfirmed' && record.card && record.card.causeProof;
  return typeof p === 'string' ? p.trim() : '';
}
/**
 * Whether the cause of an issue is proven, and the card's Cause line (docs/card-words.md, "Find, prove and explain the
 * cause"). Caleb Koster, 2026-12-14, on LAN-380: "There's no indication that the issue was confirmed or that the root
 * cause was found, or what the root cause was found to be." A card says which it is.
 * - proven: the manager wrote how it proved the cause (causeProofOf). Its card's line is the cause, then the proof.
 *   Never from the verdict alone: on 2026-12-15 the LAN-322 card said "Cause · proven" from the verdict review
 *   while the manager's own plan was still to prove it, and Claude, asked on the card, answered that it was not
 *   proven (Caleb Koster: "The cards need to tell the truth").
 * - none: the manager found no bug.
 * - open: nobody proved it yet. The manager's cause, when it wrote one, is what it found so far; else the watch's
 *   line is what the records show.
 */
function causeOf(r, record) {
  const verdict = record && (record.verdict || (record.reason === 'unconfirmed' ? 'unconfirmed' : null));
  if (verdict === 'not_a_bug') return { state: 'none', label: 'Cause · no bug found', words: 'No bug found', html: r.known ? '<p>' + esc(r.known) + '</p>' : '' };
  const proof = causeProofOf(record);
  if (!proof) {
    const found = record && verdict && verdict !== 'unconfirmed' ? (record.card && record.card.known) || record.cause : '';
    return { state: 'open', label: 'Cause · not proven yet', words: 'Cause not proven yet',
      html: found ? '<p><small class="muted">What Claude found so far:</small> ' + esc(found) + '</p>'
        : r.known ? '<p><small class="muted">What the records show:</small> ' + esc(r.known) + '</p>' : '<p class="muted">Claude did not read the code and the records yet.</p>' };
  }
  const known = record.card && record.card.known ? record.card.known : r.carded && r.known ? r.known : record.cause || '';
  return { state: 'proven', label: 'Cause · proven', words: 'Cause proven',
    html: (known ? '<p>' + esc(known) + '</p>' : '') + '<p><small class="muted">The proof:</small> ' + esc(proof) + '</p>' };
}
/**
 * Whether Claude proved that its fix works, and how, as the card's Fix line (Caleb Koster, 2026-12-15, on LAN-378: the
 * card said only "Claude wrote the fix", and nowhere that Claude proved the cause and the fix). Claude's own words
 * (fix.json card.proven) first; else what the record holds: the pictures before and after a display fix, or the test
 * that fails without the fix and passes with it (the manager's proof, the user-issues skill). Null with no pull request.
 * A fix of a cause that is not proven is not proven either: its test shows what the change does, not that the change
 * ends the problem (LAN-322, 2026-12-15).
 * docs/decisions/2026-12-15-every-fix-card-says-what-changes-and-can-merge.md.
 */
function fixProof(fix) {
  if (!fix || !fix.pr) return null;
  const words = fix.card && fix.card.proven;
  const reviewer = fix.reason === 'reviewer' ? '<small class="muted">A second Claude read the change and asks a developer to look. Its words are under Details.</small>' : '';
  const not = (said) => ({ state: 'not', label: 'Fix · not proven', words: 'Fix not proven', html: '<p>' + esc(said) + '</p>' + reviewer });
  if (fix.reason === 'checks') return not('A test or a check fails with the fix. ' + (words || ''));
  if (fix.reason === 'cause') return not(words || 'No test in the change shows that the fix works. Read the change before you merge it.');
  // Claude's own words for what its test does not prove (fix.json card.notProven): a test of one rule, not of what the
  // person did (Caleb Koster, 2026-12-15, on LAN-378: "problems need to be reproduced or proven").
  const short = fix.card && fix.card.notProven;
  if (!causeProofOf(fix)) return not('The cause is not proven, so nothing shows yet that the change ends the problem.' + (short ? ' ' + short : words ? ' What the test shows: ' + words : ''));
  if (short) return not(short);
  const said = words || (fix.beforeAfter ? 'The pictures show the screen before the fix and with it.'
    : fix.proof ? 'A test in the change fails without the fix and passes with it.' : '');
  return said ? { state: 'proven', label: 'Fix · proven', words: 'Fix proven', html: '<p>' + esc(said) + '</p>' + reviewer }
    : not('Claude wrote no proof that the fix works. Read the change before you merge it.');
}
/** After this many tries to prove the cause the watch stops handing an issue back on a timer (scripts/agent-team.mjs PLAN_TRIES). */
const PLAN_TRIES = ${FLOW_LIMITS.tries};
/** The record has a plan to prove the cause, which the watch carries out (docs/agent-team.md "When the cause is not proven yet"). */
function planGoing(fix) {
  return !!(fix && fix.plan && fix.plan.next) && !planStopped(fix);
}
/**
 * The plan is to write the fix again, not to prove the cause: the reviewer refused the last one, a check failed or its
 * proof was missing (scripts/agent-team.mjs RETRY_REASONS). LAN-300, 2026-12-23.
 */
const writesAgain = (fix) => planGoing(fix) && ['checks', 'cause', 'reviewer'].includes(fix.reason);
/** Claude tried PLAN_TRIES times and stopped: a new fact or a person's instruction starts the next try. */
function planStopped(fix) {
  return !!(fix && fix.plan && fix.plan.next) && (Number(fix.plan.tries) || 1) >= PLAN_TRIES;
}
/** When Claude goes on with the plan, in the viewer's clock: the time today, else the day and the time. */
function planWhen(iso, now) {
  const at = Date.parse(iso);
  if (!Number.isFinite(at) || at <= (now || Date.now()) + 60000) return 'at the next run of the watch';
  const d = new Date(at), today = new Date(now || Date.now()).toDateString() === d.toDateString();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return 'at about ' + (today ? time : d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ', ' + time);
}
/**
 * What Claude does next on an issue whose cause it did not prove yet, and when. After PLAN_TRIES tries no timer
 * hands it back: the problem coming back, a merge that may change it or an instruction starts the next try
 * (docs/decisions/2026-12-17-prove-once-before-the-merge.md).
 */
function planSaid(plan, now) {
  if (!plan || !plan.next) return null;
  const tries = Number(plan.tries) || 1;
  if (tries >= PLAN_TRIES) return { next: plan.next, when: 'Claude stopped after ' + tries + ' tries. Claude tries again when the problem comes back, when a merge may change it, or when you send an instruction.', steps: plan.steps || '' };
  return { next: plan.next, when: 'Claude does it ' + planWhen(plan.nextAt, now) + ' · try ' + tries + ' of ' + PLAN_TRIES + ' · each 2 hours or more', steps: plan.steps || '' };
}
/**
 * What the card says when Claude changed nothing and has no plan: what Claude found, from its record, and
 * what the developer does with it. Never only "a developer decides" (docs/decisions/2026-11-22-an-issue-card-never-ends-at-no-fix.md).
 */
function noFixSaid(fix) {
  const why = fix && fix.why ? esc(fix.why) : '';
  if (fix && fix.reason === 'not_a_bug') return '<p class="inext"><b>Claude found no bug.</b> ' + why + '</p><small class="muted">Close the issue when you agree. Send an instruction when you do not.</small>';
  if (fix && fix.reason === 'decision') return '<p class="inext"><b>Claude needs your choice.</b> ' + why + '</p>';
  if (planStopped(fix)) return '<p class="inext"><b>Claude stopped after ' + (Number(fix.plan.tries) || PLAN_TRIES) + ' tries.</b> ' + why + '</p><small class="muted">What Claude needs: ' + esc(fix.plan.next) +
    ' Claude tries again when the problem comes back, when a merge may change it, or when you send an instruction.</small>';
  if (fix) return '<p class="inext"><b>' + esc(FIX_REASON[fix.reason] || 'Claude changed nothing') + '.</b> ' + why + '</p><small class="muted">Claude tries again at the next run of the watch.</small>';
  return '<span class="muted">Claude did not look at it yet. It takes it at a next run of the watch.</span>';
}
/** The plan as a line of the card: "Next:", what Claude does, when, and the whole plan behind one tap. */
function planLine(plan) {
  const p = planSaid(plan);
  if (!p) return '';
  return '<p class="inext"><b>Next:</b> ' + esc(p.next) + (p.when ? '<br><small class="muted">' + esc(p.when) + '</small>' : '') + '</p>' +
    (p.steps ? '<details><summary>Claude\'s plan</summary><p>' + esc(p.steps) + '</p></details>' : '');
}
/** Why a fix waits for a developer, by the gate's reason (scripts/agent-team.mjs REASONS). */
const FIX_REASON = {
  mode: 'The agent team asks before each merge', review: 'Claude asks you to read the change', decision: 'Your choice is needed', not_a_bug: 'Claude found no bug',
  unconfirmed: 'The cause is not proven yet', cause: 'No test proves the cause', paths: 'The change is in code that always waits', checks: 'A check failed',
  reviewer: 'The reviewer asks you to look', instruction: 'It follows your instruction', app: 'The job could not open a pull request that merges', stalled: 'It did not merge',
  claimed: 'Claude suggests this change to the developer who claimed the issue'
};
/**
 * What the team decided and why, as parts for the card: 'decision' is [bold words, the rest];
 * 'reasons' are [label, Claude's words], only those it wrote; 'manager' is the model and effort.
 */
function fixSaid(fix, merged, later) {
  const decision = fix.decision === 'merge'
    ? [merged ? 'Claude merged this fix without a person.' : later ? 'This fix ' + mergesSaid(later) + ', without a person.' : 'This fix merges without a person when its checks pass.', '']
    // An instruction's fix: one sentence, not "It follows your instruction. It follows an instruction from the ops dashboard."
    : fix.reason === 'instruction' ? ['Claude wrote the fix that was asked for. It waits for a yes from the person who asked.', '']
    : [(FIX_REASON[fix.reason] || 'It waits for a developer') + '.', fix.why || ''];
  const reasons = [['Change', fix.summary], ['Cause', fix.cause], [fix.beforeAfter ? 'Pictures' : 'Test', fix.proof], ['Reviewer', fix.review], ['Same mistake in other places', fix.twins]].filter((x) => x[1]);
  return { decision, reasons, manager: fix.model ? fix.model + (fix.effort ? ', ' + fix.effort + ' effort' : '') : '' };
}

/** What the card says under an admin's instruction on a user issue, by the note's state, when Claude wrote no words. */
const NOTE_STATE = {
  waiting: 'Claude reads it at the next run of the watch (each 15 minutes).',
  working: 'Claude works on it now.',
  stopped: 'Claude did not answer. The run stopped. Send the instruction again.',
  changed: 'Claude changed the draft fix.', answered: 'Claude changed nothing.', none: 'Claude wrote no answer.'
};
/** One instruction on a user issue as the talk shows it: Claude's words, or the state's. */
function noteSaid(n) {
  return n.state === 'answered' ? n.answer || NOTE_STATE[n.result] || NOTE_STATE.none : NOTE_STATE[n.state] || NOTE_STATE.waiting;
}

/** One line of Claude's words: escaped, then \`code\` and **strong**. Nothing else becomes HTML. */
function saidInline(s) {
  return esc(s).replace(/\x60([^\x60]+)\x60/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
}
/**
 * An answer Claude wrote kept all on one line (before line breaks were kept): put each step of
 * "1) ... 2) ..." on its own line, only when the steps count 1, 2, 3 in order; a command in it
 * (npm, npx, node, git, or a select ... from) as code, when the answer has no code marks; and a
 * last "Also:" or "Note:" after the steps as a paragraph of its own.
 */
function saidSteps(t) {
  if (/\n/.test(t)) return t;
  if (!/\x60/.test(t)) t = t.replace(/(^|[\s:])((?:npm run |npx |node |git )[^\n]*?|select\s[^\n]*?\sfrom\s[^\n]*?)(?=\.(?:\s+[A-Z(]|\s*$)|$)/g, (m, b, c) => b + '\x60' + c + '\x60');
  const at = [];
  const re = /(^|\s)(\d{1,2})[.)]\s/g;
  let m;
  while ((m = re.exec(t))) if (Number(m[2]) === at.length + 1) at.push(m.index + m[1].length);
  if (at.length < 2) return t;
  const last = t.slice(at[at.length - 1]).replace(/([.!?])\s+((?:Also|Note):\s)/, '$1\n\n$2');
  return at.reduce((out, p, i) => out + t.slice(i ? at[i - 1] : 0, p).trimEnd() + '\n', '').replace(/^\n/, '') + last;
}
/**
 * Claude's answer as the talk shows it (the user-issues skill asks for this shape): the first
 * paragraph as the lead, a line that starts "1." or "1)" as a numbered step, "- " as a point,
 * a fenced block as code with a copy button. Every word is escaped first.
 */
function saidHtml(text) {
  const lines = saidSteps(String(text ?? '').trim()).split('\n');
  const out = [];
  let list = null, para = [], code = null;
  const pre = (c) => '<pre><code>' + esc(c.join('\n')) + '</code><button type="button" class="copy" data-copy-code aria-label="Copy">Copy</button></pre>';
  // The first sentence is the lead: in bold, the rest of its paragraph not.
  const lead = (t) => { const m = t.match(/^(.+?[.!?])\s+(\S.*)$/); return '<strong>' + saidInline(m ? m[1] : t) + '</strong>' + (m ? ' ' + saidInline(m[2]) : ''); };
  const endPara = () => { if (para.length) out.push('<p>' + para.map((x, i) => !out.length && !i ? lead(x) : saidInline(x)).join('<br>') + '</p>'); para = []; };
  const endList = () => { if (list) out.push('<' + list.tag + '>' + list.items.map((x) => '<li>' + x + '</li>').join('') + '</' + list.tag + '>'); list = null; };
  // A block of code inside a list goes under its step, so the steps after it keep their numbers.
  const endCode = () => { if (list) list.items[list.items.length - 1] += pre(code); else out.push(pre(code)); code = null; };
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (code) { if (/^\s*\x60\x60\x60/.test(line)) endCode(); else code.push(raw); continue; }
    if (/^\s*\x60\x60\x60/.test(line)) { endPara(); code = []; continue; }
    const step = line.match(/^\s*\d{1,2}[.)]\s+(.*)$/), point = line.match(/^\s*[-*•]\s+(.*)$/);
    if (step || point) {
      endPara();
      const tag = step ? 'ol' : 'ul';
      if (list && list.tag !== tag) endList();
      if (!list) list = { tag, items: [] };
      list.items.push(saidInline((step || point)[1]));
    } else if (!line.trim()) endPara();
    else if (list && /^\s{2,}/.test(raw)) list.items[list.items.length - 1] += ' ' + saidInline(line.trim());
    else { endList(); para.push(line.trim()); }
  }
  if (code) endCode();
  endPara(); endList();
  return out.join('');
}

/**
 * The tabs of the User issues page, in order; Open shows only while the pull requests are not read, and Claimed by
 * you once the claims are (pageMine.ts).
 */
const ISSUE_TABS = [['you', 'Waits on you'], ['mine', 'Claimed by you'], ['nofix', 'No fix yet'], ['open', 'Open'], ['claude', 'Fixed by Claude'], ['merged', 'Merged'], ['closed', 'Closed'], ['all', 'All']];
/**
 * Whether a card shows on a tab. Fixed by Claude holds each fix that merges, or merged, without a person, in whatever
 * state its issue is; Claimed by you each open issue the admin claimed, in whatever tab it is.
 */
/**
 * The issues of 90 days that the answer counts but does not list (diag.ops_user_issues lists the open ones first, then
 * the newest): each is closed. The tabs, the tiles and the picture of the page all add them, so they say one number.
 */
const unlistedIssues = (d) => Math.max(0, (Number(d.open) || 0) + (Number(d.closed) || 0) + (Number(d.fixed) || 0) - (d.issues || []).length);
const onTab = (way, tab) => tab === 'all' || way.tab === tab || (tab === 'claude' && !!way.claude) || (tab === 'mine' && !!way.mine);
/**
 * The way of an issue (issueWay) with mine set when the admin claimed it and it is open: on any tab but Closed.
 * claims are pageMine.ts's MINE.claims, by Linear issue, or null before they are read.
 */
function claimedWay(way, issue, claims) {
  const c = issue && claims ? claims[issue] : null;
  return c && c.mine && way.tab !== 'closed' ? { ...way, mine: true } : way;
}
/**
 * How many issues each tab holds, and the tab to open: the one chosen while it holds an issue, else the first that
 * does. Claimed by you is a filter the admin chooses: the page never opens on it by itself.
 */
function issueTabs(ways, chosen, unlisted) {
  const count = {};
  for (const t of ISSUE_TABS) count[t[0]] = ways.filter((w) => onTab(w, t[0])).length + (t[0] === 'closed' || t[0] === 'all' ? unlisted || 0 : 0);
  const tab = chosen && count[chosen] ? chosen : (ISSUE_TABS.find((t) => t[0] !== 'mine' && count[t[0]]) || ['all'])[0];
  return { count, tab };
}

/** The steps of a question about a tutorial video (sources/videos.ts AdminItem), as ISSUE_STEPS. */
/** A fix in the app, from Fix it to the new film (docs/decisions/2026-11-21-fix-it-sends-a-video-suggestion-to-the-agent-team.md). */
const APP_STEPS = [['You asked', ''], ['Claude fixes the app', 'Claude\'s agent team changes the app'], ['Checks', 'the checks and a second Claude read the fix', 'sure'],
  ['Merged', 'the fix waits on its merge'], ['Filmed again', 'the video is filmed again']];
/** The step each stage of a fix in the app waits at (sources/videos.ts AppStage), and its words when they are not the step's own. */
const APP_AT = { filing: [2, 'the fix becomes an issue, then goes to Claude\'s agent team'], queued: [2, 'Claude\'s agent team starts within 15 minutes'], writing: [2, ''],
  none: [2, 'Claude made no change: read its answer'], checks: [3, 'the fix merges by itself when its checks pass'], yours: [4, 'the fix waits on your yes'],
  merged: [5, 'Claude\'s next fix run films the video again'], filming: [5, ''], filmed: [6, ''] };
function appSteps(a) {
  const w = APP_AT[a.app.stage] || [2, ''];
  const steps = a.app.byClaude ? [['Claude found it', ''], ...APP_STEPS.slice(1)] : APP_STEPS;
  return [steps.map((x, i) => (i === w[0] - 1 && w[1] ? [x[0], w[1]] : x)), w[0]];
}
const VIDEO_STEPS = [['Found', ''], ['Claude looks', 'waits on Claude\'s look'], ['You answer', 'waits on your answer'], ['Claude does what you say', 'Claude works on your message'], ['Merged', 'the change waits on its merge', 'sure']];
/**
 * The step a video's card waits at ('at', as issueWay): Claude's look before
 * a person is asked, the person's answer, then what Claude does with that
 * answer, and the merge when that is a change. 0 for a card with nothing to tell Claude (Publish,
 * a channel to connect, a reply to post).
 * steps: the card's steps, when it ended with no change to merge.
 */
function videoWay(a) {
  if (a.kind === 'fixed') return { at: VIDEO_STEPS.length + 1 };
  if (!a.instruct && !a.suggestion) return { at: 0 };
  const ins = a.instructed, fix = ins && ins.fix;
  if (fix && fix.state === 'unneeded') return { at: 5, steps: VIDEO_STEPS.slice(0, 4) };
  if (fix) return { at: fix.state === 'merged' ? VIDEO_STEPS.length + 1 : fix.state === 'open' ? 5 : fix.state === 'working' ? 4 : 3 };
  if (ins) return { at: 4 };
  return { at: a.who === 'you' ? 3 : 2 };
}
`;

/** Drawing the cards; uses the page's helpers (esc, when, num, safeLink, prLink, pictureStrip, detailParts) and its state (fixData, VIDEOS). */
export const ISSUE_SCRIPT = String.raw`
${TRACK_SCRIPT}
/**
 * The steps as dots: done, the one it waits at, and those to come; then that in words. Each step is [name, the words
 * while it waits there, 'sure' on the first step from which all the rest is decided]. Before that step the card shows
 * no step to come, and no number of steps.
 */
function stepsHtml(all, at) {
  if (!at) return '';
  const sure = all.findIndex((s) => s[2]) + 1, open = sure > 0 && at < sure;
  const steps = open ? all.slice(0, at) : all, n = steps.length;
  const says = at > n ? 'All ' + n + ' steps done' : 'Step ' + at + (open ? '' : ' of ' + n) + ': ' + steps[at - 1][1];
  return '<ol class="steps" role="img" aria-label="' + esc(says) + '">' +
    steps.map((step, i) => '<li' + (i + 1 < at ? ' class="done"' : i + 1 === at ? ' class="now"' : '') + ' title="' + esc(step[0]) + '">' + esc(step[0]) + '</li>').join('') + '</ol>' +
    '<p class="istep">' + esc(says) + '</p>';
}

/** A card's headings in plain words, by the name its maker gives each line. */
const KV_SAID = { Video: 'What the video teaches', Refilmed: 'Why it was filmed again', Problem: 'What went wrong', Fix: 'The fix', About: 'What this is about', Asked: 'What was asked', Stopped: 'Why Claude stopped', YouCan: 'What you can do', Next: 'What happens next', Context: 'What happened', Issue: 'What goes wrong', Solution: 'The fix', Claude: 'What Claude did', Found: 'What Claude found in the code', Why: 'What it means for people', Where: 'Where in the code', Watch: 'Watch the video' };
/** The lines that go in the panel at the right, with the buttons: what is done about it. */
const KV_SIDE = ['Next', 'Solution', 'YouCan', 'Fix', 'Claude', 'Where'];
/**
 * One card: at the top its tags, title, who acts next and its steps as a
 * progress bar; then at the left what happened (the pictures, then the lines),
 * and at the right a panel with the fix and the buttons; then the talk with
 * Claude across the card. c.tags and c.pics are HTML; c.lines are [label, HTML]
 * and a line without words is left out; c.pill is [words, level]; c.steps is
 * [steps, at]; c.side is the HTML under the fix; c.talk the talk with Claude
 * and its box; c.tab hides the card on another tab; c.card is its id for a
 * link to it (pageCards.ts); c.record the card's record of who did what (pageSends.ts recordHtml).
 */
function issueCard(c) {
  if (c.face) return faceCard(c);
  if (c.short) return shortCard(c);
  const lines = (c.lines || []).filter((l) => l[1]);
  const kv = (ls) => ls.length ? '<dl class="kv">' + ls.map((l) => '<div><dt>' + esc(KV_SAID[l[0]] || l[0]) + '</dt><dd>' + l[1] + '</dd></div>').join('') + '</dl>' : '';
  const main = lines.filter((l) => !KV_SIDE.includes(l[0])), side = lines.filter((l) => KV_SIDE.includes(l[0]));
  const right = kv(side) + (c.side || '');
  return '<article class="icard' + (c.pics ? ' pics' : '') + (c.cls ? ' ' + esc(c.cls) : '') + '"' + (c.card ? ' data-card="' + esc(c.card) + '"' : '') + (c.tab ? ' data-tab="' + esc(c.tab) + '"' + (c.claude ? ' data-claude="1"' : '') + (c.mine ? ' data-mine="1"' : '') + (c.hidden ? ' hidden' : '') : '') + '>' +
    '<header class="ihead"><div class="ihl">' + (c.tags ? '<p class="itags">' + c.tags + '</p>' : '') + '<h4>' + esc(c.title) + '</h4>' + (c.meta ? '<p class="imeta">' + c.meta + '</p>' : '') + '</div>' +
    (c.pill && c.pill[0] ? '<span class="ipill ' + esc(c.pill[1] || '') + '">' + esc(c.pill[0]) + '</span>' : '') + '</header>' +
    (c.steps && c.steps[1] ? '<div class="iprog">' + stepsHtml(c.steps[0], c.steps[1]) + '</div>' : '') +
    // With nothing to show at the left, the panel takes the whole width.
    (c.pics || main.length ? '<div class="igrid"><div class="imain">' + (c.pics ? '<div class="ipics">' + c.pics + '</div>' : '') + '<div class="ibody">' + kv(main) + '</div></div>' +
      (right ? '<div class="iside">' + right + '</div>' : '') + '</div>' : right ? '<div class="iside">' + right + '</div>' : '') +
    (c.talk ? '<div class="italk"><h5>Talk with Claude</h5>' + c.talk + '</div>' : '') + (c.record || '') + '</article>';
}
/**
 * A user issue's card, short (docs/decisions/2026-11-21-short-user-issue-cards.md): its tags, title, the
 * one line of where it is, who acts next; then Wrong, Known and Next, each one line; then its buttons and
 * one Details tap that holds the rest (the diagram or pictures, the steps, what happened, the keys and
 * Claude's reasons); then the talk with Claude. c.short is { lines: [label, HTML], bar: HTML, more: HTML }.
 */
function shortCard(c) {
  const lines = (c.short.lines || []).filter((l) => l[1]);
  const more = c.short.more || '';
  const attrs = (c.card ? ' data-card="' + esc(c.card) + '"' : '') + (c.tab ? ' data-tab="' + esc(c.tab) + '"' + (c.claude ? ' data-claude="1"' : '') + (c.mine ? ' data-mine="1"' : '') + (c.hidden ? ' hidden' : '') : '');
  const pill = c.pill && c.pill[0] ? '<span class="ipill ' + esc(c.pill[1] || '') + '">' + esc(c.pill[0]) + '</span>' : '';
  const three = lines.length ? '<dl class="three">' + lines.map((l) => '<dt>' + esc(l[0]) + '</dt><dd>' + l[1] + '</dd>').join('') + '</dl>' : '';
  // The picture leads at the left of the lines, as on a prayer-robin card (fixPictures).
  const body = (c.pics ? '<div class="ishort"><div class="ipic">' + c.pics + '</div><div>' + three + '</div></div>' : three) +
    (c.short.bar || more ? '<div class="ibar">' + (c.short.bar || '') + (more ? '<details class="imore"><summary>Details</summary><div>' + more + '</div></details>' : '') + '</div>' : '') +
    (c.talk ? '<div class="italk"><h5>Talk with Claude</h5>' + c.talk + '</div>' : '') + (c.record || '');
  if (c.fold) return foldCard(c, attrs, pill, body);
  return '<article class="icard short' + (c.cls ? ' ' + esc(c.cls) : '') + '"' + attrs + '>' +
    '<header class="ihead"><div class="ihl">' + (c.tags ? '<p class="itags">' + c.tags + '</p>' : '') + '<h4>' + esc(c.title) + '</h4>' + (c.meta ? '<p class="imeta">' + c.meta + '</p>' : '') + '</div>' +
    pill + '</header>' + body + '</article>';
}
/**
 * A card with a face (pageFace.ts; docs/card-words.md "The face of a card"): its tags, title and who acts next; then
 * the face's five short lines (What you see, Why, Fix, So far, What to do) beside its picture; then its buttons; then
 * one Details tap, closed, that holds all the rest: the card's long lines, the steps, the past talk with Claude and
 * the card's record; then the box to send Claude a message. c.face is the face; c.short.lines or c.lines are the long
 * lines ([label, HTML]); c.short.bar or c.side the buttons; c.short.more more for Details.
 */
function faceCard(c) {
  const kv = (l) => '<div><h5 class="imh">' + esc(l[0]) + '</h5>' + l[1] + '</div>';
  // A long card's lines in their plain headings (KV_SAID); a short card's lines as they are named.
  const long = (c.short && c.short.lines ? c.short.lines : (c.lines || []).map((l) => [KV_SAID[l[0]] || l[0], l[1]])).filter((l) => l[0] && l[1]).map(kv).join('');
  const talk = talkParts(c.talk);
  const more = (c.steps && c.steps[1] ? '<div class="iprog">' + stepsHtml(c.steps[0], c.steps[1]) + '</div>' : '') + long + ((c.short && c.short.more) || '') + (talk.log ? kv(['Talk with Claude', talk.log]) : '') + (c.record || '');
  // The diagram of the agents: its button on the card itself, and the diagram under it while open (pageFlow.ts).
  const bar = ((c.short && c.short.bar) || c.side || '') + (c.flow && typeof flowHtml === 'function' ? flowHtml(c.flow) + flowBody(c.flow) : '');
  const attrs = (c.card ? ' data-card="' + esc(c.card) + '"' : '') + (c.tab ? ' data-tab="' + esc(c.tab) + '"' + (c.claude ? ' data-claude="1"' : '') + (c.mine ? ' data-mine="1"' : '') + (c.hidden ? ' hidden' : '') : '');
  // The pill's dot pulses while something happens on the issue, red when a step failed (pageTrack.ts).
  const pill = c.pill && c.pill[0] ? '<span class="ipill ' + esc(c.pill[1] || '') + '">' + (c.face.dot || '') + esc(c.pill[0]) + '</span>' : '';
  const face = faceHtml(c.face);
  // Where the issue is now, as a row of dots, above all else on the opened card (pageTrack.ts); under it Claude's work
  // on the message that waits, step by step (pageLive.ts).
  // Then the picture of what happens today and with the fix (pageCardPicture.ts), over the whole width of the card.
  const body = (c.face.track || '') + talk.live + (c.face.picture || '') + (c.pics ? '<div class="ishort"><div class="ipic">' + c.pics + '</div><div>' + face + '</div></div>' : face) +
    (bar || more ? '<div class="ibar">' + bar + (more ? '<details class="imore"><summary>Details</summary><div>' + more + '</div></details>' : '') + '</div>' : '') +
    (talk.box ? '<div class="italk"><h5>Talk with Claude</h5>' + talk.box + '</div>' : '');
  if (c.fold) return foldCard(c, attrs, pill, body);
  return '<article class="icard short' + (c.cls ? ' ' + esc(c.cls) : '') + '"' + attrs + '>' +
    '<header class="ihead"><div class="ihl">' + (c.tags ? '<p class="itags">' + c.tags + '</p>' : '') + '<h4>' + esc(c.title) + '</h4>' + (c.meta ? '<p class="imeta">' + c.meta + '</p>' : '') + '</div>' +
    pill + '</header>' + body + '</article>';
}
/**
 * A card folded to its line (docs/decisions/2026-12-01-user-issue-cards-start-folded.md): its Linear number, title,
 * a tag and who acts next, with the card's line under the title, as one button that opens the card under it. The
 * card opens with its other tags, then its lines, buttons and talk. Every list of cards on the dashboard folds this
 * way (a user issue, a line, a report, a research item, a video's card, a message). c.fold is { open, num, area,
 * key }: num is the Linear number ('' shows a dash; null leaves the column out, for a list that has no numbers),
 * area a word for the tag (where the watch found an issue, a line's bucket, a report's kind), key the card's id
 * for its fold when it has no c.card.
 */
function foldCard(c, attrs, pill, body) {
  const f = c.fold, key = f.key || c.card || '', id = 'ifold-' + String(key).replace(/[^A-Za-z0-9_-]/g, '_');
  const top = c.tags ? '<div class="ifoldtop"><p class="itags">' + c.tags + '</p></div>' : '';
  return '<article class="icard short fold' + (f.open ? ' open' : '') + (c.cls ? ' ' + esc(c.cls) : '') + '"' + attrs + '>' +
    '<h4 class="ifoldh"><button type="button" class="ifold' + (f.num === null ? ' nonum' : '') + '" data-fold="' + esc(key) + '" aria-expanded="' + !!f.open + '" aria-controls="' + id + '">' +
    '<span class="ichev" aria-hidden="true"></span>' + (f.num === null ? '' : '<span class="inum">' + (f.num ? esc(f.num) : '–') + '</span>') + '<span class="ititle">' + esc(c.title) + '</span>' +
    (c.meta ? '<span class="imeta">' + c.meta + '</span>' : '') + (f.area ? '<span class="tag iarea">' + esc(f.area) + '</span>' : '') + pill + '</button></h4>' +
    '<div class="ifoldbody" id="' + id + '"' + (f.open ? '' : ' hidden') + '>' + top + body + '</div></article>';
}
/** Where an issue is, in the words of its step (ISSUE_STEPS): "No fix yet", or "" while there is nothing to say. */
function stepWords(steps, at) {
  if (!at) return '';
  if (at > steps.length) return 'Fix is live';
  const w = steps[at - 1][1];
  return w ? w.charAt(0).toUpperCase() + w.slice(1) : '';
}
const outLink = (href, words, cls) => '<a' + (cls ? ' class="' + cls + '"' : '') + ' href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' + words + '</a>';

// ---- the User issues page: tabs with counts, one card for each issue ----
let issueTab = null;
/** The cards the admin opened, by their fold's key (each card of a list starts folded to one line); kept while the page is open, through each redraw. */
const issueOpen = new Set();
/** Opens or folds an issue's card in place, and keeps that for the next redraw. */
function foldSet(card, open) {
  const b = card && card.querySelector('[data-fold]'), body = b && document.getElementById(b.getAttribute('aria-controls'));
  if (!body) return;
  if (open) issueOpen.add(b.dataset.fold); else issueOpen.delete(b.dataset.fold);
  b.setAttribute('aria-expanded', String(open));
  body.hidden = !open;
  card.classList.toggle('open', open);
}
/** The agent team's record on a card: what was decided, Claude's reasons, and the manager with its run. */
function fixLine(fix, way) {
  if (!fix) return '';
  const f = fixSaid(fix, way.tab === 'merged' || way.tab === 'closed', laterOf(fix));
  // The decision leads; Claude's reasons wait behind one tap.
  return '<div class="ifix"><p><b>' + esc(f.decision[0]) + '</b>' + (f.decision[1] && f.decision[1] !== f.decision[0] ? ' ' + esc(f.decision[1]) : '') + '</p>' + planLine(fix.plan) +
    (f.reasons.length ? '<details><summary>Details for a developer: the code</summary>' + f.reasons.map((x) => '<p><b>' + esc(x[0]) + '.</b> ' + esc(x[1]) + '</p>').join('') + '</details>' : '') +
    '<small class="muted">' + [f.manager ? 'Issue manager: ' + esc(f.manager) : '', when(fix.at), safeLink(fix.runUrl) ? outLink(fix.runUrl, 'The run') : ''].filter(Boolean).join(' · ') + '</small></div>';
}
/** An issue's diagram: one box for each step, in order, the step that goes wrong in red. Drawn as text. */
function diagramHtml(steps) {
  if (!Array.isArray(steps) || steps.length < 2) return '';
  const says = steps.map((s, i) => (i + 1) + '. ' + (s.where ? s.where + ': ' : '') + s.text + (s.wrong ? ' (this goes wrong)' : '')).join(' ');
  return '<ol class="idiagram" aria-label="' + esc('The issue in ' + steps.length + ' steps. ' + says) + '">' +
    steps.map((s) => '<li' + (s.wrong ? ' class="wrong"' : '') + '>' + (s.where ? '<b>' + esc(s.where) + '</b>' : '') + esc(s.text) + '</li>').join('') + '</ol>';
}
/**
 * The picture of an issue at the left of its card, as the prayer-robin console shows one (its issuePicture): the
 * screen before and after the fix, side by side with an arrow, each with its word on it, and a tap shows both full
 * size. Before is the screen as the picture job made it in the test world, or else the screenshot or picture a
 * person sent with the problem from help mode (own: the report's own first). After is the screen with the fix,
 * for a display fix. A side with no picture is a dashed box that says why. With no picture at all, the issue's
 * diagram. The pictures load by themselves for the signed-in admin (wirePictures).
 * The pictures of a fix are only under the pull request they are of (shown).
 */
function fixPictures(fix, issue, shown, steps, own) {
  const sent = (own || []).concat((fix && fix.pictures) || []).map((p) => p.screenshot ? { feed: p.id, what: 'screenshot' } : p.picture ? { feed: p.id, what: 'picture' } : null).filter(Boolean);
  // What each picture shows, in Claude's words on its card (card.beforeSays, card.afterSays; Caleb Koster, 2026-12-21, on
  // LAN-295: "This is what users see in the videos now... this is what they should see since the UI was changed on
  // ___"). A pair with its words needs no pull request: a video's old screen beside the app's screen now is one.
  const says = fix && fix.card && fix.card.beforeSays && fix.card.afterSays ? { before: fix.card.beforeSays, after: fix.card.afterSays } : null;
  const pair = fix && fix.beforeAfter && (shown || says);
  // A pair from the picture job wins; else what a person sent, which shows the problem as they saw it; else the job's one picture.
  const before = pair ? { fix: issue, what: 'before' } : sent[0] || (shown && fix && fix.before ? { fix: issue, what: 'before' } : null);
  const after = pair ? { fix: issue, what: 'after' } : null;
  if (!before && !after) return diagramHtml(steps);
  const key = 'shots:' + (issue || '') + ':' + (before && before.feed ? before.feed : 'fix');
  const img = (x) => x.fix ? '<img alt="" loading="lazy" data-fixpic="' + esc(x.fix) + '" data-what="' + x.what + '">' : '<img alt="" loading="lazy" data-feedpic="' + esc(x.feed) + '" data-what="' + x.what + '">';
  const box = (x, word, none) => x
    ? '<button type="button" class="shotbox" data-shots="' + esc(key) + '" aria-label="' + esc(word + ': show the pictures full size') + '">' + img(x) + '<span class="cap">' + word + '</span></button>'
    : '<div class="shotbox none"><span class="cap">' + word + '</span><small>' + esc(none) + '</small></div>';
  const said = pair && says ? says
    : { before: before ? (before.fix ? 'what was wrong, in the test world' : 'what the person sent with the problem') : '', after: 'with the fix' + (fix && fix.pr ? ', pull request ' + fix.pr : '') };
  // The words of each picture stand under it on the card face, not only in the full-size view.
  const under = (x, words) => pair && says ? '<figure class="shotsays">' + x + '<figcaption>' + esc(words) + '</figcaption></figure>' : x;
  // A report with no issue (an idea, noise, one the watch did not file yet): only what the person sent.
  if (!issue) return '<div class="shots" data-shotset="' + esc(key) + '" data-before="' + esc(said.before) + '">' + box(before, 'Sent', '') + '</div>';
  return '<div class="shots" data-shotset="' + esc(key) + '" data-before="' + esc(said.before) + '" data-after="' + esc(said.after) + '">' +
    under(box(before, 'Before', 'No picture of the problem.'), said.before) + '<span class="arrow" aria-hidden="true">→</span>' +
    under(box(after, 'After', shown && fix && fix.pr ? 'The fix changes no screen.' : 'The fix adds this picture.'), said.after) + '</div>';
}
/** Both pictures of a card at full size, side by side, in a dialog: the ones its small boxes show. */
function showShots(key) {
  const set = [...document.querySelectorAll('[data-shotset]')].find((x) => x.dataset.shotset === key);
  if (!set) return;
  let d = $('shotsdlg');
  if (!d) {
    d = document.createElement('dialog');
    d.id = 'shotsdlg';
    d.setAttribute('aria-label', 'The pictures, full size');
    d.addEventListener('click', (e) => { if (e.target === d || (e.target.closest && e.target.closest('[data-close-shots]'))) d.close(); });
    document.body.appendChild(d);
  }
  const fig = (box, word, what) => {
    const src = box && box.querySelector('img') && box.querySelector('img').src;
    return '<figure class="bigshot">' + (src ? '<a href="' + esc(src) + '" target="_blank" rel="noopener"><img src="' + esc(src) + '" alt="' + esc(word + ': ' + what) + '"></a>' : '<div class="shotbox none big"><small>' + esc(box ? box.textContent.replace(word, '').trim() : 'No picture.') + '</small></div>') +
      '<figcaption><b>' + esc(word) + '</b>' + (what ? ': ' + esc(what) : '') + '</figcaption></figure>';
  };
  const boxes = set.querySelectorAll('.shotbox');
  d.innerHTML = '<div class="bigtop"><b>The pictures</b><button type="button" data-close-shots aria-label="Close">×</button></div>' +
    (boxes.length < 2 ? '<div class="bigshots one">' + fig(boxes[0], 'Sent', set.dataset.before) : '<div class="bigshots">' + fig(boxes[0], 'Before', set.dataset.before) + fig(boxes[1], 'After', set.dataset.after)) + '</div>';
  d.showModal();
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-shots]');
  if (b) showShots(b.dataset.shots);
});
/**
 * What the fix changes for the people, in plain words, on the card of an issue with a fix of Claude's: the line the
 * issue manager wrote as "The fix" on its card (fix.json card.solution; the user-issues skill, "The card"). Caleb
 * Koster, 2026-12-15, on LAN-295: the card said only that pull request 1152 waits, and he had to ask Claude in the
 * card what the change was for. Only under the pull request the record is of (fixFor), and empty when the manager
 * wrote no words for it.
 */
function fixWords(fix) {
  const words = fix && fix.pr && fix.card && fix.card.solution;
  return words ? '<p class="ifixwords"><b>What the fix changes:</b> ' + esc(words) + '</p>' : '';
}
/**
 * Merge, on the card of an issue whose fix by Claude's agent team waits on a developer: one tap sends "merge it", and
 * the team makes the pull request ready and turns on auto-merge, so it merges when its checks pass
 * (scripts/user-issues.mjs, "Merge it"). Caleb Koster, 2026-12-15: every fix that waits on a developer has the
 * button, not only a screen change with its two pictures (2026-12-04). None while a check fails (the gate holds such
 * a fix whatever the word) or while a message to Claude on the issue waits for its answer.
 * docs/decisions/2026-12-15-every-fix-card-says-what-changes-and-can-merge.md.
 */
function mergeButton(issue, fix, notes) {
  const asked = (notes || []).some((n) => n.state === 'waiting' || n.state === 'working' || (n.local && n.state === 'sending'));
  return issue && fix && fix.pr && fix.decision === 'waits' && fix.reason !== 'checks' && !asked
    ? '<button type="button" class="primary" data-issuemerge="' + esc(issue) + '">Merge pull request ' + esc(fix.pr) + '</button>' : '';
}
/**
 * A user issue's face (pageFace.ts): what the person sees, why (proven or not), the fix (its pull request, what it
 * changes, proven or not), so far, and what to do now. The first sentence of each line Claude wrote; the page's own
 * words for So far and What to do. Also the face of a line's card and of a report's card on an issue (pageCards.ts,
 * pageReports.ts). r is the issue's row; record the team's record; shown the record when it is about the card's pull
 * request (fixFor); canMerge whether the card shows Merge pull request N (mergeButton).
 */
function issueFace(r, way, record, shown, notes, steps, canMerge) {
  const pr = way.pr && way.pr.number ? way.pr : null;
  const cause = r.issue && !r.closedAt ? causeOf(r, record) : null;
  const found = record && record.verdict && record.verdict !== 'unconfirmed' ? (record.card && record.card.known) || record.cause : '';
  const why = !cause ? firstSaid(r.known) : cause.state === 'none' ? ['No bug found. ', firstSaid(r.known), 'good']
    : cause.state === 'proven' ? ['Proven. ', firstSaid((record.card && record.card.known) || record.cause || r.known), 'good']
    : ['Not proven yet. ', firstSaid(found || r.known) || 'Claude did not read the code and the records yet.', 'bad'];
  const proof = pr && pr.state === 'open' ? fixProof(shown) : null;
  const change = firstSaid(shown && shown.card && shown.card.solution) || (pr && pr.title ? pr.title : '');
  const fix = pr ? [proof ? (proof.state === 'proven' ? 'Proven. ' : 'Not proven. ') : '', prLink(pr) + (pr.state === 'merged' ? ' merged' + (pr.mergedAt ? ' ' + when(pr.mergedAt) : '') + '.' : '.') + (change ? ' ' + esc(change) : ''), proof && proof.state === 'proven' ? 'good' : '']
    : way.tab === 'closed' ? (r.closedAt ? 'Closed ' + when(r.closedAt) + '.' : '')
    : planGoing(record) && !writesAgain(record) ? 'No fix yet. Claude proves the cause first.' : 'No fix yet.';
  // Where the issue is now, as dots (pageTrack.ts); What to do says the same.
  const t = r.issue ? trackFor(r.issue, { way, notes, fix: record, firstAt: r.firstAt, closedAt: r.closedAt, state: r.state }) : null;
  const todoArgs = { way, pr, fix: record, notes, issue: r.issue, canMerge, offer: offerOf(r.issue, notes), proven: pr ? !!(fixProof(record) && fixProof(record).state === 'proven') : undefined };
  const next = issueNext({ ...todoArgs, track: t });
  if (t) { const kept = TRACKS.get(r.issue); kept.todo = todoArgs; kept.todoSaid = next.todo; kept.next = next; }
  return {
    see: r.gone && !r.closedAt ? ['Does not show now.', firstSaid(r.problem) || r.title || ''] : firstSaid(r.problem) || r.title || '',
    why,
    fix,
    // A merged step of a pull request that GitHub says is open is not a merge (pageFace.ts issueSoFar).
    soFar: issueSoFar({ issue: r.issue, firstAt: r.firstAt, people: r.people, steps, notes, openPrs: openPrNumbers() }),
    // What to do, with a button when it asks the admin to send Claude known words (pageFace.ts issueNext).
    todo: todoHtml(r.issue, next),
    track: t ? trackHtml(r.issue, t) : '',
    dot: t ? trackDot(t) : '',
    // The picture (pageCardPicture.ts): its second scene is the fix only when there is one (a pull request).
    picture: issuePicture(r.issue, { fixed: !!pr, over: !!r.closedAt || !!r.gone })
  };
}
/** The pull requests as the page read them (sources/fixes.ts), or none before that. */
function readPrs() { return typeof fixData !== 'undefined' && fixData && fixData.state === 'ok' && fixData.data ? fixData.data.prs || [] : []; }
/** The numbers of the pull requests GitHub says are open. */
function openPrNumbers() { return readPrs().filter((p) => p.state === 'open').map((p) => Number(p.number)); }
/** When the pull request of a team's record merges by itself after a time (pageFace.ts mergesLater), or ''. */
function laterOf(fix) { return fix && fix.pr ? mergesLater(readPrs().find((p) => Number(p.number) === Number(fix.pr)), fix) : ''; }
/** How a fix that merges without a person merges, after the link to its pull request. */
const mergesAlone = (later) => (later ? mergesSaid(later) + ', without a person.' : 'merges without a person when its checks pass.');
function userIssueCard(r, way, tab, notes, fixes, diagrams) {
  const record = r.issue && fixes ? fixes[r.issue] || null : null;
  const source = issueSource(r.keys);
  const pr = way.pr;
  const shown = fixFor(record, pr);
  const words = fixWords(shown);
  // Its pull request is there: a person can still read or merge it while Claude acts on their words.
  const held = way.tab === 'you' || (way.tab === 'nofix' && !!pr);
  // A merged pull request that names the issue while Linear still has it open: a part of the work, not the fix.
  const partSaid = () => way.part ? prLink(way.part) + ' merged as a part of the work. ' + esc(r.issue) + ' is still ' + esc(r.state || 'open') + '.' : '';
  const solution = {
    // The plain words of the fix lead; the pull request's own title, written for a developer, only when Claude wrote none.
    you: () => pr ? words + prLink(pr) + ' waits on a developer\'s merge.' + (!words && pr.title ? '<br><small class="muted">' + esc(pr.title) + '</small>' : '') + (record && record.plan && planGoing(record) ? '<br><small class="muted">After the merge: ' + esc(record.plan.next) + '</small>' : '') : noFixSaid(record),
    claude: () => words + prLink(pr) + ' ' + mergesAlone(mergesLater(pr, record)) + (!words && pr && pr.title ? '<br><small class="muted">' + esc(pr.title) + '</small>' : ''),
    merged: () => words + (pr ? 'Fixed in ' + prLink(pr) + (pr.mergedAt ? ', merged ' + when(pr.mergedAt) : '') + '.' : 'The fix merged.') + ' The issue is ' + esc(r.state || 'open') + '.',
    nofix: () => pr ? words + prLink(pr) + ' is open, and Claude works on it now.' : planGoing(record) ? (writesAgain(record) ? 'Claude writes the fix again. ' : 'Claude proves the cause first, then writes the fix. ') + esc(planSaid(record.plan).when) + '.' : way.part ? '' : 'No pull request names ' + esc(r.issue) + '. <small class="muted">The page reads open ones, and ones merged in the last 14 days.</small>',
    open: () => fixData && fixData.state === 'error' ? '<span class="bad">Could not read the pull requests: ' + esc(fixData.error) + '</span>' : '<span class="muted">Reading the pull requests…</span>',
    closed: () => !r.issue ? (pr && pr.number ? prLink(pr) + ' fixed it before the watch saw it' + (r.fixedAt ? ', ' + when(r.fixedAt) : '') + '.' : 'A change on main fixed it before the watch saw it.')
      : (pr && pr.number ? 'Fixed in ' + prLink(pr) + '. ' : 'No pull request named. ') + 'Closed ' + when(r.closedAt) + '.'
  }[way.tab]();
  const keys = (r.keys || []).slice(0, 3).map((k) => '<code>' + esc(k) + '</code>').join('<br>') + ((r.keys || []).length > 3 ? '<br><small class="muted">and ' + num(r.keys.length - 3) + ' more</small>' : '');
  const cause = r.issue && !r.closedAt ? causeOf(r, record) : null;
  const proof = r.issue && !r.closedAt ? fixProof(shown) : null;
  const seen = [r.people ? num(r.people) + (Number(r.people) === 1 ? ' person' : ' people') : '', 'First seen ' + when(r.firstAt), cause ? cause.words : '', proof ? proof.words : '', way.tab === 'claude' ? (mergesLater(pr, record) ? 'The fix ' + mergesSaid(pr.mergesAt) : 'The fix merges when its checks pass') : esc(stepWords(ISSUE_STEPS, way.at))].filter(Boolean).join(' · ');
  // The watch's first idea of a fix, written before anyone read the code, stands under Claude's own words only when
  // Claude wrote the card (LAN-380 showed a stale "Find why the phone's push registration fails" under a proven cause).
  const fixIdea = r.solution && (r.carded || !record) ? '<small class="muted">' + esc(r.solution) + '</small>' : '';
  // Next: the pull request when there is one, else what Claude says fixes it, else what the page knows.
  // With no pull request and a plan to prove the cause: what Claude does next, and when.
  // The problem is not on the page now (pageFixes.ts goneIssues): said first, so old words under it read as history.
  const gone = r.gone ? '<p class="inext"><b>' + esc(goneSaid(r, pr)) + '</b></p>' : '';
  const next = gone + (pr && pr.number ? solution : (way.part ? '<p class="inext">' + partSaid() + '</p>' : '') + (planGoing(record) ? planLine(record.plan) + fixIdea
    : way.tab === 'you' ? solution + (record && record.why ? '' : fixIdea) : r.solution ? esc(r.solution) : solution));
  const pics = fixPictures(record, r.issue, !!shown, r.issue && diagrams ? diagrams[r.issue] : null);
  const fix = fixLine(shown, way);
  // A pull request with a conflict cannot merge: no Merge button then, only Review (LAN-295, 2026-12-16).
  const merge = held && !(pr && pr.conflict) ? mergeButton(r.issue, shown, notes && r.issue ? notes[r.issue] : null) : '';
  const kv = (label, html) => html ? '<div><h5 class="imh">' + esc(label) + '</h5>' + html + '</div>' : '';
  const card = r.issue || 'keys:' + ((r.keys || [])[0] || '');
  const ud = userIssuesData();
  return issueCard({
    face: issueFace(r, way, record, shown, notes && r.issue ? notes[r.issue] || [] : [], ud && ud.steps && r.issue ? ud.steps[r.issue] : [], !!merge),
    card, tab: way.tab, claude: way.claude, mine: way.mine, hidden: !onTab(way, tab),
    // Folded to its line until the admin opens it: the number, title, the line under the title, the product area and who acts next.
    // The claim stays in the card's tags; Open in Linear is a button in the card.
    fold: { open: issueOpen.has(card), num: r.issue || '', area: source },
    tags: claimTag(r.issue),
    title: r.title || (r.keys || [])[0] || 'A problem with no name',
    meta: seen,
    pill: [way.pill, way.level],
    short: {
      lines: [
        ['Wrong', r.problem ? '<p>' + esc(r.problem) + '</p>' : keys],
        cause ? [cause.label, cause.html] : ['Known', r.known ? '<p>' + esc(r.known) + '</p>' : ''],
        ['Also found', r.carded && r.also ? '<p>' + esc(r.also) + '</p>' : ''],
        // Whether Claude proved that its fix works, and how (fixProof): beside the cause, before the Merge button.
        proof ? [proof.label, proof.html] : ['Fix', ''],
        ['Next', next],
        // What the after-merge check found: fixed and proven, maybe, or still a problem (pageMergeChecks.ts).
        ...(r.issue && mergeCheckLine(r.issue) ? [mergeCheckLine(r.issue)] : [])
      ],
      // A change of Claude's that waits on a developer: one tap merges it (mergeButton).
      bar: claimButton(r.issue, !!r.closedAt) + closeButton(r.issue, !!r.closedAt) + merge +
        (held && pr && pr.number ? outLink(safeLink(pr.url) || PR_URL + pr.number, 'Review pull request ' + esc(pr.number), 'button' + (merge ? '' : ' dark')) : '') +
        (way.tab === 'claude' && pr && pr.number ? outLink(safeLink(pr.url) || PR_URL + pr.number, 'Open pull request ' + esc(pr.number), 'button') : '') +
        (r.issue ? '<a class="button" href="#g/issues/' + esc(encodeURIComponent(r.issue)) + '">Open ' + esc(r.issue) + '</a>' : ''),
      more: '<div class="iprog">' + stepsHtml(ISSUE_STEPS, way.at) + '</div>' +
        kv('What happened', r.context ? '<p>' + esc(r.context) + '</p>' : '') +
        kv('Records', (r.issue && r.state ? '<p>Issue: ' + esc(r.state) + '</p>' : '') + '<p>' + keys + '</p>') +
        kv('What Claude did', fix)
    },
    pics,
    talk: issueTalk(r, notes),
    flow: r.issue,
    record: issueRecord(r.issue, r.firstAt ? { at: r.firstAt, who: 'The watch', said: 'found the problem' } : null, [way.pill, way.level])
  });
}
/** An issue's steps on its card (pageSteps.ts): what the watch and Claude did, who did what on the card, and Claude's answers. */
function issueRecord(issue, found, turn) {
  if (!issue) return '';
  const ud = userIssuesData();
  const talks = ud && ud.notes ? ud.notes[issue] : [];
  return timelineHtml(issueTimeline(ud && ud.steps ? ud.steps[issue] : [], cardRecord(ud ? ud.records : [], issue, SENDS, 'issue:' + issue, found), issue, talks), turn);
}
/**
 * The talk on a user issue's card: each instruction an admin sent with Claude's answer under it, then,
 * while the issue is open, the box to send one. Nothing before the database keeps instructions.
 * at names the box's place, so the same issue's box on a line's card (pageCards.ts) has its own id.
 */
/**
 * Who wrote a note: the admin the page's records name, or a developer's Claude thread with the GitHub login that sent
 * it (docs/decisions/2026-12-14-a-claude-thread-steers-the-fix-team.md), or Claude's own look at the tutorial films.
 */
const noteBy = (n, records) => (n.claude ? 'Claude\'s look at the tutorial films' : n.thread ? 'Claude thread of ' + n.thread : saidBy(records, 'user_issue_note', n.text));
function issueTalk(r, notes, at) {
  if (!r.issue || !notes) return '';
  const list = notes[r.issue] || [];
  // A message sent from this page that the server does not hold yet (pageSends.ts notesWithSends): sending, or refused.
  const talk = list.map((n, i) => {
    if (n.local && n.state === 'sending') return '<p class="said you sending">' + esc(n.text) + '</p><small class="you sending">Sending…</small>';
    if (n.local && n.state === 'refused') return '<p class="said you refused">' + esc(n.text) + '</p><small class="you">Not sent</small>' +
      '<div class="said claude refused" role="alert"><p>' + esc('Not sent: ' + n.error + ' Your words are back in the box. Send them again.') + '</p></div><small></small>';
    // Claude owes an answer: under the words, that Claude got them, and its run's stages live (pageLive.ts), in the place of the answer.
    if (liveWanted(n)) {
      const by = n.local ? 'You' : noteBy(n, userIssuesData() && userIssuesData().records);
      return '<p class="said you wait">' + esc(n.text) + '</p><small class="you">' + esc(by) + ' · ' + when(n.at) + '</small>' + liveHtml(r.issue, n, startedFor('issue:' + r.issue, n)) + '<small></small>';
    }
    const where = n.pr ? ' · ' + outLink(PR_URL + n.pr, 'PR ' + esc(n.pr)) : n.state !== 'answered' && n.state !== 'waiting' && safeLink(n.runUrl) ? ' · ' + outLink(n.runUrl, 'The run') : '';
    const said = n.state === 'waiting' ? (n.local ? 'Sent. ' : '') + (startedFor('issue:' + r.issue, n) ? STARTS_SAID : 'Claude reads it at the next run of the watch, ' + watchSaid() + '.') : noteSaid(n);
    const ud = userIssuesData(), by = n.local ? 'You' : noteBy(n, ud && ud.records);
    // The steps Claude took on it (pageSteps.ts), from the instruction to the answer.
    const steps = n.local ? [] : stepsBetween(ud && ud.steps ? ud.steps[r.issue] : [], r.issue, n.at, n.answeredAt);
    return '<p class="said you">' + esc(n.text) + '</p><small class="you">' + esc(by) + ' · ' + when(n.at) + '</small>' + (steps.length ? tlineHtml(steps) : '') +
      '<div class="said claude">' + saidHtml(said) + '</div><small>Claude' + (n.answeredAt ? ' · ' + when(n.answeredAt) : '') + where + '</small>' +
      (offerShown(list, i) && !draftGone(r.issue) ? offerHtml(r.issue, n.offer) : '');
  }).join('');
  const id = esc(r.issue), busy = list.some((n) => n.local && n.state === 'sending');
  // The box is on every card, also when Linear closed the issue: an instruction opens it again in Linear
  // (docs/decisions/2026-11-26-the-live-check-decides-and-linear-follows.md).
  return (talk ? '<div class="talk">' + talk + '</div>' : '') +
    '<div class="tell"><textarea id="uin-' + (at ? esc(at) + '-' : '') + id + '" maxlength="2000" rows="3" aria-label="Your words to Claude"' + (busy ? ' readonly' : '') + ' placeholder="' + (list.length ? 'Send another message…' : 'Ask Claude, or tell it what to do…') + '"></textarea>' +
      '<small>' + (r.closedAt ? 'Sending it opens ' + id + ' again. ' : '') + (startsNow() ? 'Claude starts on it when you send it.' : 'Claude reads it at the next run of the watch, ' + watchSaid() + '.') + '</small><button type="button" class="primary" data-uinote="' + id + '"' + (busy ? ' disabled aria-busy="true">Sending…' : '>Send to Claude') + '</button></div>';
}
/**
 * A change Claude's answer found and did not make (docs/decisions/2026-12-14-claude-chooses-the-steps-for-each-message.md):
 * under the newest answer only, while no message after it waits. The tap sends it back to Claude as a message.
 */
function offerShown(list, i) {
  const n = list[i];
  return !!(n && n.state === 'answered' && n.offer && i === list.length - 1);
}
/**
 * Whether the issue's draft fix closed without a merge: a change offered to that draft is then out of date (LAN-539,
 * 2026-12-22). False until the page has read the pull requests (every open one, and those merged in the last days).
 */
function draftGone(issue) {
  const prs = fixData && fixData.state === 'ok' && fixData.data ? fixData.data.prs : null, ud = userIssuesData();
  const n = ud && ud.fixes && ud.fixes[issue] && ud.fixes[issue].decision === 'waits' ? Number(ud.fixes[issue].pr) : 0;
  return !!(prs && n && !prs.some((p) => Number(p.number) === n));
}
/** The change Claude's newest answer offers on an issue and still waits for a yes, or ''. What to do then asks for it. */
function offerOf(issue, notes) {
  const list = notes || [], i = list.length - 1;
  return offerShown(list, i) && !draftGone(issue) ? String(list[i].offer) : '';
}
function offerHtml(issue, offer) {
  return '<div class="ioffer"><p>' + esc(offer) + '</p><button type="button" class="primary" data-uioffer="' + esc(issue) + '">Make this change</button></div>';
}
/** A place in the code as a link to that file on main, at its line. */
function placeLink(place) {
  const m = /^([A-Za-z0-9_@.()[\]\/-]+?)(?::([0-9]+))?$/.exec(String(place));
  return m ? outLink('https://github.com/genesis-ai-dev/langquest-next/blob/main/' + m[1].split('/').map(encodeURIComponent).join('/') + (m[2] ? '#L' + m[2] : ''), '<code>' + esc(place) + '</code>') : '<code>' + esc(place) + '</code>';
}
/** The research team has its own page (pageResearch.ts): a line under the cards says so. */
const researchPointer = () => '<p class="iresearch muted">What the research team found, also the same mistake in other places, is on <a href="#g/research">Research</a>.</p>';
function userIssuesHtml(raw) {
  const d = { ...raw, notes: notesWithSends(raw.notes, SENDS) };
  const prs = fixData && fixData.state === 'ok' && fixData.data ? fixData.data.prs : null;
  const claims = mineClaims();
  const rows = (d.issues || []).map((r) => ({ r, way: claimedWay(issueWay(r, prs, r.issue && d.notes ? d.notes[r.issue] : null, r.issue && d.fixes ? d.fixes[r.issue] : null), r.issue, claims) }));
  const unlisted = unlistedIssues(d);
  let t = issueTabs(rows.map((x) => x.way), issueTab, unlisted);
  // A card a link opened stays in view when the tab it opened in empties: before the pull requests are read, Open holds
  // every issue, and their answer moves each one to its own tab (pageCards.ts markedCard).
  const marked = issueTab && !t.count[issueTab] && typeof markedCard !== 'undefined' && markedCard && Date.now() - markedAt < MARK_MS ? rows.find((x) => (x.r.issue || 'keys:' + ((x.r.keys || [])[0] || '')) === markedCard) : null;
  if (marked) { issueTab = marked.way.tab; t = issueTabs(rows.map((x) => x.way), issueTab, unlisted); }
  const stats = '<div class="stats">' + stat(num(t.count.all - t.count.closed), 'open', t.count.all > t.count.closed ? 'warn' : '', NOW) + stat(num(t.count.closed), 'closed', '', '90 days') +
    stat(num(d.fixed), 'of the closed: already fixed when seen', '', '90 days') + stat(num(d.noiseWeek), 'judged noise', '', LAST_WEEK) +
    stat(d.last ? when(d.last.at) : 'never', 'last look', d.last && d.last.outcome !== 'ok' ? 'bad' : '', d.last ? d.last.outcome : '') + '</div>';
  if (!rows.length) return stats + '<p class="muted">No issues in the last 90 days.</p>' + researchPointer();
  // The timeline (pageIssueLine.ts) draws these issues; a card opened over it comes from the card list, hidden under it.
  ilIssues = rows; ilTab = t.tab; ilNotes = d.notes || {};
  if (marked && ilMode === 'line' && ilMarked !== markedAt) { ilMarked = markedAt; setTimeout(() => ilOpen(markedCard), 0); }
  return stats + '<div class="issues"><div class="il-top"><div class="itabs" role="group" aria-label="Issues by state">' +
    ISSUE_TABS.filter((x) => (x[0] !== 'open' || t.count.open) && (x[0] !== 'mine' || claims)).map((x) =>
      '<button type="button" data-itab="' + x[0] + '" aria-pressed="' + (x[0] === t.tab) + '">' + esc(x[1]) + '<span class="count">' + num(t.count[x[0]]) + '</span></button>').join('') + '</div>' + ilSwitch() + '</div>' + decisionsSaid(rows.map((x) => ({ issue: x.r.issue, way: x.way }))) + ilFrame() +
    // Claimed by you with no claim: the page never opens on it (issueTabs), so it says so only when the admin taps it.
    (claims ? '<p class="muted" data-inone hidden>You have claimed no open issue. Tap Claim on an issue\'s card, and it shows here.</p>' : '') +
    '<div class="icards"' + (ilMode === 'line' ? ' hidden' : '') + '>' + rows.map((x) => userIssueCard(x.r, x.way, t.tab, d.notes, d.fixes, d.diagrams)).join('') + '</div></div>' + lessonsHtml(d.lessons) + researchPointer();
}
/**
 * The rules Claude learned from the admins' answers (sources/ops.ts AgentLesson): every run of the issue manager
 * starts with them, so an admin reads them here and removes a wrong one.
 */
function lessonsHtml(lessons) {
  if (!Array.isArray(lessons)) return '';
  return '<details class="resolved lessons"><summary><b>What Claude learned from your answers</b><span class="muted">' + (lessons.length ? num(lessons.length) + (lessons.length === 1 ? ' rule' : ' rules') : 'none yet') + '</span></summary>' +
    (lessons.length ? '<ul class="lsn">' + lessons.map((l) => '<li><p>' + esc(l.text) + '</p><small class="muted">' + when(l.at) + (l.issue ? ' · from ' + esc(l.issue) : '') + '</small>' +
      '<button type="button" data-lessonoff="' + esc(l.id) + '">Remove</button></li>').join('') + '</ul>'
      : '<p class="muted">When you tell Claude what to do on an issue, Claude writes one rule from your words here, and follows it on later issues.</p>') + '</details>';
}
// Remove on a rule Claude learned: later runs no longer start with it.
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-lessonoff]');
  if (b) perform({ kind: 'agent-lesson-remove', id: b.dataset.lessonoff }, b);
});
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-itab]');
  const box = b && b.closest('.issues');
  if (!box) return;
  issueTab = b.dataset.itab;
  holdLetGo(box);
  for (const x of box.querySelectorAll('[data-itab]')) x.setAttribute('aria-pressed', String(x === b));
  for (const c of box.querySelectorAll('.icard[data-tab]')) c.hidden = !onTab({ tab: c.dataset.tab, claude: c.dataset.claude, mine: c.dataset.mine }, issueTab);
  const none = box.querySelector('[data-inone]');
  if (none) none.hidden = issueTab !== 'mine' || !!box.querySelector('.icard[data-mine]');
});
// The line of a folded card opens it, and folds it again.
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-fold]');
  if (b) foldSet(b.closest('.icard'), b.getAttribute('aria-expanded') !== 'true');
});
// Copy on a block of code in Claude's answer: the command, as Claude wrote it.
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-copy-code]');
  const code = b && b.parentElement.querySelector('code');
  if (!code || !navigator.clipboard) return;
  navigator.clipboard.writeText(code.textContent).then(() => { b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 1500); }, () => say('The code was not copied. Select it and copy it.', 'red'));
});
// "Tell Claude what to do" on a user issue: an instruction for the watch's next run.
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-uinote]');
  if (!b) return;
  // The box next to the button: the same issue can have a box on its line's card too.
  const box = (b.closest('.tell') || document).querySelector('textarea');
  const text = String((box || {}).value || '').trim();
  if (!text) { say('Write what Claude must do first.', 'red'); sayAt(b, 'Write what Claude must do first.', 'red'); return; }
  perform({ kind: 'user-issue-note', issue: b.dataset.uinote, text: text.slice(0, 2000) }, b, { talk: { key: 'issue:' + b.dataset.uinote, text: text.slice(0, 2000), box: box && box.id } });
});

// "Make this change" under Claude's answer: the change it named, sent back to it as a message, from the card's box.
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-uioffer]');
  if (!b) return;
  const said = b.parentElement && b.parentElement.querySelector('p');
  const text = ('Make this change: ' + String(said ? said.textContent : '').trim()).slice(0, 2000);
  const box = (b.closest('.icard') || document).querySelector('.tell textarea');
  perform({ kind: 'user-issue-note', issue: b.dataset.uioffer, text }, b, { talk: { key: 'issue:' + b.dataset.uioffer, text, box: box && box.id } });
});
// The button of What to do on a card's face (pageFace.ts askButton): the words the line asks for, sent to Claude as a
// message on the issue. The box keeps what the admin wrote in it.
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-faceask]');
  if (!b) return;
  const text = String(b.dataset.text || '').trim().slice(0, 2000);
  if (text) perform({ kind: 'user-issue-note', issue: b.dataset.faceask, text }, b, { talk: { key: 'issue:' + b.dataset.faceask, text, box: null } });
});

// ---- a question about a tutorial video (sources/videos.ts AdminItem), in the same card ----
const ADMIN_KIND = { approve: 'Suggestion', appFix: 'App fix', fixFailed: 'Change not made', fixed: 'Fixed', held: 'Film held', fails: 'Film fails', reply: 'Reply to post', comment: 'New comment', screen: 'Screen changed', publish: 'Publish', connect: 'Channel', empty: 'No videos', paused: 'Paused' };
/** Where each kind of card comes from. */
const ADMIN_FROM = { approve: 'Claude\'s look at 10:00 UTC', appFix: 'You said Fix it', fixFailed: 'Claude\'s fix run', fixed: 'Claude\'s fix run', held: 'The frame check on the new film', fails: 'The nightly filming', reply: 'A comment on YouTube', comment: 'A comment on YouTube', screen: 'A change merged into main' };
/** What the start of each kind of card did, in the card's record after its source (ADMIN_FROM). */
const ADMIN_FOUND = { fixFailed: 'stopped before the change was made', held: 'held it back', fails: 'could not film the video', reply: 'came in', comment: 'came in', screen: 'changed a screen in the video' };
const inputSaid = (i) => '<li><small>' + esc(i.kind === 'comment' ? 'Comment' : i.kind === 'code' ? 'Code change' : 'Note') + ' · ' + when(i.at) + '</small><br>' + esc(i.english || i.text) + '</li>';
/**
 * The steps of an instruction on a video: those Claude chose for it (fix.steps, scripts/chosen-steps.mjs planChanges),
 * and nothing before it chose them (docs/decisions/2026-12-26-a-list-of-next-steps-holds-only-claudes-own.md). The
 * tests and the test film show only when a change waits on them.
 */
function videoSteps(ins, started, now) {
  const fix = ins.fix, open = !!fix && fix.state === 'open';
  const plan = fix && Array.isArray(fix.steps) ? fix.steps : [];
  // Claude chooses the steps in the first minutes of its run. With none after that, the page knows only that it works.
  const chooses = !fix || (now || Date.now()) - Date.parse(fix.at) < 180000;
  const own = plan.length ? plan.map((p) => ({ words: p.words, state: open ? 'done' : p.state }))
    : open ? [] : [{ words: chooses ? 'Claude reads your words and chooses the steps' : 'Claude works on your message', state: fix || started ? 'running' : 'waiting', startedAt: fix ? fix.at : null }];
  return open ? own.concat([{ words: 'The tests and a test film check the change, then it merges', state: 'running', startedAt: fix.at }]) : own;
}
/** Where Claude is with an instruction on a video, as every chat shows it (pageWork.ts). started: its run started at once. */
function videoWork(ins, started) {
  const fix = ins.fix, plan = fix && Array.isArray(fix.steps) && fix.steps.length > 0;
  const pr = fix && fix.pr ? outLink(PR_URL + fix.pr, 'PR ' + esc(fix.pr)) : fix && safeLink(fix.run) ? outLink(fix.run, 'Watch the run on GitHub') : '';
  const usual = usualMs(((VIDEOS && VIDEOS.changes) || []).filter((c) => c.state === 'merged').map((c) => ({ at: c.asked, answeredAt: c.at, claude: c.by === 'claude' })));
  return '<div class="ilive" role="status" aria-live="polite">' + workGot('Sent', ins.at) + (plan && fix.kind ? '<p class="lkind">' + esc('Claude reads this as ' + fix.kind.replace(/[.!?]+$/, '') + '.') + '</p>' : '') +
    (fix && fix.note ? '<p class="lkind">' + esc(fix.note) + '</p>' : '') +
    '<p class="lnow">' + esc(!fix ? (started ? STARTS_SAID : 'Claude starts on it at its next fix run, ' + fixRunSaid() + '.') : fix.state === 'open' ? FIX_STATE.open : plan ? 'Claude does these steps now.' : 'Claude works on it now.') + '</p>' +
    // The usual time is that of a change to the video, so it shows only once there is one.
    workSteps(videoSteps(ins, started)) + workWait(ins.at, fix && fix.state === 'open' ? usual : null) + (pr ? '<p class="lfoot">' + pr + '</p>' : '') + '</div>';
}
/** The admin's words, then where Claude is with them: the state of its change, its note, and its pull request or run. */
function talkHtml(ins, send, sendKey) {
  // A message sent from this card that the server does not hold yet: sending, or refused with the reason.
  if (send && send.state === 'sending') return '<div class="talk"><p class="said you sending">' + esc(send.text) + '</p><small class="you sending">Sending…</small></div>';
  if (send && send.state === 'refused') return '<div class="talk"><p class="said you refused">' + esc(send.text) + '</p><small class="you">Not sent</small>' +
    '<div class="said claude refused" role="alert"><p>' + esc('Not sent: ' + send.error + ' Your words are back in the box. Send them again.') + '</p></div></div>';
  if (!ins) return '';
  const fix = ins.fix, by = send ? 'You' : saidBy(VIDEOS && VIDEOS.records, 'tutorial_note', ins.text);
  if (ins.looked && (!fix || fix.state === 'working' || fix.state === 'open')) return '<div class="talk"><p class="said you wait">' + esc(ins.text) + '</p><small class="you">' + esc(by) + ' · ' + when(ins.at) + '</small>' + videoWork(ins, startedFor(sendKey, ins)) + '</div>';
  const answer = fix ? FIX_STATE[fix.state] || fix.state
    : 'Claude reads it at its next run.';
  const where = fix && fix.pr ? ' · ' + outLink(PR_URL + fix.pr, 'PR ' + esc(fix.pr)) : fix && safeLink(fix.run) ? ' · ' + outLink(fix.run, 'The run') : '';
  return '<div class="talk"><p class="said you">' + esc(ins.text) + '</p><small class="you">' + esc(by) + ' · ' + when(ins.at) + '</small>' +
    '<div class="said claude">' + saidHtml(answer + (fix && fix.note ? '\n\n' + fix.note : '')) + '</div><small>Claude' + (fix && fix.at ? ' · ' + when(fix.at) : '') + where + '</small></div>';
}
/** Fix it, and the box beside it: "Ask me before it merges" holds the fix for the admin's yes. */
function fixItButton(id, label, primary) {
  return '<span class="vfixapp"><button type="button"' + (primary ? ' class="primary"' : '') + ' data-fixapp="' + esc(id) + '">' + esc(label) + '</button>' +
    '<label class="vask"><input type="checkbox" data-askfirst="' + esc(id) + '"> Ask me before it merges</label></span>';
}
function suggestionSide(s, fixApp) {
  // A change in the app: Fix it (the agent team writes it, and it merges on the rules), or only an issue in Linear for a person.
  return '<p class="ibtns">' + (fixApp ? fixItButton(s.id, 'Fix it', true) +
      '<button type="button" data-sg="' + esc(s.id) + '" data-decision="accept" data-kind="' + esc(s.kind) + '">Only file an issue</button>'
      : '<button type="button" class="primary" data-sg="' + esc(s.id) + '" data-decision="accept" data-kind="' + esc(s.kind) + '">Accept</button>') +
    '<button type="button" data-sg="' + esc(s.id) + '" data-decision="reject">Reject</button></p>' +
    '<details><summary>Edit</summary><label for="sg-' + esc(s.id) + '">What to change</label><textarea id="sg-' + esc(s.id) + '" maxlength="4000" rows="6">' + esc(s.detail) + '</textarea>' +
    '<p><button type="button" data-sg="' + esc(s.id) + '" data-decision="edit">Save</button></p></details>';
}
/** A comment as its writer's words, in English, with the words as written folded under it and the way to it on YouTube. */
function commentSaid(a) {
  const r = a.reply;
  return '<p class="vsaidby">' + vicon('comment') + 'A viewer wrote' + (a.at ? ', ' + when(a.at) : '') + ' · <a href="' + esc(r.link) + '" target="_blank" rel="noopener noreferrer">See it on YouTube</a></p>' +
    '<blockquote class="vsaid">' + esc(r.comment) + (r.original ? '<details><summary>As written</summary>' + esc(r.original) + '</details>' : '') + '</blockquote>';
}
/**
 * The reply Claude suggests, for the admin to change, and the two steps: copy it and open the comment on YouTube (the
 * admin posts it there: nothing is posted from this page), then say what became of it. The card leaves when they do.
 */
function replyBox(a) {
  const r = a.reply, id = esc(r.id);
  return '<div class="vreply"><label for="rp-' + id + '">Your reply</label><textarea id="rp-' + id + '" maxlength="2000" rows="4">' + esc(r.text) + '</textarea>' +
    (r.english ? '<small>In English: ' + esc(r.english) + '</small>' : '') +
    '<div class="vsteps"><button type="button" class="primary" data-reply-copy="' + id + '" data-href="' + esc(r.link) + '"><span class="n">1</span>Copy the reply and open YouTube</button>' +
    '<div class="pair"><button type="button" data-reply-done="' + id + '" data-done="posted"><span class="n">2</span>Done</button>' +
    '<button type="button" data-reply-done="' + id + '" data-done="none">No reply needed</button></div></div></div>';
}
/** For a change Claude could not make: the same change again, as an instruction that names it in full. */
function retryButton(a, primary) {
  return a.retry && a.instruct && !a.instructed ? '<button type="button" class="vretry' + (primary === false ? '' : ' primary') + '" data-retry="' + esc(cardId(a)) + '">' + vicon('now') + 'Try again</button>' : '';
}
/**
 * A fix in the app (Fix it): what the agent team changed, the screen before and after when it kept them, its newest
 * answer, why it waits on the admin when it does, then Merge (the instruction "merge it" on its issue, as on a user
 * issue's card) only then, and the box to tell it more ("ask me first", "change the word to ..."). The chain itself
 * is in the card's steps and record.
 */
function appSide(a) {
  const x = a.app, issue = x.issue ? esc(x.issue) : '';
  const pics = !issue ? '' : x.after ? '<div class="ifixpics">' + [['before', 'Before the fix'], ['after', 'After the fix']].map((w) =>
      '<figure><figcaption>' + w[1] + '</figcaption><img alt="The screen ' + w[0] + ' the fix" data-fixpic="' + issue + '" data-what="' + w[0] + '"></figure>').join('') + '</div>'
    : x.before ? '<figure><figcaption>The problem on the screen</figcaption><img alt="The screen where the problem shows" data-fixpic="' + issue + '" data-what="before"></figure>' : '';
  const answer = x.answer ? '<div class="said claude">' + saidHtml(x.answer) + '</div><small>Claude\'s agent team</small>' : '';
  const see = x.pr ? '<a class="button" href="' + esc(PR_URL + x.pr) + '/files" target="_blank" rel="noopener noreferrer">See the change</a>' : '';
  const merge = x.stage === 'yours' && issue ? '<p class="ibtns"><button type="button" class="primary" data-appmerge="' + issue + '">Merge</button>' + see + '</p>' : see ? '<p class="ibtns">' + see + '</p>' : '';
  const ask = x.askFirst && x.stage !== 'yours' && x.stage !== 'merged' && x.stage !== 'filming' && x.stage !== 'filmed' ? '<small>You asked to see the change before it merges.</small>' : '';
  const tell = !issue || x.stage === 'filmed' ? '' : '<div class="tell"><textarea maxlength="2000" rows="3" aria-label="What Claude must do" placeholder="' +
      (x.stage === 'yours' ? 'Tell Claude what to change first…' : 'Tell Claude more, or say: ask me first…') + '"></textarea>' +
    '<small>Claude\'s agent team reads it at its next run (every 15 minutes).</small><button type="button"' + (x.stage === 'yours' ? '' : ' class="primary"') + ' data-uinote="' + issue + '">Send to Claude</button></div>';
  return pics + answer + ask + merge + (x.stage === 'yours' && tell ? '<details><summary>Tell Claude what to change first</summary>' + tell + '</details>' : tell);
}
/** "Fix it in the app", for a change to the video that failed because its cause is in the app. */
function fixAppButton(a, primary) {
  return a.kind === 'fixFailed' && a.fixApp ? fixItButton(a.fixApp, 'Fix it in the app', !!primary) : '';
}
/** "Keep the video as it is", for a change Claude could not make: the problem ends with no change, and its card and issue go. */
function keepButton(a) {
  return a.keep && !a.instructed ? '<button type="button" data-keep="' + esc(a.keep) + '">Keep the video as it is</button>' : '';
}
/**
 * Why Claude stopped (sources/videos.ts stopped): the reason in bold, what happened, Claude's own plain words, and
 * the technical note folded under Details. Never only "Claude could not make the change" (docs/card-words.md).
 */
function stoppedHtml(x, link) {
  const run = safeLink(link) ? '<p>' + outLink(link, 'The run that tried the change') + '</p>' : '';
  return '<p class="setup"><b>' + esc(x.label) + '.</b> ' + esc(x.says) + '</p>' + (x.plain ? '<p class="setup">' + esc(x.plain) + '</p>' : '') +
    (x.technical || run ? '<details class="vtech"><summary>Details for a developer</summary>' + (x.technical ? '<p class="setup">' + esc(x.technical) + '</p>' : '') + run + '</details>' : '');
}
/**
 * Where a card's video is in the grid of squares above (pageLists.ts): its language's row and its column, as a
 * button that shows that square. Null when the card is about no one video.
 */
function squareOf(a) {
  if (!VIDEOS || !a.tutorial || !a.language) return null;
  const row = VIDEOS.videos.filter((v) => v.language === a.language);
  const i = row.findIndex((v) => v.tutorial === a.tutorial);
  return i < 0 ? null : { language: a.language, i, n: row.length, cls: videoSquares(VIDEOS).get(a.tutorial + '/' + a.language) };
}
function squareChip(a) {
  const q = squareOf(a);
  return q ? '<button type="button" class="link vsquare" data-square="' + esc(q.language) + '" data-sqi="' + q.i + '">' +
    '<i class="vsqi ' + q.cls + '" aria-hidden="true"></i>Square ' + num(q.i + 1) + ' of ' + num(q.n) + ' in the ' + esc(languageName(q.language)) + ' row</button>' : '';
}
/**
 * Where to watch the film a card is about (sources/videos.ts Watch): one row for each film, its name, then a link for
 * each time the card is about (the frame check's wrong stills), or one from the start. Each opens in a new tab.
 */
function watchHtml(w) {
  if (!Array.isArray(w) || !w.length) return '';
  const ok = (h) => /^(\/api\/tutorials\/|https:\/\/youtu\.be\/)/.test(String(h || ''));
  const rows = w.map((x) => {
    const links = (x.links || []).filter((l) => ok(l.href));
    return links.length ? '<li><span class="vwname">' + vicon(x.film === 'youtube' ? 'up' : 'film') + esc(x.label) + '</span>' +
      '<span class="vwlinks">' + links.map((l) => '<a class="vwat" href="' + esc(l.href) + '" target="_blank" rel="noopener noreferrer">' + esc(l.text) + '</a>').join('') + '</span></li>' : '';
  }).join('');
  return rows ? '<ul class="vwatch">' + rows + '</ul>' : '';
}
/** A video problem's Linear issue as a tag that opens it, or a grey tag when it has none yet. */
function problemIssueTag(p) {
  if (!p.issue) return '<span class="tag">No issue yet</span>';
  const url = safeLink(p.issueUrl) ? p.issueUrl : '#g/issues/' + encodeURIComponent(p.issue);
  return outLink(url, esc(p.issue), 'tag lan');
}
/** Films of a video that no look read yet, on one card: each may have a fault of its own. */
const otherFilms = (p) => String(p.key).startsWith('film:');
/** What the film made after a problem was found shows of it (sources/videos.ts ProblemFacts.newFilm). */
const newFilmSaid = (f) => f.state === 'there' ? 'The new film still shows it.' : f.state === 'gone' ? 'The new film no longer shows it.' : 'Filmed again.';
/**
 * A video problem's card, in the order a person reads it (sources/videos.ts ProblemFacts,
 * docs/decisions/2026-12-16-one-card-and-one-issue-for-each-video-problem.md): what the video teaches, why it was
 * filmed again, what went wrong (in each film it was seen in, with its pictures, and why Claude stopped), where to
 * watch it; then at the right what you can do and the fix, proven or not, and how. Technical words are folded.
 */
function problemLines(a, stop) {
  const p = a.problem;
  const [said, technical] = detailParts(p.said);
  // The folded cards in a line each: what it was, in which language, and when; its own words when it is put over it.
  const also = p.also.length ? '<p class="vsame">' + (otherFilms(p) ? 'Other films of this video that stopped or were held:' : 'The same problem, also seen:') + '</p><ul class="vsame">' + p.also.map((x) =>
    '<li title="' + esc(x.title) + '">' + esc((ADMIN_KIND[x.kind] || x.kind) + (x.language ? ' in ' + languageName(x.language) : '')) + (x.at ? ', ' + when(x.at) : '') + '</li>').join('') + '</ul>' : '';
  const asked = p.asked ? '<p class="setup"><b>You told Claude:</b> ' + esc(p.asked) + '</p>' : '';
  const f = p.newFilm;
  const gone = f ? '<p class="setup vgone"><b>' + esc(newFilmSaid(f)) + '</b> The ' + esc(languageName(f.language)) + ' film was made again ' + when(f.at) + '. ' + esc(f.why) + '</p>' : '';
  const tech = technical ? '<details class="vtech"><summary>Technical details for the fix</summary><p class="setup">' + esc(technical) + '</p></details>' : '';
  // The card's face shows the first pictures; all of them are here when there are more.
  const pics = (a.pictures || []).length > FACE_PICS ? pictureStrip(a.pictures) : '';
  const fix = p.fix ? '<p>' + outLink(PR_URL + p.fix.pr, 'Pull request ' + esc(p.fix.pr)) + ' · <b>' + (p.fix.proven ? 'Proven' : 'Not proven') + '</b></p><p class="setup">' + esc(p.fix.how) + '</p>'
    : '<p class="setup">No fix yet.</p>';
  return [
    ['Video', '<p class="setup">' + esc(p.teaches || a.about || '') + '</p>' + squareChip(a)],
    ['Refilmed', p.refilmed ? '<p class="setup">' + esc(p.refilmed) + '</p>' : ''],
    ['Problem', '<p class="setup">' + esc(said) + '</p>' + gone + asked + (stop ? stoppedHtml(stop, a.link) : '') + (pics ? '<div class="ipics">' + pics + '</div>' : '') + also + tech],
    ['Watch', watchHtml(a.watch)],
    [a.instructed ? '' : 'YouCan', a.instructed ? '' : '<p><b>' + esc(a.next) + '</b></p>'],
    ['Fix', fix]
  ];
}
/** Whose turn it is on a video's card: the admin's, Claude's, or nobody's (a change that failed, which a pull request of its own fixed). */
const cardPill = (a) => a.who === 'you' ? ['Waits on you', 'you'] : a.who === 'done' ? ['Done', 'done'] : ['Claude acts next', 'claude'];
/**
 * A tutorial video card's face (pageFace.ts): what is wrong with the video, or what a viewer wrote; why Claude stopped,
 * when it did; the fix; so far; and what to do. The first sentence of each; the rest under Details.
 */
function videoFace(a, stop, plain) {
  const p = a.problem, ins = a.instructed;
  // The picture of the issue the card is about (pageCardPicture.ts): Before once a new film shows that the problem is gone.
  const picture = issuePicture((p && p.issue) || (a.suggestion && a.suggestion.issue), { fixed: !!(p && p.fix), over: !!(p && p.newFilm && p.newFilm.state === 'gone') });
  const told = ins ? dayOf(ins.at) + ', an admin wrote "' + quoteOf(ins.text, 8) + '".' + (ins.fix ? ' Claude: ' + (FIX_STATE[ins.fix.state] || ins.fix.state) : ' No answer yet.') : '';
  const seen = p && p.also && p.also.length && !otherFilms(p) ? ' Seen ' + (p.also.length + 1) + ' times.' : '';
  const soFar = ((a.at ? 'Found ' + dayOf(a.at) + '.' : '') + seen + (told ? ' ' + told : '')).trim();
  const todo = esc(ins && !(ins.fix && ins.fix.state === 'failed') ? 'Nothing. Claude works on your message.' : firstSaid(a.next) || '');
  if (a.reply) return { labels: { see: 'What they wrote' }, see: quoteOf(a.reply.comment, 25), soFar, todo: esc('Copy the reply, post it on YouTube, then tap Done.') };
  if (p) {
    const fix = p.fix ? [p.fix.proven ? 'Proven. ' : 'Not proven. ', outLink(PR_URL + p.fix.pr, 'Pull request ' + esc(p.fix.pr)) + '. ' + esc(firstSaid(p.fix.how)), p.fix.proven ? 'good' : ''] : 'No fix yet.';
    return { see: firstSaid(detailParts(p.said)[0]), why: stop ? [stop.label + '. ', firstSaid(stop.says), 'bad'] : p.newFilm ? [newFilmSaid(p.newFilm) + ' ', firstSaid(p.newFilm.why) || 'The video was filmed again after this problem was found.', p.newFilm.state === 'gone' ? 'good' : ''] : '', fix, soFar, todo, picture };
  }
  if (stop) return { see: firstSaid(plain) || a.title, why: [stop.label + '. ', firstSaid(stop.says), 'bad'], soFar, todo, picture };
  return { see: firstSaid(plain) || firstSaid(a.about), why: a.suggestion ? 'Claude suggests this change.' : '', soFar, todo, picture };
}
/** The box to tell Claude what to do with a video, and when Claude reads it. */
function tellBox(a, primary) {
  const id = esc(cardId(a)), busy = a.send && a.send.state === 'sending';
  return '<div class="tell"><textarea id="ins-' + id + '" maxlength="2000" rows="3" aria-label="What Claude must do"' + (busy ? ' readonly' : '') + ' placeholder="' + (a.instructed ? 'Send another instruction…' : 'Tell Claude what to do…') + '"></textarea>' +
    '<small>' + (startsNow() ? 'Claude starts on it when you send it.' : 'Claude starts at its next fix run, ' + fixRunSaid() + '.') + '</small><button type="button"' + (primary ? ' class="primary"' : '') + ' data-instruct="' + id + '"' + (busy ? ' disabled aria-busy="true">Sending…' : '>Send to Claude') + '</button></div>';
}
/** One thing for an admin: what it is and where it came from, who acts next, the talk so far, and where it applies, the box to tell Claude what to do. */
function adminCard(a, opts) {
  // In a list the card starts folded to its line (foldCard); alone (under a video's square, in the timeline's window) it is whole.
  const folds = !!opts && opts.fold === true;
  const ins = a.instructed, id = esc(cardId(a));
  const [plain, technical] = detailParts(a.detail);
  const inputs = a.suggestion && a.suggestion.inputs.length ? '<ul>' + a.suggestion.inputs.map(inputSaid).join('') + '</ul>' : '';
  const from = ADMIN_FROM[a.kind] ? esc(ADMIN_FROM[a.kind]) + (a.at ? ' · ' + when(a.at) : '') : '';
  const retry = retryButton(a);
  // In a video's window the box is the video's own (pageVideoStages.ts vsWindow).
  const tell = a.instruct && !(opts && opts.tell === false) ? tellBox(a, !retry) : '';
  const stop = a.kind === 'fixFailed' && a.stopped ? a.stopped : null;
  const about = a.about ? '<p class="setup">' + esc(a.about) + '</p>' + squareChip(a) : '';
  // The action the reason recommends is the main button: Try again, Fix it in the app, or the box to tell Claude.
  const act = stop ? stop.act : 'retry';
  const buttons = !stop ? retry + fixAppButton(a) + (retry && tell ? '<details><summary>Tell Claude what to do instead</summary>' + tell + '</details>' : tell)
    : act === 'tell' ? tell.replace('<button type="button" data-instruct', '<button type="button" class="primary" data-instruct') + keepButton(a) + retryButton(a, false) + fixAppButton(a)
    : act === 'app' ? fixAppButton(a, true) + retryButton(a, false) + keepButton(a) + (tell ? '<details><summary>Tell Claude what to do instead</summary>' + tell + '</details>' : '')
    : retry + fixAppButton(a) + keepButton(a) + (retry && tell ? '<details><summary>Tell Claude what to do instead</summary>' + tell + '</details>' : tell);
  const p = a.problem;
  return issueCard({
    fold: folds ? { key: 'video:' + cardId(a), open: issueOpen.has('video:' + cardId(a)), num: null,
      area: p ? (p.languages.includes('*') ? 'Every language' : p.languages.map(languageName).join(', ')) : a.tutorial && a.language ? languageName(a.language) : ADMIN_KIND[a.kind] || '' } : null,
    face: videoFace(a, stop, plain),
    // The talk so far goes under Details (pageFace.ts talkParts); the box stays with the buttons.
    talk: a.reply ? '' : talkHtml(ins, a.send, 'video:' + cardId(a)),
    // Every card about a video shows a picture on its face: the problem's own, else a still of the film (pageVideoStages.ts).
    pics: cardPics(a),
    tags: (p ? problemIssueTag(p) : '') + (a.notUp ? vsNewTag(a.notUp, p ? 2 : 1) : '') + '<span class="tag ' + (ADMIN_LEVEL[a.kind] === 'bad' || ADMIN_LEVEL[a.kind] === 'good' ? ADMIN_LEVEL[a.kind] : '') + '">' + esc(ADMIN_KIND[a.kind] || a.kind) + '</span>' +
      (p ? '<span>' + esc(p.languages.includes('*') ? 'Every language' : p.languages.map(languageName).join(', ')) + '</span>' : a.tutorial && a.language ? '<span>' + esc(languageName(a.language)) + '</span>' : '') + (a.suggestion && !p ? '<span>' + esc(SUGGESTION_KINDS[a.suggestion.kind] || a.suggestion.kind) + '</span>' : '') +
      // The card's video in the card's language: on YouTube now, and the newest film when YouTube has an older one.
      (a.tutorial && a.language ? filmTags(a.tutorial, a.language) : ''),
    title: a.title,
    cls: a.reply ? 'reply' : p ? 'vproblem' : '',
    // A reply to post: the viewer's comment, then the reply and its two steps at the right.
    // Every other card starts from high up (What this is about), then zooms in (docs/card-words.md).
    lines: a.reply ? [['About', about], ['Comment', commentSaid(a)]] : p ? problemLines(a, stop) : stop ? [
      ['About', about],
      ['Asked', '<p class="setup">' + esc(plain) + '</p>'],
      ['Stopped', stoppedHtml(stop, a.link)],
      ['Watch', watchHtml(a.watch)],
      [ins ? '' : 'YouCan', ins ? '' : '<p><b>' + esc(a.next) + '</b></p>']
    ] : [
      ['About', about],
      ['Context', from + inputs],
      ['Issue', (plain ? '<p class="setup">' + esc(plain) + '</p>' : '') + (technical ? '<details class="vtech"><summary>Technical details for the fix</summary><p class="setup">' + esc(technical) + '</p></details>' : '')],
      ['Watch', watchHtml(a.watch)],
      [ins ? '' : 'Solution', ins ? '' : esc(a.next)],
      // What the after-merge check found for a suggestion, or for its Linear issue (pageMergeChecks.ts).
      ...(a.suggestion ? [mergeCheckLine(a.suggestion.issue) || mergeCheckLine('tutorial:' + a.suggestion.id)].filter(Boolean) : [])
    ],
    pill: cardPill(a),
    steps: a.app ? appSteps(a) : [videoWay(a).steps || VIDEO_STEPS, videoWay(a).at],
    record: a.tutorial && a.language ? recordHtml(cardRecord(VIDEOS && VIDEOS.records, a.tutorial + '/' + a.language, SENDS, 'video:' + cardId(a),
      a.at && ADMIN_FOUND[a.kind] ? { at: a.at, who: ADMIN_FROM[a.kind], said: ADMIN_FOUND[a.kind] } : null), cardPill(a)) : '',
    side: a.reply ? replyBox(a) : a.app ? appSide(a) : (a.suggestion ? suggestionSide(a.suggestion, a.fixApp) : '') + (a.filming ? filmingSwitch(a.filming.language, a.filming.on, a.filming.videos) : '') + (a.link && !stop ? cardLink(a).replace('<a ', '<a class="button" ') : '') +
      buttons
  });
}
`;
