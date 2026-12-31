/**
 * The tutorial videos' parts: Connect and Publish for YouTube (decisions.md 180), the answers to feedback on the
 * videos (decisions.md 186), and the video lists with their timeline (sources/videos.ts). Browser code, after the
 * actions (pageOpsActions.ts), whose perform it calls.
 */
export const OPS_VIDEOS_SCRIPT = String.raw`
// ---- tutorial videos (decisions.md 180): Connect goes to Google and back; Publish chooses what goes up ----
async function connectYouTube(button) {
  button.disabled = true;
  try { location.assign((await post({ kind: 'youtube-start' })).result); }
  catch (err) { if (err.message !== 'Signed out') say(err.message, 'red'); button.disabled = false; }
}
/** Back from Google's page: the callback put its answer after the #, which never reaches a server; hand it on with this person's token. */
async function finishYouTube() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (!h.has('youtube-code') && !h.has('youtube-error')) return;
  history.replaceState(history.state, '', location.pathname + location.search);
  if (!h.has('youtube-code')) { say('Google did not connect the channel (' + h.get('youtube-error') + ').', 'red'); return; }
  say('Connecting the channel…');
  try { say('Connected the ' + (await post({ kind: 'youtube-connect', code: h.get('youtube-code'), state: h.get('youtube-state') || '' })).result + ' channel.'); }
  catch (err) { if (err.message !== 'Signed out') say(err.message, 'red'); }
}
const chosenVideos = () => [...document.querySelectorAll('[data-yt-item]:checked')].map((b) => [b.dataset.t, b.dataset.l, b.dataset.s]);
function countChosen() {
  const n = chosenVideos().length;
  const b = document.querySelector('[data-yt-publish]');
  if (b) { b.disabled = n === 0; b.textContent = n ? 'Publish ' + num(n) : 'Publish'; }
}
document.addEventListener('change', (e) => {
  if (e.target.matches && e.target.matches('[data-yt-all]')) for (const b of document.querySelectorAll('[data-yt-item]')) b.checked = e.target.checked;
  if (e.target.matches && e.target.matches('[data-yt-all], [data-yt-item]')) countChosen();
});
document.addEventListener('click', (e) => {
  const c = e.target.closest && e.target.closest('[data-yt-connect]');
  if (c) connectYouTube(c);
  const p = e.target.closest && e.target.closest('[data-yt-publish]');
  const items = p ? chosenVideos() : [];
  if (items.length && confirm('Publish ' + items.length + (items.length === 1 ? ' video' : ' videos') + ' on YouTube? Each goes up public; YouTube takes 100 a day.')) perform({ kind: 'tutorials-publish', items }, p);
});
document.addEventListener('click', (e) => {
  const run = e.target.closest && e.target.closest('[data-run]');
  if (run && confirm('Run ' + run.dataset.run + ' now?')) perform({ kind: 'run', key: run.dataset.run }, run);
  const fb = e.target.closest && e.target.closest('[data-fb]');
  if (fb) perform({ kind: 'feedback', id: fb.dataset.fb, status: fb.dataset.status }, fb);
  const qa = e.target.closest && e.target.closest('[data-quiet]');
  if (qa) {
    const ok = qa.dataset.ok === 'yes';
    if (!ok || confirm('Mark this account not an issue? Its quiet installs stop counting in the warning, now and later.')) perform({ kind: 'quiet-account', profile: qa.dataset.quiet, ok }, qa);
  }
  const fr = e.target.closest && e.target.closest('[data-fwd-remove]');
  if (fr && confirm('Stop all emails to ' + fr.dataset.fwdRemove + '?')) perform({ kind: 'forward-address', email: fr.dataset.fwdRemove, add: false }, fr);
  const ver = e.target.closest && e.target.closest('[data-ver]');
  if (ver && confirm((ver.dataset.decision === 'grant' ? 'Grant' : 'Decline') + ' this blue check?')) perform({ kind: 'verification', id: ver.dataset.ver, decision: ver.dataset.decision }, ver);
  const lr = e.target.closest && e.target.closest('[data-langreq]');
  if (lr && confirm(lr.dataset.decision === 'add' ? 'Confirm this language as sent? Search the list for it first: it may be there under another name.' : 'Decline this language? It leaves the list, and the apps unlink it.')) perform({ kind: 'language-request', id: lr.dataset.langreq, decision: lr.dataset.decision }, lr);
});

// ---- the addresses that get emails to the team: a checkmark says what an address gets; Add sends the address typed ----
document.addEventListener('change', async (e) => {
  const c = e.target.closest && e.target.closest('[data-fwd-kind]');
  if (!c) return;
  const on = c.checked;
  c.disabled = true;
  const said = await perform({ kind: 'forward-kind', email: c.dataset.fwdTo, what: c.dataset.fwdKind, on });
  // A tap that did not work leaves the checkmark as the database has it.
  if (c.isConnected) { c.disabled = false; if (!said) c.checked = !on; }
});
document.addEventListener('submit', (e) => {
  const form = e.target.closest && e.target.closest('[data-fwd-form]');
  if (!form) return;
  e.preventDefault();
  const input = form.querySelector('input'), email = input ? input.value.trim() : '';
  if (email) perform({ kind: 'forward-address', email, add: true }, form.querySelector('button'));
});

// ---- feedback on the tutorial videos (decisions.md 186): a yes, a no with why, or the suggestion edited; a note for the next look ----
document.addEventListener('click', (e) => {
  const sg = e.target.closest && e.target.closest('[data-sg]');
  if (sg) {
    const id = sg.dataset.sg, d = sg.dataset.decision;
    // The card the suggestion is on, when it is in a tab's list: its answer leaves a short card in its place.
    const a = VIDEOS && VIDEOS.admin.find((x) => x.suggestion && x.suggestion.id === id);
    const fixes = sg.dataset.kind !== 'code' && sg.dataset.kind !== 'new';
    if (d === 'accept' && confirm('Accept this suggestion?' + (sg.dataset.kind === 'code' ? ' It becomes an issue.' : sg.dataset.kind === 'new' ? '' : ' Claude makes the change as a pull request that merges itself when its checks pass.'))) {
      perform({ kind: 'tutorial-suggestion', id, decision: 'accept', detail: null, reason: null }, sg, { card: a && tabCard(sg, a, {
        pill: fixes ? ['Claude acts next', 'claude'] : ['Accepted', 'done'],
        where: fixes ? ['Claude starts the change at its next fix run, ' + fixRunSaid() + '. The card is now under Automatic.', 'auto', 'Show Automatic'] : ['The card left this list.'] }) });
    }
    if (d === 'reject') {
      const reason = prompt('Why not? Claude reads this before suggesting it again. (You may leave it empty.)', '');
      if (reason !== null) perform({ kind: 'tutorial-suggestion', id, decision: 'reject', detail: null, reason: reason.slice(0, 500) }, sg,
        { card: a && tabCard(sg, a, { pill: ['Rejected', ''], where: ['The card left this list. Claude reads your reason before it suggests this again.'] }) });
    }
    if (d === 'edit') {
      const detail = (document.getElementById('sg-' + id) || {}).value || '';
      if (detail.trim()) perform({ kind: 'tutorial-suggestion', id, decision: 'edit', detail, reason: null }, sg);
      else say('Write what to change before saving.', 'red');
    }
  }
  // Keep the video as it is, on a change Claude could not make: the problem ends, and its issue closes.
  const kp = e.target.closest && e.target.closest('[data-keep]');
  if (kp && confirm('Keep the video as it is? Claude changes nothing, and this problem closes.')) {
    const a = VIDEOS && VIDEOS.admin.find((x) => x.keep === kp.dataset.keep);
    perform({ kind: 'tutorial-suggestion', id: kp.dataset.keep, decision: 'reject', detail: null, reason: 'Keep the video as it is.' }, kp,
      { card: a && tabCard(kp, a, { pill: ['Kept as it is', 'done'], where: ['The card left this list. Claude changes nothing.'] }) });
  }
  // Fix it: the agent team changes the app for this suggestion; the fix merges on the agent team's rule, then the video is filmed again.
  const fx = e.target.closest && e.target.closest('[data-fixapp]');
  if (fx) {
    // "Ask me before it merges", beside the button: the fix then waits for the admin's yes.
    const box = document.querySelector('[data-askfirst="' + fx.dataset.fixapp + '"]');
    const askFirst = !!(box && box.checked);
    if (confirm(askFirst ? 'Fix this in the app? Claude\'s agent team changes the app. You see the change, and it merges only after you say Merge. Then the video is filmed again.'
      : 'Fix this in the app? Claude\'s agent team changes the app. The fix merges by itself when it keeps the rules, with no tap from you. Then the video is filmed again.')) perform({ kind: 'tutorial-fix', id: fx.dataset.fixapp, askFirst }, fx);
  }
  // Merge on an app fix's card: the instruction "merge it" on its issue, as on a user issue's card.
  const mg = e.target.closest && e.target.closest('[data-appmerge]');
  if (mg && confirm('Merge Claude\'s app fix? Claude merges the pull request when its checks pass.')) perform({ kind: 'user-issue-note', issue: mg.dataset.appmerge, text: 'merge it' }, mg);
  // Merge on a card with a fix of Claude's that waits on a developer (pageIssues.ts mergeButton): the instruction
  // "merge it" on its issue. The card then shows Claude's run live under the words, as for any message.
  const im = e.target.closest && e.target.closest('[data-issuemerge]');
  if (im && confirm(im.textContent.trim() + '? Claude makes it ready, and GitHub merges it when its checks pass.')) perform({ kind: 'user-issue-note', issue: im.dataset.issuemerge, text: 'merge it' }, im, { talk: { key: 'issue:' + im.dataset.issuemerge, text: 'merge it', box: null } });
  const note = e.target.closest && e.target.closest('[data-note]');
  if (note) {
    const text = ($('note-text') || {}).value || '';
    if (text.trim()) perform({ kind: 'tutorial-note', tutorial: ($('note-video') || {}).value || null, text }, note);
    else say('Write the note first.', 'red');
  }
});

// ---- the tutorial video lists (sources/videos.ts): a language and a span chosen here, and Accept, Edit and Reject on a suggestion ----
let VIDEOS = null;
// The timeline shows 60 days; its zoom is how wide a day is. A pinch on a touchpad (or Ctrl and the scroll wheel) zooms it; it opens at the last 14 days.
let videoLanguage = 'en', dayWidth = 0, shownMarks = [], onlyMine = false, openCards = null;
const TIMELINE_DAYS = 60;
const ADMIN_LEVEL = { fails: 'bad', held: 'bad', fixFailed: 'bad', fixed: 'good', approve: 'warn', appFix: '', reply: 'warn', connect: 'warn', empty: 'warn', publish: 'warn', paused: '' };
const cardLink = (x) => x.link ? '<a href="' + esc(x.link) + '"' + (x.link.startsWith('#') ? '' : ' target="_blank" rel="noopener noreferrer"') + '>' + esc(ADMIN_LINKS[x.kind] || WORKER_LINKS[x.kind] || 'Open') + '</a>' : '';
const FIX_STATE = { working: 'Claude writes the change now.', open: 'Claude\'s pull request merges itself when its checks pass.', merged: 'The change is merged. Its test film becomes the new film.', closed: 'The pull request was closed without a merge.', failed: 'Claude could not make the change.', unneeded: 'No change was needed: the video already does this.' };
// The record of changes Claude made (sources/videos.ts ChangeItem).
const CHANGE_BY = { claude: 'Claude (clear fix)', admin: 'An admin accepted it', instruction: 'An admin\'s instruction' };
const CHANGE_STATE = { working: 'Being written', open: 'Merges when checks pass', merged: 'Merged', closed: 'Closed', failed: 'Failed', unneeded: 'No change needed' };
const CHANGE_LEVEL = { working: 'info', open: 'info', merged: 'good', closed: '', failed: 'bad', unneeded: '' };
const cardId = (a) => (a.kind + '-' + (a.tutorial || '') + '-' + (a.language || '')).replace(/[^a-zA-Z0-9-]/g, '');
/**
 * A suggestion's words: what an admin reads first, and the technical part for the fix, after a line that starts
 * "For the fix:" (the tutorial-review skill writes both), folded away.
 */
function detailParts(t) {
  const text = String(t || '');
  const i = text.search(/^For the fix:/m);
  return i < 0 ? [text.trim(), ''] : [text.slice(0, i).trim(), text.slice(i).replace(/^For the fix:\s*/, '').trim()];
}
function detailHtml(t) {
  const [plain, technical] = detailParts(t);
  return (plain ? '<p class="setup">' + esc(plain) + '</p>' : '') +
    (technical ? '<details class="vtech"><summary>Technical details for the fix</summary><p class="setup">' + esc(technical) + '</p></details>' : '');
}
/** Where a picture is from, in words: its language, and its step, or its time in the film. */
function pictureLabel(p) {
  const clock = (t) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
  const where = p.kind === 'step' ? 'step ' + p.n : p.kind === 'stopped' ? 'step ' + p.n + ', where the film stopped'
    : typeof p.at === 'number' ? 'the film at ' + clock(p.at) : 'still ' + p.n;
  return languageName(p.language) + ', ' + where;
}
/**
 * The part of a picture to show when its ring is small (a phone in a wide film frame): the ring with space round it,
 * at least 40% of the picture each way. Null when that is most of the picture anyway.
 */
function zoomOf(ring) {
  const [x, y, w, h] = ring;
  const span = (at, size) => {
    const pad = Math.max(size * 0.4, 0.05);
    let a = Math.max(0, at - pad), b = Math.min(1, at + size + pad);
    if (b - a < 0.4) { const c = (a + b) / 2; a = Math.max(0, Math.min(0.6, c - 0.2)); b = a + 0.4; }
    return [a, b - a];
  };
  const [zx, zw] = span(x, w), [zy, zh] = span(y, h);
  return zw * zh <= 0.5 ? [zx, zy, zw, zh] : null;
}
/**
 * One picture: numbered, ringed where Claude saw the place (an SVG over it, so no inline style), with its place and
 * caption. A small ring's picture shows that part zoomed in (zoomPicture, when it loads); a click opens all of it.
 */
function pictureFigure(p, n) {
  const src = '/api/tutorial-pictures/' + encodeURIComponent(p.picture);
  const ring = Array.isArray(p.ring) && p.ring.length === 4 ? p.ring.map((x) => Math.max(0, Math.min(1, Number(x) || 0))) : null;
  const r = ring ? ring.map((x) => (x * 100).toFixed(2) + '%') : null;
  const zoom = ring ? zoomOf(ring) : null;
  return '<figure class="vpic' + (zoom ? ' zoom' : '') + '"><a class="vpicbox' + (zoom ? ' zoom' : '') + '" href="' + esc(src) + '" target="_blank" rel="noopener noreferrer" title="Open the picture full size"' +
    (zoom ? ' data-zoom="' + zoom.map((x) => x.toFixed(4)).join(',') + '"' : '') + '><span class="vpicin">' +
    '<img src="' + esc(src) + '" alt="' + esc(p.caption) + '" loading="lazy">' +
    (r ? '<svg class="vring" aria-hidden="true"><rect class="halo" x="' + r[0] + '" y="' + r[1] + '" width="' + r[2] + '" height="' + r[3] + '" rx="8"></rect>' +
      '<rect x="' + r[0] + '" y="' + r[1] + '" width="' + r[2] + '" height="' + r[3] + '" rx="8"></rect></svg>' : '') +
    '</span><span class="vnum">' + n + '</span></a>' +
    '<figcaption><b>' + n + '. ' + esc(pictureLabel(p)) + '</b>' + (zoom ? ' <small>(zoomed in: click to see all of it)</small>' : '') + '<br>' + esc(p.caption) + '</figcaption></figure>';
}
/** Shows a zoomed picture's part: the box takes that part's shape (at most 400 px high), and the picture moves inside it. Set through the CSSOM, which the page's CSP allows. */
function zoomPicture(img) {
  const box = img.closest('[data-zoom]');
  if (!box || !img.naturalWidth || !img.naturalHeight) return;
  const [x, y, w, h] = box.dataset.zoom.split(',').map(Number);
  const shape = (w * img.naturalWidth) / (h * img.naturalHeight);
  box.style.aspectRatio = String(shape);
  box.closest('.vpic').style.width = Math.round(Math.min(340, 400 * shape)) + 'px';
  const inner = img.parentNode;
  inner.style.width = (100 / w) + '%';
  inner.style.left = (-100 * x / w) + '%';
  inner.style.top = (-100 * y / h) + '%';
  box.classList.add('ready');
}
document.addEventListener('load', (e) => { if (e.target && e.target.tagName === 'IMG' && e.target.closest('[data-zoom]')) zoomPicture(e.target); }, true);
/** The pictures of what a suggestion is about; with the same places after its fix, the two side by side. */
function pictureStrip(pictures, after) {
  const now = Array.isArray(pictures) ? pictures : [];
  const then = Array.isArray(after) ? after : [];
  if (!now.length && !then.length) return '';
  const group = (title, list) => '<div class="vpicgroup">' + (title ? '<p class="vpichead">' + esc(title) + '</p>' : '') + '<div class="vpicrow">' + list.map((p, i) => pictureFigure(p, i + 1)).join('') + '</div></div>';
  return '<div class="vpics">' + (then.length ? group(now.length ? 'Before the fix' : '', now) + group('After the fix (filmed again)', then) : group('', now)) + '</div>';
}
// "Tell Claude what to do": an instruction on the video for Claude's next fix run, with the problem it answers and the inputs the card shows.
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-instruct]');
  if (!b || !VIDEOS) return;
  const a = videoCardOf(b.dataset.instruct);
  // The box beside the button: the same card can be on the page twice (its list, and its stage's panel).
  const text = ((b.closest('.tell').querySelector('textarea') || {}).value || '').trim();
  if (!a) return;
  if (!text) { say('Write what Claude must do first.', 'red'); sayAt(b, 'Write what Claude must do first.', 'red'); return; }
  perform({ kind: 'tutorial-note', tutorial: a.tutorial, text: text.slice(0, 2000), instruct: true, problem: a.instruct.slice(0, 200),
    language: a.language || 'en', inputs: (a.inputIds || []).slice(0, 20), ...(a.keep ? { answers: a.keep } : {}) }, b, instructOpts(b, a, text.slice(0, 2000), 'ins-' + b.dataset.instruct));
});
const WORKER_LINKS = { filming: 'Open the filming run', fixing: 'Open the run', merging: 'Open the PR' };
const ADMIN_LINKS = { fails: 'Open the filming log', held: 'Open the filming log', fixFailed: 'See what happened', reply: 'Reply on YouTube', comment: 'Open the comment', screen: 'See what changed', publish: 'Go to Publish', connect: 'Go to the channels', empty: 'Open tutorials.yml', paused: 'Open tutorials.yml' };
const timelineStart = () => { const end = new Date(); end.setUTCHours(0, 0, 0, 0); return end.getTime() - (TIMELINE_DAYS - 1) * 86400000; };
/** Each timeline's width from the zoom; when a day is wide enough, each mark sits at its time of day. */
let timelineLeft = null, timelineSet = null;
function layoutTimelines(keepAt) {
  const box = $('video-rows');
  if (!box) return;
  const wraps = [...box.querySelectorAll('.tlw')];
  if (!wraps.length) return;
  const view = wraps[0].clientWidth || 600;
  if (!dayWidth) dayWidth = view / 14;
  dayWidth = Math.max(view / TIMELINE_DAYS, Math.min(2400, dayWidth));
  for (const tl of box.querySelectorAll('.tl')) tl.style.width = Math.round(dayWidth * TIMELINE_DAYS) + 'px';
  const timed = dayWidth >= 160;
  box.classList.toggle('timed', timed);
  // Narrow days hold a dot for each mark, wide ones its picture (pageVideos.ts).
  box.classList.toggle('dense', dayWidth < 28);
  for (const b of box.querySelectorAll('.mk[data-h]')) b.style.left = timed ? 'calc(' + (Number(b.dataset.h) * 100) + '% - 10px)' : '';
  // A timeline opens at today; once the person scrolls it, a refresh or a new width keeps it where they left it.
  const left = keepAt !== undefined ? keepAt : timelineLeft !== null ? timelineLeft : dayWidth * TIMELINE_DAYS - view;
  if (keepAt !== undefined) timelineLeft = keepAt;
  timelineSet = Math.round(left);
  for (const w of wraps) w.scrollLeft = left;
}
function redrawVideos() { const box = $('video-rows'); if (box) { box.innerHTML = videoRows(); annotate(box); layoutTimelines(); } }
/** Zoom by factor about the point x pixels into the timeline's view. */
function zoomTimelines(factor, x) {
  const w = document.querySelector('#video-rows .tlw');
  if (!w) return;
  const at = (w.scrollLeft + x) / dayWidth;
  dayWidth *= factor;
  layoutTimelines(0);
  const view = w.clientWidth;
  dayWidth = Math.max(view / TIMELINE_DAYS, Math.min(2400, dayWidth));
  layoutTimelines(Math.max(0, at * dayWidth - x));
}
let syncing = false;
document.addEventListener('scroll', (e) => {
  if (syncing || !e.target.classList || !e.target.classList.contains('tlw')) return;
  // A scroll this page did not make is the person's: the timeline keeps it (layoutTimelines).
  if (timelineSet === null || Math.abs(e.target.scrollLeft - timelineSet) > 1) timelineLeft = e.target.scrollLeft;
  syncing = true;
  for (const w of document.querySelectorAll('#video-rows .tlw')) if (w !== e.target) w.scrollLeft = e.target.scrollLeft;
  syncing = false;
}, true);
document.addEventListener('wheel', (e) => {
  const w = e.target.closest && e.target.closest('#video-rows .tlw');
  if (!w || !e.ctrlKey) return;
  e.preventDefault();
  zoomTimelines(Math.exp(-e.deltaY / 200), e.clientX - w.getBoundingClientRect().left);
}, { passive: false });
// Safari's own pinch.
let gestureWidth = 0;
document.addEventListener('gesturestart', (e) => { if (e.target.closest && e.target.closest('#video-rows .tlw')) { e.preventDefault(); gestureWidth = dayWidth; } });
document.addEventListener('gesturechange', (e) => {
  const w = e.target.closest && e.target.closest('#video-rows .tlw');
  if (!w || !gestureWidth) return;
  e.preventDefault();
  zoomTimelines(gestureWidth * e.scale / dayWidth, e.clientX - w.getBoundingClientRect().left);
});
document.addEventListener('gestureend', () => { gestureWidth = 0; });
function markDetail(m, youtube) {
  const d0 = m.detail || { title: m.text, lines: [], links: [], films: [] };
  // Every mark links to the video on YouTube now, unless its own links already open that video.
  const d = youtube && !d0.links.some((l) => l.href === youtube) ? { ...d0, links: [...d0.links, { text: 'The video on YouTube now', href: youtube }] } : d0;
  return '<div class="head"><b>' + esc(d.title) + '</b> <small class="muted">' + esc(new Date(m.at).toLocaleString()) + '</small><button type="button" data-vclose>Close</button></div>' +
    d.lines.map((l) => detailHtml(l)).join('') + pictureStrip(d.pictures, d.after) +
    (d.quote ? '<blockquote>' + esc(d.quote) + '</blockquote>' : '') +
    (d.links.length ? '<p>' + d.links.map((l) => '<a href="' + esc(l.href) + '" target="_blank" rel="noopener noreferrer">' + esc(l.text) + '</a>').join(' · ') + '</p>' : '') +
    (d.films.length ? '<div class="vfilms">' + d.films.map((f) => '<figure><figcaption>' + esc(f.label) + '</figcaption><video controls preload="metadata" src="' + esc(f.href) + '"></video></figure>').join('') + '</div>' : '');
}
document.addEventListener('change', (e) => {
  if (e.target && e.target.id === 'video-lang') { videoLanguage = e.target.value; redrawVideos(); }
  if (e.target && e.target.id === 'video-mine') { onlyMine = e.target.checked; redrawVideos(); }
});
document.addEventListener('click', (e) => {
  const t = e.target.closest ? e.target : null;
  if (!t) return;
  const fit = t.closest('[data-vfit]');
  if (fit) { const w = document.querySelector('#video-rows .tlw'); dayWidth = (w ? w.clientWidth : 600) / Number(fit.dataset.vfit); layoutTimelines(); }
  const z = t.closest('[data-vzoom]');
  if (z) { const w = document.querySelector('#video-rows .tlw'); zoomTimelines(z.dataset.vzoom === 'in' ? 1.6 : 1 / 1.6, w ? w.clientWidth / 2 : 0); }
  const mk = t.closest('[data-mark]');
  if (mk) {
    const { m, row, youtube } = shownMarks[Number(mk.dataset.mark)] || {};
    const box = $('vdet-' + row);
    if (m && box) { for (const o of document.querySelectorAll('.vdet')) if (o !== box) o.hidden = true; box.innerHTML = markDetail(m, YT_LINK.test(String(youtube || '')) ? youtube : null); box.hidden = false; }
  }
  const wm = t.closest('[data-cards]');
  if (wm) { const box = $('vcards-' + wm.dataset.cards); if (box) { box.hidden = !box.hidden; openCards = box.hidden ? null : box.dataset.key; wm.setAttribute('aria-expanded', String(!box.hidden)); } }
  const close = t.closest('[data-vclose]');
  if (close) close.closest('.vdet').hidden = true;
});
window.addEventListener('resize', () => layoutTimelines());
`;
