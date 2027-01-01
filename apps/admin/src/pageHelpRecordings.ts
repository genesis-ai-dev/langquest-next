/**
 * The page Help recordings (sources/helpRecordings.ts, docs/localization.md "Help audio"): what the weekly job did that
 * records the new words of the app's ? help in each app language. First the last run in one sentence and four numbers,
 * then each language with the words it recorded, each a link that plays, then the earlier runs. Browser code, and
 * everything shown is escaped. Names start with hr.
 */

export const HELP_RECORDINGS_CSS = String.raw`
.hrwords > summary { min-height: 32px; display: inline-flex; align-items: center; cursor: pointer; color: var(--primary); font-weight: 600; }
.hrwords a { color: var(--primary); font-weight: 600; text-decoration: none; }
.hrwords ul { margin: 4px 0 8px; padding-inline-start: 18px; display: grid; gap: 6px; } .hrwords li { overflow-wrap: anywhere; }
`;

/** When the job runs: Sundays at 08:15 UTC. apps/admin/test/helpRecordings.test.ts holds this to the workflow file. */
export const HELP_RECORDINGS_AT = { day: 0, hour: 8, minute: 15 };

/** Pure: apps/admin/test/helpRecordings.test.ts runs these with new Function, with the page's own esc, num, stat, table, when and outLink. */
export const HELP_RECORDINGS_LOGIC = String.raw`
const HR_AT = ${JSON.stringify(HELP_RECORDINGS_AT)};
const HR_RUNS = 'https://github.com/genesis-ai-dev/langquest-next/actions/';
/** A run says how far it is after each 800 lines, about every 15 minutes: quiet for this long, it was cut off. */
const HR_QUIET = 3 * 3600000;
const hrSum = (run, key) => run.languages.reduce((n, l) => n + (l[key] || 0), 0);
const hrMany = (n, one) => num(n) + ' ' + one + (n === 1 ? '' : 's');
const hrDay = (t) => new Date(t).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
/** The next time the job starts, after now. */
function hrNext(now) {
  const d = new Date(now);
  d.setUTCHours(HR_AT.hour, HR_AT.minute, 0, 0);
  while (d.getUTCDay() !== HR_AT.day || d.getTime() <= now) d.setUTCDate(d.getUTCDate() + 1);
  return d;
}
/** How a run went: its word and its color. */
function hrState(run, now) {
  if (!run.finishedAt) return now - Date.parse(run.savedAt) < HR_QUIET ? ['Running now', 'info'] : ['Stopped before its end', 'bad'];
  if (run.problem) return ['Failed', 'bad'];
  return hrSum(run, 'made') < hrSum(run, 'missing') ? ['Done in part', 'warn'] : ['Done', 'good'];
}
/** What a run did, in one or two sentences. */
function hrSaid(run) {
  const missing = hrSum(run, 'missing'), made = hrSum(run, 'made'), failed = hrSum(run, 'failed');
  if (!missing) return 'Every help line had a recording already.';
  return 'It recorded ' + num(made) + ' of the ' + hrMany(missing, 'line') + ' that had no recording.' +
    (failed ? ' ' + hrMany(failed, 'line') + ' had no good sound: the next run tries again.' : '');
}
/** The words a language got, behind a tap, each with a link that plays its recording. */
function hrWords(l) {
  const list = (l.examples || []).filter((x) => /^[0-9a-f]{16}$/.test(x[0]));
  if (!list.length) return '';
  return '<details class="hrwords"><summary>' + (list.length < l.made ? 'Hear ' + num(list.length) + ' of them' : 'Hear them') + '</summary>' + openList('<ul>' +
    list.map((x) => '<li>' + outLink('https://app.langquest.org/api/help-audio/' + encodeURIComponent(l.language) + '/' + x[0] + '.m4a', '▶ Play') + ' <span dir="auto">' + esc(x[1]) + '</span></li>').join('') + '</ul>') + '</details>';
}
function helpRecordingsHtml(runs, now) {
  now = now || Date.now();
  const next = 'The job runs each Sunday. The next run is ' + esc(hrDay(hrNext(now))) + '.';
  const links = '<p>' + outLink(HR_RUNS + 'workflows/help-recordings.yml', 'The runs on GitHub') + '</p>';
  if (!runs || !runs.length) return '<p>No run yet. ' + next + '</p>' + links;
  const last = runs[0], state = hrState(last, now), lines = hrSum(last, 'lines'), open = hrSum(last, 'missing') - hrSum(last, 'made');
  const run = (r) => outLink(HR_RUNS + 'runs/' + Number(r.run), esc(hrDay(r.startedAt)));
  let h = '<p><span class="tag ' + state[1] + '">' + state[0] + '</span> <b>Last run: ' + esc(hrDay(last.startedAt)) + '.</b> ' + hrSaid(last) + '</p>' +
    (last.problem ? '<p class="notice red">' + esc(last.problem) + '</p>' : '') +
    '<div class="stats">' +
      stat(lines ? (open ? Math.min(99.9, Math.floor((lines - open) / lines * 1000) / 10) : 100) + '%' : '–', 'of help lines have a recording', open ? 'warn' : 'good', num(lines - open) + ' of ' + num(lines) + ' lines') +
      stat(num(hrSum(last, 'made')), 'lines recorded in the last run', '', 'in ' + hrMany(last.languages.filter((l) => l.made).length, 'language')) +
      stat('US$' + Number(last.usd || 0).toFixed(2), 'for Gemini in the last run', '', 'US$' + runs.reduce((n, r) => n + Number(r.usd || 0), 0).toFixed(2) + ' for ' + hrMany(runs.length, 'run') + ' on this page') +
      stat(esc(hrDay(hrNext(now))), 'next run') + '</div>' +
    '<h3>Each language in the last run</h3>' + table([
      { h: 'Language', v: (l) => esc(l.name || l.language) },
      { h: 'Help lines', n: true, v: (l) => num(l.lines) },
      { h: 'Had no recording', n: true, v: (l) => num(l.missing) },
      { h: 'Recorded', n: true, v: (l) => num(l.made) },
      { h: 'No good sound', n: true, v: (l) => (l.failed ? '<span class="warn">' + num(l.failed) + '</span>' : '0') },
      { h: 'New words', v: hrWords }
    ], last.languages);
  if (runs.length > 1) h += '<h3>Earlier runs</h3>' + table([
    { h: 'Run', v: run },
    { h: 'Result', v: (r) => { const s = hrState(r, now); return '<span class="tag ' + s[1] + '">' + s[0] + '</span>' + (r.problem ? '<br><small>' + esc(r.problem) + '</small>' : ''); } },
    { h: 'Had no recording', n: true, v: (r) => num(hrSum(r, 'missing')) },
    { h: 'Recorded', n: true, v: (r) => num(hrSum(r, 'made')) },
    { h: 'No good sound', n: true, v: (r) => num(hrSum(r, 'failed')) },
    { h: 'Cost', n: true, v: (r) => 'US$' + Number(r.usd || 0).toFixed(2) }
  ], runs.slice(1));
  return h + links;
}
`;
