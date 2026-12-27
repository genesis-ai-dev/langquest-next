/** The look of the map's page (docs/stage-map.md), light and dark. It lives in a shadow root, so its names are its own. */
export const STYLE = `
:host { display: block; height: 100%;
  --bg: light-dark(#F6F5F1, #111110); --card: light-dark(#fff, #1E1E1D); --soft: light-dark(#F1EFE9, #2A2A28); --ink: light-dark(#16181D, #F0EFEC); --ink2: light-dark(#3A3D45, #C9C8BE);
  --muted: light-dark(#656871, #A3A198); --line: light-dark(#E2DFD7, #383835); --wire: light-dark(#8B8E96, #7D7C75);
  --violet: light-dark(#5A43D4, #A48BF0); --blue: light-dark(#1D5FD6, #6AA8F5); --amber: light-dark(#9A5F05, #FAB219); --grey: light-dark(#62656E, #A3A198); --green: light-dark(#167A4C, #5CC28C);
  --new: light-dark(#FF2DAA, #FF5FBF); --pink: light-dark(#B3247E, #F07BC0); --teal: light-dark(#0F7480, #5BC5D1); --red: light-dark(#C03A26, #F07A6E); --orange: light-dark(#D9622B, #F2955F);
  --a-blue: light-dark(#E6EEFA, #17202F); --a-sand: light-dark(#F2EBDD, #27221B); --a-green: light-dark(#E4F1E9, #17251D); --a-violet: light-dark(#ECE8FA, #221E33); --a-grey: light-dark(#ECEBE7, #212120);
  --on: light-dark(#fff, #16181D); --lift: 0 12px 40px rgb(15 15 30 / .16), 0 2px 6px rgb(15 15 30 / .08); }
:host([data-full]) { position: fixed; inset: 0; z-index: 60; }
* { box-sizing: border-box; min-width: 0; }
[hidden] { display: none !important; }
.c-ink { --c: var(--ink); } .c-violet { --c: var(--violet); } .c-blue { --c: var(--blue); } .c-amber { --c: var(--amber); } .c-grey { --c: var(--grey); } .c-green { --c: var(--green); } .c-pink { --c: var(--pink); } .c-teal { --c: var(--teal); } .c-red { --c: var(--red); } .c-orange { --c: var(--orange); }
#map { height: 100%; background: var(--bg); color: var(--ink); font-size: 15px; line-height: 1.45; overflow: hidden; display: grid; grid-template: auto auto minmax(0, 1fr) / minmax(0, 1fr) var(--side, 384px); outline: none; position: relative; }
#map.shut { grid-template-columns: minmax(0, 1fr); }
#map.sizing { cursor: col-resize; user-select: none; -webkit-user-select: none; }
button, select, input, textarea { font: inherit; color: inherit; }
button { cursor: pointer; border: 0; background: none; padding: 0; border-radius: 10px; min-height: 40px; }
button:disabled { opacity: .38; cursor: default; }
:focus-visible { outline: 2.5px solid var(--violet); outline-offset: 2px; }
svg.i { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; flex: none; display: block; }
.pill { display: inline-flex; gap: 8px; align-items: center; padding: 0 14px; border: 1px solid var(--line); background: var(--card); font-weight: 600; white-space: nowrap; }
.pill:hover:not(:disabled), .quiet:hover:not(:disabled) { background: var(--soft); }
.pill[aria-pressed=true] { background: var(--soft); border-color: var(--ink2); }
.pill.main { background: var(--violet); color: var(--on); border-color: var(--violet); } .pill.main:hover:not(:disabled) { background: color-mix(in srgb, var(--violet) 86%, var(--ink)); }
.quiet { padding: 0 10px; font-weight: 600; color: var(--ink2); display: inline-flex; gap: 8px; align-items: center; }
.red { color: var(--red); }
.buttons { display: flex; gap: 8px; flex-wrap: wrap; }

/* the line above the map */
header { grid-column: 1 / -1; display: flex; gap: 8px; align-items: center; padding: 8px 14px; background: var(--card); border-bottom: 1px solid var(--line); z-index: 6; }
.space { flex: 1; }
header.two { flex-wrap: wrap; row-gap: 0; } header > * { flex: none; } header .space { flex: 1 0 0; } header.two .space { flex-basis: 100%; height: 6px; } header .small .lab { display: none; } header .small { padding: 0 11px; }
#saved { max-width: 240px; font-size: 13px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#draft { max-width: 260px; } #draft span { overflow: hidden; text-overflow: ellipsis; }
#checks b, #ideas b { min-width: 22px; height: 22px; border-radius: 11px; padding: 0 6px; font-size: 13px; display: grid; place-items: center; background: var(--soft); }
#ideas b:empty { display: none; } #ideas b { background: var(--violet); color: var(--on); }
#checks.bad b { background: var(--red); color: var(--on); }

/* the differences, and the question before a draft is applied */
.dif { display: flex; gap: 10px; align-items: flex-start; text-align: start; width: calc(100% + 20px); margin: 0 -10px; padding: 9px 10px; font-size: 14.5px; overflow-wrap: anywhere; } .dif:hover, .dif[aria-current=true] { background: var(--soft); }
.dif i { flex: none; width: 11px; height: 11px; border-radius: 4px; margin-top: 5px; background: var(--amber); } .dif i.add { background: var(--green); padding: 0; } .dif i.gone { background: var(--red); } .dif i.place { background: var(--grey); }
#sure { width: min(460px, calc(100vw - 32px)); border: 0; border-radius: 20px; padding: 22px 24px 18px; background: var(--card); color: var(--ink); box-shadow: var(--lift); font-size: 15px; } #sure::backdrop { background: rgb(15 15 30 / .38); }
#sure h2 { margin: 0 0 8px; font-size: 20px; letter-spacing: -.01em; overflow-wrap: anywhere; } #sure p { margin: 8px 0; } #sure ol { margin: 8px 0 12px; padding-inline-start: 22px; } #sure li { margin: 6px 0; }
#sure .buttons { justify-content: flex-end; margin-top: 18px; } #sure .buttons .quiet { margin-inline-end: auto; padding: 0; } #sure[open] { max-height: min(780px, calc(100dvh - 32px)); overflow: auto; }
#sure h3 { margin: 16px 0 4px; font-size: 15px; } #sure ul { margin: 6px 0; padding-inline-start: 20px; } #sure .ilive { margin: 12px 0; max-width: none; } #sure .ilive ol { padding: 0; margin: 0; } #sure .ilive li { margin: 0; }
#sure .moves { list-style: none; padding: 0; } #sure .moves small { display: block; color: var(--ink2); font-size: 13px; } #sure .moves q { display: block; margin-top: 2px; font-style: italic; } #sure summary { cursor: pointer; min-height: 32px; } #sure .fault { color: var(--red); }
#sure .light { display: inline-block; width: 16px; height: 16px; border-radius: 50%; margin-inline-end: 10px; } #sure .light.red { background: var(--red); } #sure .light.green { background: var(--green); }

/* the map */
#stage { position: relative; overflow: hidden; touch-action: none; user-select: none; -webkit-user-select: none; }
.locked #stage, #stage.grab { cursor: grab; } #stage.grab .n, #stage.grab .hit { cursor: grab !important; } #stage.pan, #stage.pan .n { cursor: grabbing !important; }
#box { position: absolute; z-index: 5; pointer-events: none; border: 1.5px solid var(--violet); border-radius: 4px; background: color-mix(in srgb, var(--violet) 10%, transparent); }
#world { position: absolute; left: 0; top: 0; transform-origin: 0 0; will-change: transform; }
#dots { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.area { position: absolute; border-radius: 30px; background: var(--b); }
.area h2 { margin: 0; position: absolute; left: 32px; top: 20px; font-size: 25px; letter-spacing: -.01em; white-space: nowrap; }
.area p { margin: 0; position: absolute; left: 32px; top: 53px; font-size: 15px; color: var(--ink2); white-space: nowrap; }
.glide .area, .glide .n { transition: transform .34s cubic-bezier(.3, .8, .3, 1), width .34s, height .34s; }
.glide svg.wires { opacity: 0; }
svg.wires { position: absolute; left: 0; top: 0; width: 10px; height: 10px; overflow: visible; pointer-events: none; transition: opacity .18s; }
.w { fill: none; stroke: var(--c, var(--wire)); stroke-width: 2.4; } .w.x { stroke-width: 3.4; } .w.no { stroke: var(--red); stroke-dasharray: 3 7; }
.w.on { stroke-width: 4; } .w.x.on { stroke-width: 5; } .w.off { opacity: .16; } .w.new { stroke: var(--violet); stroke-width: 3.4; }
.head { fill: var(--c, var(--wire)); } .head.new { fill: var(--violet); } .head.off { opacity: .16; }
.hit { fill: none; stroke: transparent; stroke-width: max(16px, calc(16px * var(--z, 1))); pointer-events: stroke; stroke-linejoin: round; } .locked .hit { pointer-events: none; }
.pin { fill: var(--violet); stroke: var(--bg); stroke-width: 2.5; }
.knob { transform: scale(var(--z, 1)); fill: var(--card); stroke: var(--violet); stroke-width: 2.2; pointer-events: all; } .knob .room { fill: transparent; stroke: none; }
.knob:hover, .knob.mid, .knob.turn { fill: var(--violet); stroke: var(--card); } .knob.end { cursor: grab; } .knob.turn { cursor: move; } .knob.flat { cursor: ns-resize; } .knob.upright { cursor: ew-resize; }
.knob.step { opacity: .75; } .knob.port-at { stroke: var(--green); pointer-events: none; } .knob.plug { fill: color-mix(in srgb, var(--green) 35%, transparent); stroke: var(--green); stroke-width: 3; pointer-events: none; } @media (pointer: coarse) { .knob .room { r: 18px; } }
.joint { fill: var(--c, var(--wire)); } .joint.off { opacity: .16; } .corner { fill: var(--violet); }
.held { fill: none; stroke: var(--ink); stroke-width: 3.4; stroke-linecap: round; } .ants { fill: none; stroke: var(--card); stroke-width: 1.8; stroke-dasharray: 6 6; animation: ants .7s linear infinite; } @keyframes ants { to { stroke-dashoffset: -12; } }
.w.broken { stroke: var(--ink); stroke-dasharray: 5 4; } .drawing .broken, .drawing .cross { display: none; } .cross { fill: none; stroke: var(--red); stroke-width: 3; }
.guide { stroke: var(--pink); stroke-width: 1.6; stroke-dasharray: 5 5; }
.tag { fill: var(--c, var(--violet)); } .tagt { fill: var(--on); font-size: 15px; font-weight: 650; text-anchor: middle; }

/* a stage */
.n { position: absolute; left: 0; top: 0; width: 216px; background: var(--card); border-radius: 16px; box-shadow: 0 0 0 1px var(--line), 0 2px 7px rgb(20 20 30 / .06); cursor: pointer; --c: var(--grey); }
.n:hover { box-shadow: 0 0 0 1.5px var(--c), 0 6px 18px rgb(20 20 30 / .1); }
.n.sel { box-shadow: 0 0 0 2.5px var(--c), 0 8px 26px rgb(20 20 30 / .16); } .n.off { opacity: .3; }
.n.lift { box-shadow: 0 0 0 2px var(--c), 0 18px 40px rgb(20 20 30 / .24); z-index: 5; cursor: grabbing; }
.n.bad { box-shadow: 0 0 0 2px var(--red); } .n.glow { animation: glow 1.1s ease-in-out 3; } .n.add { box-shadow: 0 0 0 3px var(--green); } .n.mod { box-shadow: 0 0 0 3px var(--amber); } .n.gone { box-shadow: 0 0 0 3px var(--red); }
.n.can { box-shadow: 0 0 0 2px var(--green); } .n.aim { box-shadow: 0 0 0 4px var(--green); } .n.cannot { opacity: .38; }
@keyframes glow { 50% { box-shadow: 0 0 0 5px color-mix(in srgb, var(--violet) 55%, transparent); } }
.n .k { display: flex; gap: 6px; align-items: center; padding: 10px 13px 0; font-size: 12.5px; font-weight: 650; color: var(--c); } .n .k svg { width: 15px; height: 15px; }
.n .k i { margin-inline-start: auto; width: 9px; height: 9px; border-radius: 50%; background: var(--amber); } .n .k i.bad { background: var(--red); }
.n .k em { margin-inline-start: auto; font-style: normal; min-width: 22px; height: 22px; padding: 0 7px; border-radius: 11px; background: var(--violet); color: var(--on); display: grid; place-items: center; font-weight: 700; }
.n b { display: block; padding: 3px 13px 0; font-size: 16px; line-height: 1.22; font-weight: 680; }
.n small { display: block; padding: 3px 13px 0; font-size: 13px; line-height: 1.32; color: var(--muted); }
.n .wait { padding: 7px 13px 0; font-size: 13px; font-weight: 680; font-variant-numeric: tabular-nums; } .n .wait svg { display: block; margin-top: 4px; } .n .wait small { display: inline; float: inline-end; margin: 0; padding: 0; font-size: 11.5px; line-height: 19px; font-weight: 600; color: var(--ink2); white-space: nowrap; }
.nu { display: inline-block; width: 9px; height: 9px; border-radius: 2px; margin-inline-end: 4px; background: var(--new); } .area .none { margin-inline-start: 16px; font-size: 17px; font-weight: 680; color: var(--ink); } .area .nu { width: 12px; height: 12px; }
.n ul { list-style: none; margin: 9px 0 0; padding: 4px 0; border-top: 1px solid var(--line); }
#map:not(.locked) .n li:not(:only-child) { cursor: ns-resize; } #map:not(.locked) .n li:not(:only-child):hover, .n li.held { background: color-mix(in srgb, var(--c) 14%, transparent); color: var(--ink); } .n li { position: relative; padding: 4px 16px 4px 13px; font-size: 13px; line-height: 1.3; color: var(--ink2); text-align: end; }
.n > div:first-child { padding-bottom: 13px; } .n.end { border-radius: 28px; }
.then { position: absolute; right: 10px; top: -11px; display: flex; gap: 4px; }
.then u { text-decoration: none; min-width: 24px; height: 24px; border-radius: 12px; padding: 0 8px; font-size: 13px; line-height: 24px; font-weight: 700; text-align: center; font-variant-numeric: tabular-nums; color: var(--on); background: var(--blue); } .then u.issues { background: var(--orange); }
.port { position: absolute; right: -7px; top: 50%; margin-top: -7px; width: 14px; height: 14px; border-radius: 50%; background: var(--card); border: 2.5px solid var(--wire); cursor: crosshair; transition: transform .12s; }
.port.left { right: auto; left: -7px; } .port.open { border-color: var(--red); background: var(--red); } .port::after { content: ''; position: absolute; inset: -14px -16px; }
.n:hover .port, .n.sel .port { border-color: var(--c); transform: scale(1.35); } .port:hover { background: var(--c); } .locked .port { pointer-events: none; }
.replays .n .k i { display: none; }

/* "Show throughput": green is good, a darker red is worse (signs.ts). The kind of a stage has its color only in its icon then. */
:host { --b0: light-dark(#86D8A6, #A9EBC5); --b1: light-dark(#EC6660, #F48A84); --b2: light-dark(#BE121B, #DE2A2C); --b3: light-dark(#5A0012, #8E0C1A); --b3-edge: light-dark(transparent, #F4A3A0); }
path.b0 { fill: var(--b0); } path.b1 { fill: var(--b1); } path.b2 { fill: var(--b2); } path.b3 { fill: var(--b3); stroke: var(--b3-edge); }
.flow path { fill: none; stroke-linejoin: round; } .flow .b0 { stroke: var(--b0); } .flow .b1 { stroke: var(--b1); } .flow .b2 { stroke: var(--b2); } .flow .b3 { stroke: var(--b3); } .flow .off { opacity: .16; }
.flow .go { stroke: var(--card); stroke-dasharray: 10 26; stroke-linecap: round; animation: go 1.1s linear infinite; } @keyframes go { to { stroke-dashoffset: -36; } }
.signs :is(.w, .head, .joint, .tag) { --c: var(--grey); } .signs .w:not(.on) { opacity: .42; } .signs .area { background: var(--a-grey); }
.signs .n .k { color: var(--ink2); } .signs .n .k svg { width: 22px; height: 22px; padding: 4px; border-radius: 7px; background: var(--c); color: var(--on); stroke-width: 2.2; } .signs .n.person .k svg { background: light-dark(#F2B705, #FFCB2E); color: #16181D; } .signs .n .k i { display: none; }
.s1 { --s: var(--b1); --si: #16181D; } .s2 { --s: var(--b2); --si: #fff; } .s3 { --s: var(--b3); --si: #fff; }
.signs .n:is(.s1, .s2, .s3):not(.lift) { box-shadow: 0 0 0 6px var(--s); } .signs .n:is(.s1, .s2, .s3).sel { box-shadow: 0 0 0 6px var(--s), 0 0 0 9px var(--violet); }
.flag { position: absolute; right: calc(100% - 9px); bottom: calc(100% - 9px); width: 30px; height: 30px; transform-origin: 100% 100%; border-radius: 9px; display: grid; place-items: center; font-weight: 750; font-size: 17px; background: var(--s); color: var(--si); box-shadow: 0 0 0 2.5px var(--card); transform: scale(min(var(--z, 1), 2.2)); z-index: 2; pointer-events: none; } #map:not(.signs) .flag { display: none; }
.n:has(.flag) { z-index: 1; }
#legend { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 8px 0; padding: 9px 14px 10px; background: var(--card); border-bottom: 1px solid var(--line); } #stage, #dock { grid-row: 3; }
#legend section { padding-inline: 0 22px; margin-inline-end: 22px; border-inline-end: 1px solid var(--line); } #legend section:last-child { border: 0; margin: 0; padding: 0; } #legend h3 { margin: 0 0 5px; font-size: 13px; line-height: 1.2; } #legend div { display: flex; gap: 14px; align-items: center; min-height: 22px; } #legend span { display: inline-flex; gap: 6px; align-items: center; font-size: 13px; color: var(--ink2); white-space: nowrap; }
.bit { flex: none; width: 26px; height: 7px; border-radius: 4px; background: var(--grey); } .bit.b0 { background: var(--b0); } .bit.b1 { background: var(--b1); } .bit.b2 { background: var(--b2); } .bit.b3 { background: var(--b3); box-shadow: 0 0 0 1px var(--b3-edge); } .bit.thin { height: 3px; } .bit.thick { height: 13px; border-radius: 6px; }
.dot { flex: none; width: 13px; height: 13px; border-radius: 50%; margin-top: 4px; } #legend .dot { margin: 0; } #legend .num { width: 22px; height: 22px; } .dot.b0 { background: var(--b0); } .dot.b1 { background: var(--b1); } .dot.b2 { background: var(--b2); } .dot.b3 { background: var(--b3); box-shadow: 0 0 0 1px var(--b3-edge); }
.num { flex: none; width: 24px; height: 24px; border-radius: 7px; display: grid; place-items: center; font-style: normal; font-weight: 750; font-size: 14px; background: var(--s); color: var(--si); }

/* over the map */
.bar { position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); display: flex; align-items: center; gap: 2px; background: var(--card); border-radius: 18px; padding: 6px; box-shadow: var(--lift); z-index: 4; max-width: calc(100% - 20px); overflow-x: auto; scrollbar-width: none; container-type: normal; }
.bar button { min-width: 44px; min-height: 44px; padding: 0 10px; display: flex; gap: 7px; align-items: center; justify-content: center; font-size: 13.5px; font-weight: 600; white-space: nowrap; touch-action: none; flex: none; }
.bar button:hover:not(:disabled) { background: var(--soft); } .bar button svg { color: var(--c, currentColor); } .bar hr { width: 1px; height: 26px; border: 0; background: var(--line); margin: 0 5px; flex: none; }
#ltool { position: absolute; z-index: 5; display: flex; background: var(--card); border-radius: 14px; padding: 4px; box-shadow: var(--lift); }
#ltool button { padding: 0 11px; font-size: 13.5px; font-weight: 600; display: flex; gap: 6px; align-items: center; } #ltool button:hover { background: var(--soft); }
#menu { position: fixed; z-index: 20; width: 280px; max-height: min(430px, 70vh); overflow: auto; background: var(--card); border-radius: 16px; padding: 8px; box-shadow: var(--lift), 0 0 0 1px var(--line); }
#menu p { margin: 8px 10px 2px; font-size: 13px; color: var(--muted); font-weight: 600; } #menu p:empty { display: none; }
#menu button { width: 100%; text-align: start; padding: 6px 10px; display: flex; gap: 10px; align-items: center; font-size: 14.5px; min-height: 44px; } #menu button:hover { background: var(--soft); }
#menu button svg { color: var(--c, var(--muted)); } #menu button span { flex: 1; } #menu button small { color: var(--muted); display: block; } #menu [data-talk] b { font-weight: 600; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
#menu input { width: 100%; min-height: 44px; border: 1px solid var(--line); border-radius: 10px; padding: 8px 11px; font-size: 16px; background: var(--bg); margin: 4px 0; }
#toast { position: absolute; left: 50%; top: 14px; transform: translateX(-50%); width: max-content; max-width: min(480px, calc(100% - 24px)); background: var(--ink); color: var(--bg); padding: 11px 16px; border-radius: 12px; font-weight: 600; z-index: 9; pointer-events: none; }
#look { position: absolute; left: 50%; bottom: 14px; width: max-content; transform: translateX(-50%); z-index: 8; background: var(--card); border-radius: 16px; box-shadow: var(--lift); padding: 8px 8px 8px 16px; display: flex; gap: 8px; align-items: center; max-width: calc(100% - 24px); flex-wrap: wrap; } #look span { flex: 1 1 200px; } #look .turn { display: flex; align-items: center; } #look .turn b { min-width: 58px; text-align: center; font-variant-numeric: tabular-nums; }
.seg2 { display: inline-flex; background: var(--soft); border-radius: 12px; padding: 3px; } .seg2 button { padding: 0 14px; font-weight: 600; white-space: nowrap; } .seg2 [aria-pressed=true] { background: var(--card); box-shadow: 0 1px 3px rgb(0 0 0 / .16); }
.seg2.wide { display: flex; margin: 2px 0 12px; } .seg2.wide button { flex: 1; padding: 0 8px; min-height: 44px; } .seg2.wide b { font-variant-numeric: tabular-nums; color: var(--muted); margin-inline-start: 4px; }
#body h2.name { font-size: 20px; line-height: 1.25; letter-spacing: -.01em; margin: 0 0 6px; } #body .runs { list-style: none; margin: 8px 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; } .runs li { flex: 1 1 96px; background: var(--soft); border-radius: 12px; padding: 7px 10px; font-size: 13px; line-height: 1.3; color: var(--ink2); } .runs b { display: block; font-size: 20px; line-height: 1.2; color: var(--ink); font-variant-numeric: tabular-nums; } .orders { padding: 8px 0 4px; } .orders [aria-pressed=true] { background: var(--soft); border-color: var(--ink2); font-weight: 650; }
#walk { position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); width: min(720px, calc(100% - 24px)); background: var(--card); border-radius: 18px; padding: 10px 10px 8px 14px; z-index: 6; box-shadow: var(--lift); display: grid; grid-template-columns: auto minmax(0, 1fr) auto; gap: 2px 14px; align-items: center; }
#walk p { margin: 0; min-height: 40px; font-size: 14px; line-height: 1.4; color: var(--ink2); } #walk p b { color: var(--ink); font-size: 16px; margin-inline-end: 6px; } #walk p span { color: var(--muted); margin-inline-start: 6px; white-space: nowrap; }
#walk input { grid-column: 2; width: 100%; height: 26px; margin: 0; accent-color: var(--violet); cursor: ew-resize; } #walk div { grid-column: 3; grid-row: 1 / 3; display: flex; gap: 2px; } #walk .ic { min-width: 44px; min-height: 44px; } #walk [data-follow="by -1"] svg { transform: scaleX(-1); } #walk .ic:disabled { opacity: .35; }
#rider { position: absolute; transform: translate(-50%, -50%) scale(var(--z, 1)); background: var(--violet); color: var(--on); font-weight: 700; font-size: 13.5px; line-height: 1; padding: 7px 11px; border-radius: 15px; box-shadow: 0 0 0 2.5px var(--card), var(--lift); white-space: nowrap; pointer-events: none; z-index: 6; font-variant-numeric: tabular-nums; }
#rider.rests { transform: translate(-50%, calc(-50% - 19px * var(--z, 1))) scale(var(--z, 1)); }
/* What waits at a stage, and the way of an issue, are long: only the field for Claude stays under them. */
.follows #chat { flex: none; min-height: 0; } .follows #log, .follows #talks, .follows #new-talk { display: none; }
.times { position: absolute; left: 12px; bottom: -11px; height: 24px; border-radius: 12px; padding: 0 9px; font-size: 13px; line-height: 24px; font-weight: 700; color: var(--on); background: var(--violet); }
#body #find-issue { margin: 4px 0 6px; width: 100%; border-color: var(--line); background: var(--bg); min-height: 44px; font-size: 16px; padding: 8px 12px; } #body h3.way { font-size: 16.5px; line-height: 1.35; margin: 4px 0 6px; } .way a { color: var(--violet); } #body .quiet { margin-inline-start: -10px; } #body .quiet svg { transform: scaleX(-1); }

/* the replay */
#replay { position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); width: min(880px, calc(100% - 24px)); background: var(--card); border-radius: 18px; padding: 10px 12px 8px 14px; z-index: 6; box-shadow: var(--lift); display: grid; grid-template-columns: auto minmax(0, 1fr) auto auto; gap: 2px 14px; align-items: center; }
#replay .play, #walk .play { width: 48px; height: 48px; border-radius: 50%; background: var(--violet); color: var(--on); display: grid; place-items: center; grid-row: 1 / 3; } #replay .play svg, #walk .play svg { width: 22px; height: 22px; }
#replay-at { margin: 0; font-variant-numeric: tabular-nums; color: var(--muted); font-size: 13.5px; } #replay-at b { color: var(--ink); font-size: 16px; margin-inline-end: 8px; }
#replay .time { grid-column: 2; grid-row: 2; } #replay [data-replay=now] { grid-column: 3; grid-row: 1 / 3; } #replay [data-replay=close] { grid-column: 4; grid-row: 1 / 3; }
#replay .time svg { display: block; width: 100%; height: 30px; } #replay rect { fill: var(--line); } #replay rect.on { fill: var(--violet); }
#replay input { display: block; width: 100%; height: 32px; margin: -6px 0; accent-color: var(--violet); cursor: ew-resize; }
.days { position: relative; height: 18px; font-size: 12px; color: var(--muted); } .days span { position: absolute; transform: translateX(-50%); white-space: nowrap; }
#replay .hint { grid-column: 2 / -1; margin: 2px 0 0; font-size: 12.5px; } #replay .hint i { display: inline-block; width: 10px; height: 10px; margin-inline: 0 5px; } #replay .hint i.rd, #replay .hint i.nu { margin-inline-start: 12px; }
.sq { background: var(--blue); } .rd { background: var(--orange); border-radius: 50%; }

/* the side: details above, the chat below */
#dock { position: relative; background: var(--card); border-inline-start: 1px solid var(--line); display: flex; flex-direction: column; min-height: 0; z-index: 5; } .shut #dock { display: none; }
#grip { position: absolute; inset-inline-start: -6px; top: 0; bottom: 0; width: 12px; cursor: col-resize; z-index: 3; touch-action: none; outline: none; }
#grip::before { content: ''; position: absolute; top: 0; bottom: 0; left: 5px; width: 2px; background: transparent; transition: background .12s; } #grip::after { content: ''; position: absolute; top: calc(50% - 22px); left: 3px; width: 6px; height: 44px; border-radius: 3px; background: var(--line); box-shadow: 0 0 0 1.5px var(--card); transition: background .12s; }
#grip:hover::before, #grip:focus-visible::before, .sizing #grip::before { background: var(--violet); } #grip:hover::after, #grip:focus-visible::after, .sizing #grip::after { background: var(--violet); }
#top { flex: 1.45 1 0; min-height: 0; display: flex; flex-direction: column; border-bottom: 1px solid var(--line); }
#topbar { display: flex; align-items: center; gap: 6px; padding: 8px 8px 6px 18px; font-weight: 650; color: var(--c, var(--ink)); } #topbar span { flex: 1; }
#body { overflow: auto; padding: 0 18px 20px; flex: 1; }
#body textarea, #body input:not([type=checkbox]) { width: calc(100% + 16px); margin: 0 -8px; border: 1px solid transparent; border-radius: 9px; background: none; padding: 5px 7px; font-size: 15px; resize: none; display: block; field-sizing: content; min-height: 34px; line-height: 1.4; }
#body textarea:hover:not(:disabled), #body input:hover { border-color: var(--line); } #body textarea:focus, #body input:focus { background: var(--bg); border-color: var(--violet); outline: 0; }
#body #f_name { font-size: 20px; font-weight: 700; line-height: 1.25; letter-spacing: -.01em; } #body #f_line { color: var(--muted); }
#body h3 { font-size: 14px; margin: 20px 0 4px; } #body p { margin: 6px 0; } #body .last { margin-top: 18px; } .hint { color: var(--muted); font-size: 13.5px; }
.row { display: grid; grid-template-columns: 118px 1fr; gap: 10px; align-items: start; padding: 2px 0; } .row > label { color: var(--muted); font-size: 13.5px; padding-top: 8px; line-height: 1.3; }
select { appearance: none; border: 1px solid transparent; border-radius: 9px; background: var(--soft) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%23888' stroke-width='1.8'/%3E%3C/svg%3E") no-repeat right 11px center; padding: 6px 28px 6px 10px; min-height: 38px; max-width: 100%; text-overflow: ellipsis; font-size: 15px; }
.chk { display: flex; gap: 9px; align-items: center; min-height: 32px; } .chk input { width: 18px; height: 18px; accent-color: var(--violet); }
.grp { border: 1px solid var(--line); border-radius: 14px; padding: 10px 12px; margin: 9px 0; background: var(--bg); } .grp.over { border-color: var(--violet); background: var(--soft); }
.grp .h { display: flex; gap: 6px; align-items: center; } .grp .h select { font-weight: 650; flex: 0 1 auto; } .grp .h span { color: var(--muted); font-size: 13.5px; flex: 1; } .grp .h span.none { flex: none; }
.grp ul { list-style: none; margin: 6px 0 0; padding: 0; } .grp li { display: flex; align-items: flex-start; gap: 4px; position: relative; } .grp li::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--muted); margin: 14px 6px 0 4px; flex: none; cursor: grab; } #body .grp textarea { margin: 0; width: auto; flex: 1; }
.ic { min-width: 34px; min-height: 34px; display: grid; place-items: center; color: var(--muted); flex: none; } .ic:hover { background: var(--soft); color: var(--ink); } .ic svg { width: 16px; height: 16px; }
.lk { color: var(--muted); padding: 9px 9px 0; } .lk svg { width: 15px; height: 15px; }
.add { color: var(--violet); font-weight: 600; padding: 0 8px; min-height: 36px; } .ex { display: flex; gap: 6px; align-items: center; padding: 3px 0; } #body .ex input { flex: 1 1 40%; margin: 0; width: auto; } .ex select { flex: 1 1 52%; }
.find { border-radius: 14px; padding: 11px 13px; margin: 9px 0; background: var(--soft); } .find.bad { background: color-mix(in srgb, var(--red) 13%, var(--card)); } #body .find p { margin: 0 0 4px; } .find button { font-weight: 650; color: var(--violet); padding: 0 10px 0 0; min-height: 36px; margin-inline-end: 8px; }
.ids { display: flex; flex-wrap: wrap; gap: 0 10px; font-size: 14px; } .ids a { color: var(--violet); min-height: 28px; display: inline-flex; align-items: center; }
.rev { display: flex; gap: 10px; text-align: start; padding: 9px 10px; margin: 0 -10px; width: calc(100% + 20px); align-items: flex-start; } .rev:hover, .rev[aria-current=true] { background: var(--soft); }
.warn { display: block; border-inline-start: 4px solid var(--b1); padding-inline-start: 12px; margin-bottom: 8px; border-radius: 4px 10px 10px 4px; } .warn.now { border-color: var(--b3); } .rev.warn { margin-inline: 0; width: 100%; } .warn > b, .warn em { display: block; font-style: normal; } .warn em { margin-top: 5px; color: var(--ink2); } .looked { display: flex; gap: 10px; align-items: center; justify-content: space-between; margin-bottom: 10px; } #body .looked p { margin: 0; } .looked .pill { flex: none; min-height: 48px; }
.rev time { font-size: 13px; color: var(--muted); flex: none; width: 62px; padding-top: 1px; } .rev span { flex: 1; } .rev small { display: block; color: var(--muted); font-size: 13px; }
.sug { border: 1px solid var(--line); border-radius: 16px; padding: 12px 14px; margin: 10px 0; } .sug h4 { margin: 0 0 4px; font-size: 15.5px; display: flex; gap: 9px; align-items: flex-start; line-height: 1.35; cursor: pointer; }
.sug h4 em { font-style: normal; min-width: 22px; height: 22px; border-radius: 11px; background: var(--violet); color: var(--on); display: grid; place-items: center; font-size: 12.5px; flex: none; } .sug ul { margin: 6px 0; padding-inline-start: 18px; color: var(--ink2); font-size: 14px; }
.sug.open:not(.on) { padding: 0; } .sug.open:not(.on) h4 { margin: 0; padding: 12px 14px; border-radius: 16px; } .sug.open:not(.on) h4:hover { background: var(--soft); } .sug.on { border-color: var(--violet); }
.sug h4 button { min-height: 0; text-align: start; font-weight: inherit; }
.sug .b { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; } .sug.accepted, .sug.rejected { opacity: .62; } .sug.accepted em { background: var(--green); } .sug.rejected em { background: var(--grey); }
#chat { flex: 1 1 0; min-height: 230px; display: flex; flex-direction: column; } #chatbar { display: flex; align-items: center; padding: 6px 8px 0 18px; font-weight: 650; color: var(--muted); font-size: 13.5px; } #chatbar span { flex: 1; } #chatbar .quiet { font-size: 13.5px; gap: 6px; min-height: 34px; } #chatbar { container-type: inline-size; flex: none; } @container (max-width: 310px) { #chatbar span:has(+ #talks:not([hidden])) { visibility: hidden; } } #chatbar .quiet svg { width: 16px; height: 16px; }
#log { flex: 1; overflow: auto; padding: 8px 18px; overflow-wrap: break-word; }
.msg { margin: 0 0 12px; white-space: pre-wrap; } .msg.me { background: var(--soft); border-radius: 14px; padding: 8px 12px; margin-inline-start: 36px; } .msg.t { color: var(--muted); }
.did { border: 1px solid var(--line); border-radius: 14px; padding: 9px 13px; margin: 0 0 12px; font-size: 14px; } .did ul { margin: 0; padding-inline-start: 18px; } .did button { color: var(--violet); font-weight: 650; min-height: 36px; margin-inline-end: 14px; }
.team p { margin: 4px 0 10px; white-space: pre-wrap; } .team .foot { display: grid; gap: 7px; justify-items: start; } .team button.main { color: var(--on); min-height: 44px; margin: 0; } .team button:disabled { opacity: .6; } .team small { color: var(--muted); } .team small[role=alert] { color: var(--red); } .team a { color: var(--violet); font-weight: 600; } .team .ilive { max-width: none; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 0 8px; } .chips button { border: 1px solid var(--line); border-radius: 18px; padding: 5px 12px; font-size: 14px; text-align: start; min-height: 36px; line-height: 1.3; } .chips button:hover { background: var(--soft); }
#ask { margin: 0 12px 12px; border: 1.5px solid var(--line); border-radius: 18px; padding: 6px 6px 6px 14px; background: var(--bg); } #ask:focus-within { border-color: var(--violet); }
#about { font-size: 13px; color: var(--muted); display: flex; align-items: center; gap: 4px; padding-top: 2px; } #about b { color: var(--ink2); font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#ask div:last-child { display: flex; align-items: flex-end; gap: 6px; } #say { flex: 1; border: 0; background: none; resize: none; outline: 0; font-size: 16px; padding: 8px 0; max-height: 150px; field-sizing: content; min-height: 40px; }
#send { width: 40px; height: 40px; border-radius: 13px; background: var(--violet); color: var(--on); display: grid; place-items: center; flex: none; } #sheet { display: none; }

@media (max-width: 1500px) { .bar button[data-add] span { display: none; } }
/* A phone: the side is a sheet at the bottom. dom.ts isPhone has the same width. */
@media (max-width: 820px) {
  #map, #map.shut { grid-template: auto auto minmax(0, 1fr) auto / minmax(0, 1fr); }
  #dock { grid-row: 4; }
  #legend { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; } #legend section { flex: none; }
  header { padding: 6px 10px; gap: 6px; overflow-x: auto; scrollbar-width: none; } header .lab { display: none; } header .pill { padding: 0 11px; } #saved, #open-side { display: none; } #draft { max-width: 150px; }
  #dock, .shut #dock { display: flex; border-inline-start: 0; border-top: 1px solid var(--line); max-height: 62vh; border-radius: 18px 18px 0 0; }
  #grip, #close-side { display: none; } #chatbar { padding-top: 0; } #chatbar .quiet, #chatbar .ic { min-height: 44px; min-width: 44px; } #sheet { display: block; width: 100%; min-height: 26px; } #sheet::before { content: ''; display: block; width: 44px; height: 5px; border-radius: 3px; background: var(--line); margin: 0 auto; }
  .shut #top, .shut #log, .shut #chatbar, .follows #chatbar { display: none; } #map:not(.shut) #dock { height: 62vh; } #chat { min-height: 0; } .shut #chat { flex: none; } #ask { margin-top: 4px; }
  #map:not(.shut) #top:not([hidden]) { flex: 3 1 0; } #map:not(.shut) #top:not([hidden]) + #chat { flex: none; } #map:not(.shut) #top:not([hidden]) + #chat :is(#log, #chatbar) { display: none; }
  .bar { bottom: 8px; justify-content: flex-start; } .bar span { display: none; } #look, #replay, #walk { bottom: 8px; }
  #walk { padding: 10px; } #walk p { grid-column: 1 / -1; grid-row: 1; min-height: 60px; padding: 0 4px; } #walk .play { grid-row: 2; width: 44px; height: 44px; } #walk input { grid-row: 2; } #walk div { grid-row: 2; }
  #replay { grid-template-columns: auto minmax(0, 1fr) auto; } #replay [data-replay=now] { grid-row: 1; grid-column: 3; } #replay [data-replay=close] { grid-row: 2; grid-column: 3; } #replay .hint { display: none; } #replay-at b { font-size: 14.5px; } .days span:nth-child(even) { display: none; }
}
@media (prefers-reduced-motion: reduce) { * { transition: none !important; animation: none !important; } }
`;
