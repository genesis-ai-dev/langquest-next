/**
 * The Tutorial videos page's tab "YouTube use" (docs/decisions/2026-12-16-count-youtube-units.md): what Google allows
 * the project each day, how many videos went up each day and which, why each day's uploads stopped, the units the
 * jobs counted, and what waits now. One bar a day of YouTube's (midnight to midnight in California), its parts by
 * language; the part that replaced a version less than a week old is striped. A tap on a bar lists that day's videos
 * under the chart. The data is sources/youtubeUse.ts's, in VIDEOS.youtube. Plain JavaScript inside page.ts's script,
 * after pageVideos.ts's; everything shown is escaped.
 */

/** The look. The language colours are the first three of the validated categorical slots, in a fixed order. */
export const YT_CSS = String.raw`
.yt { --yt-en: #257de0; --yt-fr: #f47230; --yt-es: #00b894; --yt-other: #8F9299; }
@media (prefers-color-scheme: dark) { .yt { --yt-en: #338ced; --yt-fr: #e76624; --yt-es: #00a888; --yt-other: #898781; } }
.yt-tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; margin: 12px 0 16px; }
.yt-tile { background: var(--soft); border-radius: 12px; padding: 12px 14px; }
.yt-tile p { margin: 0; font-size: 13px; color: var(--ink2); } .yt-tile b { display: block; font-size: 26px; line-height: 1.2; margin: 4px 0; font-variant-numeric: tabular-nums; color: var(--ink); }
.yt-tile small { color: var(--muted); font-size: 12.5px; line-height: 1.4; display: block; }
.yt-key { display: flex; flex-wrap: wrap; gap: 6px 16px; align-items: center; font-size: 13px; color: var(--ink2); margin: 4px 0 8px; }
.yt-key span { display: inline-flex; gap: 6px; align-items: center; }
.yt-sw { width: 12px; height: 12px; border-radius: 3px; display: inline-block; }
.yt-sw.en { background: var(--yt-en); } .yt-sw.fr { background: var(--yt-fr); } .yt-sw.es { background: var(--yt-es); } .yt-sw.other { background: var(--yt-other); }
.yt-sw.again { background: repeating-linear-gradient(135deg, var(--ink2) 0 2px, transparent 2px 5px); border: 1px solid var(--line); }
.yt-chart { width: 100%; height: auto; display: block; }
.yt-chart text { font-size: 11px; fill: var(--muted); }
.yt-chart .grid { stroke: var(--line); stroke-width: 1; }
.yt-chart .limit { stroke: var(--ink2); stroke-width: 1.5; stroke-dasharray: 5 4; }
.yt-chart .limit-label { fill: var(--ink2); font-weight: 600; }
.yt-chart .en { fill: var(--yt-en); } .yt-chart .fr { fill: var(--yt-fr); } .yt-chart .es { fill: var(--yt-es); } .yt-chart .other { fill: var(--yt-other); }
.yt-chart .hit { fill: transparent; cursor: pointer; } .yt-chart .hit:hover, .yt-chart .hit:focus { fill: var(--soft); opacity: .6; outline: none; }
.yt-chart .on { fill: var(--soft); }
.yt-chart .stop-units { fill: var(--red); } .yt-chart .stop-channel { fill: var(--amber); }
.yt-chart .glyph { stroke: #fff; stroke-width: 1.6; fill: none; stroke-linecap: round; }
.yt-chart .count { fill: var(--ink); font-weight: 600; }
.yt-stop { display: inline-flex; gap: 6px; align-items: center; }
.yt-stop i { width: 14px; height: 14px; border-radius: 50%; display: inline-block; }
.yt-stop i.units { background: var(--red); } .yt-stop i.channel { background: var(--amber); }
.yt-day { margin-top: 12px; border-top: 1px solid var(--line); padding-top: 8px; }
.yt-day h4 { margin: 4px 0 6px; font-size: 15px; }
.yt-day ul { list-style: none; margin: 0; padding: 0; }
.yt-day li { display: grid; grid-template-columns: 64px 92px minmax(0, 1fr); gap: 10px; padding: 6px 0; border-top: 1px solid var(--line); font-size: 14px; align-items: baseline; }
.yt-day li small { color: var(--muted); }
.yt-day li .again { color: var(--amber); font-weight: 600; }
.yt-wait { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0 0; }
.yt-wait span { white-space: nowrap; display: inline-flex; gap: 6px; align-items: center; background: var(--raised); border-radius: 999px; padding: 2px 10px 2px 6px; font-size: 12.5px; }
@media (max-width: 760px) { .yt-day li { grid-template-columns: 56px minmax(0, 1fr); } .yt-day li > :nth-child(2) { grid-column: 2; } }
`;

/** Pure: apps/admin/test/youtubeUse.test.ts runs these with new Function. */
export const YT_LOGIC = String.raw`
/** The languages that have a colour of their own, in the order the bars stack them; any other is Other. */
const YT_LANGS = ['en', 'fr', 'es'];
const ytLang = (l) => (YT_LANGS.includes(l) ? l : 'other');
const YT_AGAIN_MS = 7 * 86400000;
/** An upload that replaced a version put up less than 7 days before it. */
const ytAgain = (u) => !!u.before && Date.parse(u.at) - Date.parse(u.before) < YT_AGAIN_MS;
/** A day's bar, bottom up: for each language its uploads, then those that replaced a version less than 7 days old. */
function ytStack(day) {
  const parts = [];
  for (const l of [...YT_LANGS, 'other']) {
    const mine = day.uploads.filter((u) => ytLang(u.language) === l);
    const again = mine.filter(ytAgain).length;
    if (mine.length - again) parts.push({ lang: l, again: false, n: mine.length - again });
    if (again) parts.push({ lang: l, again: true, n: again });
  }
  return parts;
}
const YT_STOPS = {
  units: 'The day’s 10,000 units ran out',
  channel: 'A channel reached its own day’s limit, and no video of another language waited',
  done: 'Every video that waited went up',
  error: 'The upload job failed',
  none: 'No upload run'
};
/** The tiles: the last 7 days of YouTube's (today among them), and what waits now. */
function ytSummary(yt) {
  const week = yt.days.slice(0, 7);
  const ups = week.flatMap((d) => d.uploads);
  const again = ups.filter(ytAgain).length;
  const out = week.filter((d) => d.stop === 'units').length;
  const counted = week.filter((d) => d.units !== null);
  const waits = yt.waiting.reduce((s, w) => s + w.videos, 0);
  return { uploads: ups.length, perDay: Math.round(ups.length / 7), again, againShare: ups.length ? Math.round((100 * again) / ups.length) : 0,
    unitsOut: out, days: week.length, waits, counted: counted.length, unitsAvg: counted.length ? Math.round(counted.reduce((s, d) => s + d.units, 0) / counted.length) : null };
}
/** What a day's bar says when pointed at: the date, the videos by language, why it stopped, and the units counted. */
function ytDaySaid(day, name) {
  const n = (l) => day.uploads.filter((u) => ytLang(u.language) === l).length;
  const by = [...YT_LANGS, 'other'].filter((l) => n(l)).map((l) => (l === 'other' ? 'other languages' : name(l)) + ' ' + n(l)).join(', ');
  const again = day.uploads.filter(ytAgain).length;
  return ytDate(day.day) + ': ' + day.uploads.length + (day.uploads.length === 1 ? ' video' : ' videos') + (by ? ' (' + by + ')' : '') +
    (again ? '; ' + again + ' replaced a version less than 7 days old' : '') + '. ' + YT_STOPS[day.stop] + '.' +
    (day.units !== null ? ' Units counted: ' + day.units.toLocaleString('en-US') + ' of 10,000.' : '');
}
/** A day of YouTube's, YYYY-MM-DD, as "Dec 15". */
const ytDate = (day) => new Date(day + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
/** The top of the chart: Google's 100 uploads, or more when a day had more. */
const ytTop = (days) => Math.max(100, ...days.map((d) => d.uploads.length));
`;

/** Drawing; uses page.ts's esc, num, table and languageName, and pageOpsVideos.ts's VIDEOS. */
export const YT_SCRIPT = String.raw`
// ---- the Tutorial videos page's tab YouTube use (pageYouTubeUse.ts) ----
let ytDay = null;
/** When Google's day begins, in the viewer's own time: midnight in California. */
function ytReset() {
  const now = new Date();
  const hour = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', hourCycle: 'h23' });
  for (let h = 0; h < 24; h += 1) {
    const t = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), h));
    if (Number(hour.format(t)) === 0) return t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return '';
}
/** The chart: a bar a day, the oldest at the left, Google's limit of 100 uploads as a dashed line, why each day stopped above it. */
function ytChart(days, chosen) {
  const W = 760, H = 250, L = 34, R = 8, T = 22, B = 30;
  const top = ytTop(days), list = [...days].reverse();
  const step = (W - L - R) / list.length, bw = Math.min(22, step * 0.62);
  const y = (n) => T + (H - T - B) * (1 - n / top);
  let s = '<svg class="yt-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Videos put on YouTube each day, by language">';
  for (const g of [0, 25, 50, 75]) s += '<line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(g) + '" y2="' + y(g) + '"/><text x="' + (L - 6) + '" y="' + (y(g) + 4) + '" text-anchor="end">' + g + '</text>';
  s += '<line class="limit" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(100) + '" y2="' + y(100) + '"/><text x="' + (L - 6) + '" y="' + (y(100) + 4) + '" text-anchor="end">100</text>' +
    '<text class="limit-label" x="' + (L + 6) + '" y="' + (y(100) - 6) + '">Google’s limit: 100 uploads a day</text>';
  s += '<defs><pattern id="yt-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(135)"><rect width="5" height="5" fill="transparent"/><line x1="0" y1="0" x2="0" y2="5" stroke="#fff" stroke-width="2.2" opacity=".75"/></pattern></defs>';
  list.forEach((d, i) => {
    const cx = L + step * i + step / 2, x = cx - bw / 2;
    s += '<rect class="hit' + (d.day === chosen ? ' on' : '') + '" x="' + (L + step * i) + '" y="' + T + '" width="' + step + '" height="' + (H - T - B + 4) + '" tabindex="0" role="button" data-ytday="' + esc(d.day) + '" data-help="' + esc(ytDaySaid(d, languageName)) + '" aria-label="' + esc(ytDaySaid(d, languageName)) + '"/>';
    let base = 0;
    for (const p of ytStack(d)) {
      const y0 = y(base), y1 = y(base + p.n), h = Math.max(1, y0 - y1 - 2);
      s += '<rect class="' + p.lang + '" x="' + x + '" y="' + y1 + '" width="' + bw + '" height="' + h + '" rx="2" pointer-events="none"/>';
      if (p.again) s += '<rect x="' + x + '" y="' + y1 + '" width="' + bw + '" height="' + h + '" rx="2" fill="url(#yt-hatch)" pointer-events="none"/>';
      base += p.n;
    }
    if (d.uploads.length) s += '<text class="count" x="' + cx + '" y="' + (y(base) - (d.stop === 'units' || d.stop === 'channel' ? 18 : 4)) + '" text-anchor="middle" pointer-events="none">' + d.uploads.length + '</text>';
    if (d.stop === 'units' || d.stop === 'channel') {
      const sy = y(base) - 9;
      s += '<circle class="stop-' + d.stop + '" cx="' + cx + '" cy="' + sy + '" r="6" pointer-events="none"/>' +
        (d.stop === 'units' ? '<path class="glyph" d="M' + (cx - 3) + ' ' + sy + 'h6" pointer-events="none"/>' : '<path class="glyph" d="M' + (cx - 1.5) + ' ' + (sy - 3) + 'v6M' + (cx + 1.5) + ' ' + (sy - 3) + 'v6" pointer-events="none"/>');
    }
    if (i % 2 === (list.length - 1) % 2) s += '<text x="' + cx + '" y="' + (H - B + 16) + '" text-anchor="middle" pointer-events="none">' + esc(ytDate(d.day)) + '</text>';
  });
  return s + '</svg>';
}
/** The videos of one day, the first up first. */
function ytDayList(d) {
  if (!d) return '';
  const rows = d.uploads.map((u) => {
    const gap = u.before ? Math.round((Date.parse(u.at) - Date.parse(u.before)) / 86400000) : null;
    const said = u.before ? (ytAgain(u) ? '<span class="again">Replaced the version from ' + (gap < 1 ? 'the day before' : gap === 1 ? '1 day before' : gap + ' days before') + '</span>'
      : 'Replaced the version from ' + gap + ' days before') : 'First version in this language';
    return '<li><small>' + esc(new Date(u.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })) + '</small><span><span class="yt-sw ' + ytLang(u.language) + '"></span> ' + esc(languageName(u.language)) + '</span>' +
      '<span><b>' + ytLink(u.youtube, esc(u.video)) + '</b><br><small>' + said + '</small></span></li>';
  }).join('');
  const parts = d.parts ? Object.entries(d.parts).filter((x) => x[1]).sort((a, b) => b[1] - a[1]).map((x) => esc(YT_PARTS[x[0]] || x[0]) + ' ' + num(x[1])).join(', ') : '';
  return '<div class="yt-day" id="yt-day"><h4>' + esc(ytDate(d.day)) + ': ' + num(d.uploads.length) + (d.uploads.length === 1 ? ' video' : ' videos') + '</h4>' +
    '<p><span class="yt-stop">' + (d.stop === 'units' || d.stop === 'channel' ? '<i class="' + d.stop + '"></i>' : '') + esc(YT_STOPS[d.stop]) + '.</span>' +
    (d.emptyRuns ? ' <small class="muted">' + num(d.emptyRuns) + (d.emptyRuns === 1 ? ' later run' : ' later runs') + ' found no units left.</small>' : '') + '</p>' +
    (d.units !== null ? '<p>Units counted: <b>' + num(d.units) + '</b> of 10,000' + (parts ? ' <small class="muted">(' + parts + ')</small>' : '') + '</p>' : '') +
    (rows ? '<ul>' + rows + '</ul>' : '<p class="muted">No video went up on this day.</p>') + '</div>';
}
/** The parts of the units, in words. */
const YT_PARTS = { home: 'channel home pages', playlists: 'playlists', videos: 'old versions unlisted', channel: 'channel looks', comments: 'comments', other: 'other' };
/** The tab: the tiles, what waits, the chart with its key, the chosen day's videos, and the same as a table. */
function youtubeUseHtml(d) {
  const yt = d.youtube;
  if (!yt) return '<p class="muted">The server has not sent YouTube’s days yet. They come with the next update of the dashboard.</p>';
  const s = ytSummary(yt);
  const chosen = yt.days.find((x) => x.day === ytDay) || yt.days.find((x) => x.uploads.length) || yt.days[0];
  const wait = yt.waiting.map((w) => '<span><span class="yt-sw ' + ytLang(w.language) + '"></span>' + esc(languageName(w.language)) + ' ' + num(w.videos) + ' <small class="muted">since ' + esc(ytDate(w.since.slice(0, 10))) + '</small></span>').join('');
  let h = '<div class="yt"><div class="yt-tiles">' +
    '<div class="yt-tile"><p data-help-key="Google allows each day">Google allows each day</p><b>100 uploads</b><small>and 10,000 units for every other call. Google’s day starts at midnight in California (' + esc(ytReset()) + ' your time).</small></div>' +
    '<div class="yt-tile"><p data-help-key="Put up in the last 7 days">Put up in the last 7 days</p><b>' + num(s.uploads) + '</b><small>About ' + num(s.perDay) + ' a day. The units ran out on ' + num(s.unitsOut) + ' of ' + num(s.days) + ' days.' +
      (s.unitsAvg !== null ? ' Units counted: about ' + num(s.unitsAvg) + ' a day.' : '') + '</small></div>' +
    '<div class="yt-tile"><p data-help-key="Replaced a version less than 7 days old">Replaced a version less than 7 days old</p><b>' + num(s.againShare) + '%</b><small>' + num(s.again) + ' of the ' + num(s.uploads) + ' uploads.</small></div>' +
    '<div class="yt-tile"><p data-help-key="Waits for YouTube now">Waits for YouTube now</p><b>' + num(s.waits) + (s.waits === 1 ? ' video' : ' videos') + '</b>' + (wait ? '<div class="yt-wait">' + wait + '</div>' : '<small>Nothing waits.</small>') + '</div></div>';
  h += scoreList(d);
  h += '<h3 data-help-key="Videos put on YouTube each day">Videos put on YouTube each day</h3><div class="yt-key">' +
    [...YT_LANGS, 'other'].map((l) => '<span><i class="yt-sw ' + l + '"></i>' + esc(l === 'other' ? 'Other languages' : languageName(l)) + '</span>').join('') +
    '<span><i class="yt-sw again"></i>Replaced a version less than 7 days old</span>' +
    '<span class="yt-stop"><i class="units"></i>' + esc(YT_STOPS.units) + '</span><span class="yt-stop"><i class="channel"></i>Spanish or another channel full</span></div>' +
    ytChart(yt.days, chosen && chosen.day) + '<p class="muted">Days run from midnight to midnight in California, as Google’s days do. Tap a day to see its videos.</p>' + ytDayList(chosen);
  h += '<details class="vtech"><summary>Table</summary>' + table([
    { h: 'Day', v: (x) => esc(ytDate(x.day)) },
    { h: 'Videos', v: (x) => num(x.uploads.length) },
    ...YT_LANGS.map((l) => ({ h: languageName(l), v: (x) => num(x.uploads.filter((u) => u.language === l).length) })),
    { h: 'Replaced a version less than 7 days old', v: (x) => num(x.uploads.filter(ytAgain).length) },
    { h: 'Why it stopped', v: (x) => esc(YT_STOPS[x.stop]) },
    { h: 'Units counted', v: (x) => (x.units === null ? '' : num(x.units)) }
  ], yt.days) + '</details></div>';
  return h;
}
document.addEventListener('click', (e) => {
  const t = e.target.closest ? e.target.closest('[data-ytday]') : null;
  if (!t || !VIDEOS) return;
  ytDay = t.dataset.ytday;
  const part = $('video-part');
  if (part) { part.innerHTML = videoPart(VIDEOS); annotate(part); const day = $('yt-day'); if (day) day.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
});
document.addEventListener('keydown', (e) => {
  const t = e.target.closest ? e.target.closest('[data-ytday]') : null;
  if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); t.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
});
`;
