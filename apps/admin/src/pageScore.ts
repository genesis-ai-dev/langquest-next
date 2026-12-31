import { WRONG } from '../../../server/tutorialTruth';

/**
 * The upload score of a tutorial video on every page that shows one (docs/decisions/2026-12-28-the-upload-order-is-a-score.md):
 * its number and place on the video, what the number is made of, and the formula with the reason for it, so that a
 * person who sees the order knows why before they change it. Caleb, 2026-12-28: "This is to prevent other devs from
 * coming in and misunderstanding why certain videos are being prioritized". The database makes the score and the order
 * (ops.tutorial_queue, read as VideoRow.score); nothing here counts it again. Plain JavaScript inside page.ts's script.
 */
export const SCORE_CSS = String.raw`
.score { font-variant-numeric: tabular-nums; } .scoresum { white-space: nowrap; }
.scorebox { border: 1px solid var(--line); border-radius: 12px; padding: 12px 16px; margin: 0 0 16px; max-width: 820px; }
.scorebox .formula { font-size: 18px; font-weight: 650; margin: 0 0 8px; } .scorebox p { margin: 0 0 8px; font-size: 14px; } .scorebox ol { margin: 0 0 8px; padding-inline-start: 22px; font-size: 14px; } .scorebox li { margin: 2px 0; }
.scorebox dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 4px 12px; margin: 0 0 10px; font-size: 14px; } .scorebox dt { font-weight: 650; white-space: nowrap; } .scorebox dd { margin: 0; color: var(--ink2); }
`;

const DECISION = 'https://github.com/genesis-ai-dev/langquest-next/blob/main/docs/decisions/2026-12-28-the-upload-order-is-a-score.md';

/** Uses the page's esc and num, and pageOpsVideos.ts's VIDEOS. */
export const SCORE_SCRIPT = String.raw`
// ---- the upload score of a tutorial video (pageScore.ts) ----
const SCORE_WRONG = ${JSON.stringify(WRONG)};
const SCORE_FORMULA = 'Score = how untrue the YouTube film is (3, 1 or 0) × (views of the channel + 1)';
/** What a video's score is made of, in one line: "3 × (58 views + 1) = 177". Empty for a video with nothing on YouTube. */
function scoreSum(s) { return s.first ? '' : num(s.wrong) + ' × (' + num(s.views) + (s.views === 1 ? ' view' : ' views') + ' + 1) = ' + num(s.score); }
/** Why the film on YouTube has its number, in Claude's words, or what counts until Claude has compared the two films. */
function scoreWhy(s) {
  if (s.first) return 'YouTube has no film of this video in this language, so it goes before every other film.';
  return SCORE_WRONG[s.wrong].name + '. ' + (s.why || (s.wrong === 3 ? 'The YouTube film is from before November 1, when the highlight was often wrong. Claude has not compared it yet.' : 'Claude has not compared the two films yet, so 1 counts until then.'));
}
/** The tag of a video that waits for YouTube: its place and its score; pointed at, what they are made of. */
function scoreTag(v) {
  const s = v && v.score;
  if (!s) return '';
  const words = s.place === null ? 'Score 0: no upload' : 'Upload place ' + num(s.place) + (s.first ? '' : ', score ' + num(s.score));
  return '<span class="tag score" tabindex="0" data-help="' + esc((s.first ? '' : 'Score: ' + scoreSum(s) + '. ') + scoreWhy(s) + (s.first ? '' : ' ' + SCORE_FORMULA + '.')) + '">' + words + '</span>';
}
/** The same in the window of a video, in words that need no pointer. */
function scoreLine(v) {
  const s = v && v.score;
  if (!s) return '';
  return '<p class="setup score"><b>' + (s.place === null ? 'No upload' : 'Place ' + num(s.place) + ' in the upload order') + (s.first ? '' : ', score ' + num(s.score)) + '.</b> ' + (s.first ? '' : esc(scoreSum(s)) + '. ') + esc(scoreWhy(s)) + '</p>';
}
/** The score of a video in a language, for a card that names only those two. */
const scoreOf = (tutorial, language) => { const v = VIDEOS && (VIDEOS.videos || []).find((x) => x.tutorial === tutorial && x.language === language); return v || null; };
/** What the score is and why the order is so. */
function scoreExplain() {
  return '<div class="scorebox"><p class="formula">Score = W × (V + 1)</p><dl>' +
    '<dt>W</dt><dd>How untrue the film on YouTube is. Claude compares it with the newest film.</dd>' +
    [3, 1, 0].map((n) => '<dt>W = ' + n + '</dt><dd><b>' + esc(SCORE_WRONG[n].name) + '.</b> ' + esc(SCORE_WRONG[n].means) + '</dd>').join('') +
    '<dt>V</dt><dd>All views of the YouTube channel in that language. The + 1 gives a score to a film on a channel with no views yet.</dd></dl>' +
    '<p><b>The upload order:</b></p><ol><li>Videos that have no film on YouTube in that language.</li><li>Films with W = 3, the highest score first.</li><li>Films with W = 1, the highest score first.</li></ol>' +
    '<p><b>Why:</b> YouTube takes about 65 films each day, and more films wait. The goal is that as many people as possible see a film that is true. A film that waits does harm each day: the harm is how untrue the YouTube film is × how many people watch. This method is called Cost of Delay. It does not matter if the filming or a change of the app made the film untrue. No language goes first by its name, and the age of a film is not a rule.</p>' +
    '<p><a href="${DECISION}" target="_blank" rel="noopener noreferrer">Read the decision before you change this order</a></p></div>';
}
/** The films in the order in which they go up, each with its score and the reason. */
function scoreList(d) {
  const rows = (d.videos || []).filter((v) => v.score && v.score.place !== null).sort((a, b) => a.score.place - b.score.place);
  const same = (d.videos || []).filter((v) => v.score && v.score.place === null).length;
  if (!rows.length && !same) return '';
  return '<h3 data-help-key="The upload order">The upload order</h3>' + scoreExplain() + table([
    { h: 'Place', n: true, v: (v) => num(v.score.place) },
    { h: 'Film that waits', v: (v) => '<b>' + videoName(v.title, v.tutorial, v.language) + '</b> <small class="muted">' + esc(languageName(v.language)) + '</small>' },
    { h: 'Upload score', n: true, v: (v) => v.score.first ? 'First' : '<b>' + num(v.score.score) + '</b>' },
    { h: 'W × (V + 1)', v: (v) => v.score.first ? '' : '<span class="scoresum">' + num(v.score.wrong) + ' × (' + num(v.score.views) + ' + 1)</span>' },
    { h: 'Why', v: (v) => esc(scoreWhy(v.score)) }
  ], rows) + (same ? '<p class="muted">' + num(same) + (same === 1 ? ' more film has' : ' more films have') + ' W = 0 and ' + (same === 1 ? 'uses' : 'use') + ' no upload: a viewer sees no difference.</p>' : '');
}
`;
