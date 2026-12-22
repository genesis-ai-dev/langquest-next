/**
 * The page's own style (page.ts), the first of its parts (pageParts.ts CSS_PARTS): the colours in light and dark,
 * the type, the cards, tables and pills every part uses, and the narrow screen. A part's own rules come after it.
 */
export const BASE_CSS = `:root { --primary:#5A43D4; --bg:#F5F4F0; --card:#FFFFFF; --raised:#fff; --soft:#F0EEE8; --ink:#16181D; --ink2:#3A3D45; --muted:#6F727B; --line:#E7E5DF; --red:#C03A26; --new:#FF2DAA; --redbg:#FBE6E1; --orange:#EC835A; --yellow:#E8A317; --blue:#1D5FD6; --amber:#9A5F05; --amberbg:#FBF0D9; --green:#167A4C; --greenbg:#E5F3EB; --grey:#8F9299; --sh:0 1px 2px rgb(20 20 30 / .04), 0 4px 18px rgb(20 20 30 / .05); color-scheme: light; }
@media (prefers-color-scheme: dark) { :root { --primary:#A48BF0; --bg:#0F0F0E; --card:#1A1A19; --raised:#20201F; --soft:#242422; --ink:#F0EFEC; --ink2:#C3C2B7; --muted:#A3A198; --line:#2C2C2A; --red:#F07A6E; --new:#FF5FBF; --redbg:#3A1C19; --orange:#EC835A; --yellow:#FAB219; --blue:#3987E5; --amber:#FAB219; --amberbg:#31270F; --green:#5CC28C; --greenbg:#15291A; --grey:#898781; --sh:none; color-scheme: dark; } }
* { box-sizing: border-box; }
body { margin:0; background:var(--bg); color:var(--ink); font:15px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; -webkit-font-smoothing: antialiased; font-variant-numeric: tabular-nums; }
main { max-width: 1280px; margin: 0 auto; }
h2 { font-size: 17px; margin: 0; } h3 { font-size: 14px; margin: 14px 0 6px; color: var(--muted); font-weight: 600; }
p { margin: 6px 0; } .muted { color: var(--muted); } small { color: var(--muted); }
section.card { background: var(--card); border: 1px solid var(--line); border-radius: 16px; padding: 18px 20px; min-width: 0; box-shadow: var(--sh); }
.grid { display:grid; grid-template-columns: repeat(auto-fill, minmax(min(520px, 100%), 1fr)); grid-auto-flow: dense; gap: 16px; align-items: start; }
.nowrap { white-space: nowrap; }
.head { display:flex; gap: 8px; align-items: center; justify-content: space-between; flex-wrap: wrap; }
.src { font-size: 12px; color: var(--muted); margin-top: 2px; }
.pill { font-size: 12px; font-weight: 600; padding: 3px 10px; border-radius: 999px; white-space: nowrap; }
.pill.ok { color: var(--green); background: var(--greenbg); } .pill.problem { color: var(--red); background: var(--redbg); }
.pill.urgent { color: var(--card); background: var(--red); }
.pill.watch { color: var(--amber); background: var(--amberbg); } .pill.off, .pill.wait { color: var(--muted); background: var(--bg); }
.pill.error { color: var(--red); background: var(--redbg); }
#attention { margin-bottom: 16px; }
#attention ul { list-style: none; margin: 8px 0 0; padding: 0; }
#attention li { display:flex; gap: 10px; align-items: flex-start; padding: 8px 0; border-top: 1px solid var(--line); }
#attention li:first-child { border-top: 0; }
.dot { flex: none; width: 10px; height: 10px; border-radius: 50%; margin-top: 6px; background: var(--grey); }
.dot.problem { background: var(--red); } .dot.watch { background: var(--yellow); } .dot.ok { background: var(--green); }
.dot.urgent { background: var(--red); box-shadow: 0 0 0 3px var(--redbg); }
#attention li.level { display: block; padding: 12px 0 2px; border-top: 0; font-size: 13px; font-weight: 600; }
#attention li.level small { font-weight: 400; color: var(--muted); }
.where { font-size: 12px; color: var(--muted); white-space: nowrap; }
.stats { display:flex; gap: 8px; flex-wrap: wrap; margin: 10px 0 4px; }
.stat { flex: 1 1 90px; background: var(--bg); border-radius: 10px; padding: 8px 10px; }
.stat b { display:block; font-size: 20px; } .stat span { font-size: 12px; color: var(--muted); }
.stat small { display: block; font-size: 11px; color: var(--grey); margin-top: 2px; }
.stat.bad b { color: var(--red); } .stat.warn b { color: var(--amber); }
table { width: 100%; border-collapse: collapse; font-size: 13px; }
th { text-align: start; font-weight: 600; color: var(--muted); padding: 4px 6px; border-bottom: 1px solid var(--line); }
td { padding: 5px 6px; border-bottom: 1px solid var(--line); vertical-align: top; overflow-wrap: anywhere; }
td.n, th.n { text-align: end; white-space: nowrap; }
tr:last-child td { border-bottom: 0; }
.scroll { overflow-x: auto; }
tr[hidden] { display: none; }
.ptabs { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 16px; border-bottom: 1px solid var(--line); }
.ptabs button { min-height: 48px; padding: 0 14px; border: 0; border-bottom: 3px solid transparent; border-radius: 0; background: none; font: inherit; font-weight: 600; font-size: 14px; color: var(--ink2); cursor: pointer; display: inline-flex; align-items: center; gap: 8px; }
.ptabs button[aria-selected="true"] { color: var(--ink); border-bottom-color: var(--primary); }
.ptabs button:hover, .ptabs button:focus-visible { color: var(--ink); }
button.morerows { margin-top: 10px; min-height: 40px; }
code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
.bad { color: var(--red); } .warn { color: var(--amber); } .good { color: var(--green); }
button, .button { min-height: 40px; padding: 0 16px; border-radius: 10px; border: 1px solid var(--line); background: var(--card); color: var(--ink); font: inherit; font-weight: 600; cursor: pointer; }
button.primary { min-height: 48px; background: var(--primary); border-color: var(--primary); color: #fff; }
button.link { border: 0; background: none; color: var(--primary); padding: 0; min-height: 0; font-weight: 600; cursor: pointer; text-align: start; }
form.signin { max-width: 420px; margin: 48px auto; background: var(--card); border: 1px solid var(--line); border-radius: 16px; padding: 24px; }
label { display:block; font-weight:600; margin: 14px 0 6px; }
input[type=email], input[type=password], input[type=search], input[type=text], textarea, select { width:100%; min-height:44px; padding: 8px 12px; border:1px solid var(--line); border-radius:10px; background:var(--bg); color:var(--ink); font:inherit; }
.notice { padding: 12px 14px; border-radius: 10px; background: var(--bg); margin: 12px 0; }
.notice.red { color: var(--red); background: var(--redbg); }
.notice.here { grid-column: 1 / -1; margin: 6px 0 0; padding: 10px 12px; font-size: 13.5px; } .notice.here.good { color: var(--green); background: var(--greenbg); }
.setup { white-space: pre-line; }
pre { white-space: pre-wrap; word-break: break-word; background: var(--bg); padding: 10px; border-radius: 10px; font-size: 12px; max-height: 360px; overflow: auto; margin: 8px 0; }
.fb p { margin: 6px 0; }
.fb img { max-width: 100%; max-height: 420px; border-radius: 8px; border: 1px solid var(--line); margin-top: 6px; display: block; }
.tag { display:inline-block; font-size: 12px; padding: 1px 8px; border-radius: 999px; background: var(--bg); color: var(--muted); margin-inline-end: 4px; }
.tag.bad { color: var(--red); background: var(--redbg); } .tag.new, .itags .tag.new { background: var(--card); color: var(--ink); box-shadow: inset 0 0 0 2px var(--new); } .tag.good { color: var(--green); background: var(--greenbg); }
.wide { grid-column: 1 / -1; }
.diag-inline { border-inline-start: 3px solid var(--line); padding-inline-start: 12px; margin: 6px 0 4px; }
/* Tutorial videos (sources/videos.ts): the admin's list and the workers' list side by side, then each video with its states and a day-by-day timeline. */
.vl { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 16px; }
.vl > div { min-width: 0; }
.vi { border: 1px solid var(--line); border-inline-start-width: 4px; border-radius: 8px; padding: 8px 10px; margin: 6px 0; background: var(--card); }
.vi.bad { border-inline-start-color: var(--red); color: inherit; } .vi.warn { border-inline-start-color: var(--amber); color: inherit; } .vi.info { border-inline-start-color: var(--primary); }
.vi p { margin: 4px 0; } .vi small { color: var(--muted); }
.vchanges { margin: 12px 0; } .vchanges summary { cursor: pointer; min-height: 48px; display: flex; align-items: center; gap: 6px; }
.tag.warn { color: var(--amber); background: var(--amberbg); } .tag.info { color: var(--primary); background: var(--bg); }
.vtools { display: flex; gap: 12px; align-items: end; flex-wrap: wrap; margin: 8px 0; } .vtools label { margin: 0 0 4px; } .vtools select { width: auto; }
.vrow { display: grid; grid-template-columns: minmax(180px, 280px) 1fr 44px; gap: 8px; align-items: center; border-top: 1px solid var(--line); padding: 4px 0; }
.vrow b { font-weight: 600; font-size: 13px; } .vrow .tag { font-size: 11px; }
.tlw { overflow-x: auto; min-width: 0; scrollbar-width: thin; }
.tl { display: grid; grid-template-columns: repeat(60, 1fr); gap: 1px; min-height: 22px; align-items: center; width: 430%; }
.tl > span { position: relative; display: flex; flex-wrap: wrap; justify-content: center; gap: 1px; min-height: 22px; align-items: center; background: var(--bg); border-radius: 3px; }
.tl > span.wk { background: var(--line); }
.tl.days > span { background: none; font-size: 10px; color: var(--muted); min-height: 0; white-space: nowrap; overflow: hidden; }
.timed .tl:not(.days) > span { display: block; } .timed .tl > span > .mk { position: absolute; top: 6px; }
.mk { display: inline-block; width: 10px; height: 10px; min-height: 0; padding: 0; border: 0; border-radius: 50%; background: var(--grey); text-decoration: none; cursor: pointer; }
.mk:focus-visible, .mk:hover { outline: 2px solid var(--ink); outline-offset: 1px; }
.mk.film.app { background: #8E44AD; } .mk.film.script { background: var(--primary); } .mk.film.tool { background: var(--grey); } .mk.film.new, .mk.film.asked, .mk.film.unknown { background: var(--muted); }
.mk.up { background: var(--green); border-radius: 2px; } .mk.comment { background: #2F80ED; border-radius: 50% 50% 50% 0; }
.mk.suggested, .mk.decided { background: var(--amber); transform: rotate(45deg); border-radius: 1px; width: 8px; height: 8px; } .mk.fix { background: var(--amber); border-radius: 2px; }
.mk.held, .mk.failed { background: var(--red); border-radius: 1px; }
.warnmk { min-height: 32px; min-width: 32px; padding: 0 6px; border-radius: 999px; font-weight: 700; font-size: 14px; border: 0; cursor: pointer; display: inline-block; text-align: center; line-height: 32px; }
.warnmk.you { background: var(--amber); color: #fff; } .warnmk.claude { background: var(--bg); color: var(--primary); border: 1px solid var(--line); }
span.warnmk { min-height: 0; min-width: 0; line-height: 1.4; padding: 0 6px; }
.vcards { margin: 4px 0 10px; padding-inline-start: 12px; border-inline-start: 3px solid var(--amber); }
label.check { display: inline-flex; gap: 6px; align-items: center; font-weight: 400; margin: 0 0 10px; }
.vdet { border: 1px solid var(--line); border-radius: 10px; padding: 10px 12px; margin: 4px 0 10px; background: var(--card); }
.vdet .head { display: flex; gap: 8px; align-items: center; } .vdet .head b { flex: 1; } .vdet p { margin: 6px 0; }
.vdet blockquote { margin: 6px 0; padding: 6px 10px; border-inline-start: 3px solid #2F80ED; background: var(--bg); border-radius: 6px; }
/* Pictures of what a suggestion is about (pageOps.ts pictureStrip): numbered, ringed, with a caption under each. */
.vpics { display: flex; flex-wrap: wrap; gap: 12px 20px; margin: 8px 0; }
.vpicgroup { min-width: 0; } .vpichead { margin: 0 0 4px; font-weight: 600; }
.vpicrow { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-start; }
.vpic { margin: 0; max-width: 340px; }
.vpicbox { position: relative; display: inline-block; line-height: 0; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; background: var(--bg); }
.vpicbox img { display: block; max-width: 100%; max-height: 360px; width: auto; height: auto; }
.vpicin { position: relative; display: block; }
.vpic.zoom { width: 340px; max-width: 100%; }
.vpicbox.zoom { display: block; width: 100%; aspect-ratio: 4 / 3; }
.vpicbox.zoom .vpicin { position: absolute; left: 0; top: 0; width: 100%; }
.vpicbox.zoom img { width: 100%; max-width: none; max-height: none; }
.vpicbox.zoom:not(.ready) .vring { display: none; }
.vring { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible; }
.vring rect { fill: none; stroke: #E5484D; stroke-width: 4; vector-effect: non-scaling-stroke; }
.vring rect.halo { stroke: #fff; stroke-width: 8; opacity: .9; }
.vnum { position: absolute; top: 6px; inset-inline-start: 6px; min-width: 24px; height: 24px; padding: 0 6px; border-radius: 12px; background: #E5484D; color: #fff; font: 700 14px/24px system-ui, sans-serif; text-align: center; box-shadow: 0 1px 3px rgba(0,0,0,.3); }
.vpic figcaption { font-size: 13px; line-height: 1.35; margin-top: 4px; }
.vwatch { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.vwatch li { display: grid; grid-template-columns: minmax(0, 13em) 1fr; gap: 4px 10px; align-items: center; }
@media (max-width: 560px) { .vwatch li { grid-template-columns: 1fr; } }
.vwlinks { display: flex; flex-wrap: wrap; gap: 6px; }
.vwname { display: inline-flex; gap: 6px; align-items: center; } .vwname svg { flex: none; width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; }
a.vwat { display: inline-flex; align-items: center; min-height: 32px; padding: 0 12px; border: 1px solid var(--line); border-radius: 16px; text-decoration: none; font-variant-numeric: tabular-nums; }
a.vwat:hover { border-color: currentColor; }
.vtech summary { cursor: pointer; color: var(--muted); font-size: 13px; }
.vfilms { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; } .vfilms figure { margin: 0; } .vfilms video { width: 100%; border-radius: 8px; background: #000; }
.vkey { display: flex; gap: 12px; flex-wrap: wrap; font-size: 12px; color: var(--muted); margin: 6px 0; } .vkey span { display: inline-flex; gap: 4px; align-items: center; }
/* Where each build and update is (sources/pipeline.ts): stages left to right, an arrow between, each build a card in its stage. */
.lane { margin: 6px 0 14px; }
.flow { display: flex; align-items: stretch; gap: 0; margin: 4px 0; }
.flow .stage { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.st { font-size: 12px; font-weight: 600; color: var(--muted); padding: 0 2px; }
.pa { flex: none; width: 22px; align-self: center; text-align: center; color: var(--grey); }
.pa::before { content: '→'; font-size: 18px; }
.pc { display: block; border: 1px solid var(--line); border-inline-start-width: 4px; border-radius: 8px; padding: 6px 8px; font-size: 13px; background: var(--card); overflow-wrap: anywhere; }
.pc span { display: block; } .pc small { font-size: 11px; }
.pc.busy { border-inline-start-color: var(--primary); }
.pc.wait { border-inline-start-color: var(--amber); background: var(--amberbg); }
.pc.bad { border-inline-start-color: var(--red); background: var(--redbg); }
.pc.live { border-inline-start-color: var(--green); background: var(--greenbg); }
.pus { margin-top: 6px; display: flex; flex-direction: column; gap: 4px; }
.puh { font-size: 11px; font-weight: 600; color: var(--muted); }
.pu { display: block; padding: 4px 6px; border-radius: 6px; background: var(--card); border: 1px solid var(--line); color: var(--ink); text-decoration: none; font-size: 12px; }
.pu b { display: block; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pu small { display: block; }
a.pu:hover, a.pu:focus-visible { border-color: var(--primary); }
a.pu b { color: var(--primary); }
.pu.cp { border-left: 3px solid var(--primary); }
.pu.pend { border-style: dashed; border-left-style: solid; opacity: .85; }
.pu.stuck { border-color: var(--red); background: var(--redbg); opacity: 1; }
.pc.none { color: var(--grey); border-style: dashed; border-inline-start-width: 1px; }
.legend { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0 10px; }
.legend .pc { display: inline-block; padding: 2px 8px; font-size: 12px; }
[hidden] { display: none !important; }
h3.part { font-size: 15px; color: var(--ink); margin: 18px 0 4px; padding-top: 12px; border-top: 1px solid var(--line); }
.body > h3.part:first-child { border-top: 0; padding-top: 0; margin-top: 8px; }
.card > .head { cursor: pointer; }
.card.collapsed > .head { margin: 0; }
.card.collapsed .src, .card.collapsed > .body { display: none; }
.head button.toggle { all: unset; cursor: pointer; display: inline-flex; align-items: center; gap: 8px; border-radius: 6px; }
.head button.toggle:focus-visible { outline: 2px solid var(--primary); outline-offset: 3px; }
.chev { display: inline-block; width: 12px; color: var(--muted); transition: transform .15s; }
.card.collapsed .chev { transform: rotate(-90deg); }
.card.collapsed { padding-top: 12px; padding-bottom: 12px; }
.tools { display: flex; gap: 8px; }
[data-help] { text-decoration: underline dotted var(--muted); text-underline-offset: 3px; cursor: help; }
#tip { position: fixed; z-index: 10; max-width: 340px; padding: 8px 10px; border-radius: 8px; background: var(--ink); color: var(--bg); font-size: 13px; font-weight: 400; line-height: 1.4; pointer-events: none; box-shadow: 0 4px 16px rgba(0,0,0,.25); }
@media (prefers-reduced-motion: reduce) { .chev { transition: none; } }
/*
 * A window over the page (a modal dialog: an issue's card on the timeline, the pictures at full size) scrolls alone.
 * The page behind it stays still under the wheel, a finger or the keys, and is where it was when the window closes
 * (Caleb Koster, 2026-12-15). The page keeps the room of its scroll bar, so nothing behind the window moves sideways.
 * A panel at the side and a box over the page (Start's details, Claude's replies, the Releases boxes, the roadmap's
 * editor) do not hold the page, but a scroll at their end goes no further than them.
 */
dialog { overscroll-behavior: contain; }
html:has(dialog:modal) { overflow: hidden; scrollbar-gutter: stable; }
#detail, #mine-panel, .rl-pop, .rmedit { overscroll-behavior: contain; }
td button { white-space: nowrap; }
/* A phone: the header scrolls away, and each table row is a block of its own, each value under its column's name. */
@media (max-width: 640px) {
  section.card { padding: 12px; }
  .scroll table, .scroll tbody, .scroll tr, .scroll td { display: block; }
  .scroll thead { display: none; }
  .scroll tr { padding: 8px 0; border-bottom: 1px solid var(--line); }
  .scroll tr:last-child { border-bottom: 0; }
  .scroll td, .scroll td.n { border: 0; padding: 2px 0; text-align: start; white-space: normal; overflow-wrap: break-word; }
  .scroll td[data-h] { position: relative; padding-inline-start: 40%; }
  .scroll td[data-h]::before { content: attr(data-h); position: absolute; inset-inline-start: 0; width: 38%; color: var(--muted); font-size: 12px; line-height: 1.6; }
  .scroll td:first-child { padding-inline-start: 0; }
  .scroll td:first-child::before { content: none; }
  .scroll td:empty { display: none; }
  .flow { flex-direction: column; }
  .pa { width: auto; }
  .pa::before { content: '↓'; }
}
/* Verse timings (pageOpsRender.ts timings) */
.tmbar { display: block; width: 100%; height: 14px; margin: 12px 0 4px; }
.tmbar .tmbg { fill: var(--soft); } .tmbar .tmfg { fill: var(--green); }
.tmdays { display: block; height: 84px; max-width: 100%; }
.tmdays rect { fill: var(--primary); } .tmdays text { font-size: 10.5px; fill: var(--muted); text-anchor: middle; }
.tmline { display: block; width: 100%; height: auto; max-width: 1000px; margin: 4px 0; }
.tmline .grid { stroke: var(--line); stroke-width: 1; } .tmline .tick { stroke: var(--muted); stroke-width: 1; }
.tmline text { font-size: 12px; fill: var(--muted); } .tmline .yl { text-anchor: end; } .tmline .xl { text-anchor: middle; }
.tmline .area { fill: var(--primary); fill-opacity: .1; } .tmline .ln { fill: none; stroke: var(--primary); stroke-width: 2; stroke-linejoin: round; }
.tmline .hit { fill: transparent; } .tmline .hit:hover { fill: var(--ink); fill-opacity: .05; }
.tmline .end { fill: var(--primary); stroke: var(--card); stroke-width: 2; } .tmline .endl { text-anchor: end; font-weight: 600; fill: var(--ink); }
.tmlinks { display: flex; gap: 14px; align-items: center; flex-wrap: wrap; }
.tmlinks a.button { display: inline-flex; align-items: center; text-decoration: none; }`;
