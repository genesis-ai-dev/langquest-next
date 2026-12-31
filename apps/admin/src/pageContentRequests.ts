/**
 * Support, Content requests (docs/own-content.md): an organization sent its files and asks the LangQuest team to bring
 * them in. Staff get the files, set the day, write, and send the rules that make the content; the organization's admin
 * sees each step in the app, checks the content and publishes it. Browser code, run after pageOpsActions.ts (perform)
 * and joined in pageOps.ts OPS_SCRIPT. What an organization wrote is shown escaped.
 */
/** What draws them; apps/admin/test/renderText.test.ts runs it with no browser. */
export const CONTENT_REQUESTS_LOGIC = String.raw`
const CR_STEP = { sent: 'Waits for LangQuest', making: 'LangQuest makes it', ready: 'The organization checks it', done: 'Published', closed: 'Closed' };
const CR_SAID = { making: 'LangQuest set the day', date: 'LangQuest changed the day', ready: 'LangQuest sent the content to check', closed: 'LangQuest closed the request' };
const crDay = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
/** Past its day: the answer (sent) or the content (making) is late. */
const crLate = (r) => (r.status === 'sent' || r.status === 'making') && Date.now() > Date.parse(r.dueOn + 'T23:59:59Z');

function contentRequestHtml(r) {
  const id = esc(r.id), open = !r.endedAt;
  const said = (r.messages || []).map((m) => '<li><b>' + (m.fromTeam ? 'LangQuest' : 'The organization') + '</b> <small>' + when(m.at) + '</small><br>' +
    (m.step ? '<i>' + esc(CR_SAID[m.step] || m.step) + (m.dueOn ? ': ' + esc(crDay(m.dueOn)) : '') + '.</i>' + (m.body ? '<br>' : '') : '') + esc(m.body).replace(/\n/g, '<br>') +
    ((m.answers || []).length ? '<br><small>Quick answers: ' + m.answers.map(esc).join(' · ') + '</small>' : '') + '</li>').join('');
  return '<div class="icard" data-cr="' + id + '"><h4>' + esc(r.orgName || r.orgId) + '</h4>' +
    '<p><span class="' + (crLate(r) ? 'bad' : r.status === 'done' ? 'good' : r.status === 'closed' ? 'muted' : 'warn') + '">' + esc(CR_STEP[r.status] || r.status) + '</span>' +
    (r.status === 'sent' ? ' · answer by ' + esc(crDay(r.dueOn)) : r.status === 'making' ? ' · ready to check on ' + esc(crDay(r.dueOn)) : '') + ' · asked ' + when(r.sentAt) + '</p>' +
    '<p>' + esc(r.what).replace(/\n/g, '<br>') + '</p>' +
    '<p>' + num(r.files) + (r.files === 1 ? ' file' : ' files') + ' · ' + bytes(r.bytes) + (r.filesGone ? ' · deleted, 30 days after the end' : ' <button data-cr-files="' + id + '">Get the files</button>') + '<span data-cr-links="' + id + '"></span></p>' +
    (said ? '<ul class="talk">' + said + '</ul>' : '') +
    (open ? '<label for="cr-text-' + id + '">Write to the organization</label><textarea id="cr-text-' + id + '" rows="3" maxlength="4000"></textarea>' +
      '<label for="cr-answers-' + id + '">Quick answers they can tap, with a line between them | (you may leave this empty)</label><input id="cr-answers-' + id + '" type="text" maxlength="330" placeholder="Yes, both | Only English">' +
      '<p><button data-cr-do="say" data-cr-id="' + id + '">Send the words</button></p>' +
      '<label for="cr-due-' + id + '">The day the content is ready to check</label><input id="cr-due-' + id + '" type="date" value="' + (r.status === 'making' ? esc(r.dueOn) : '') + '">' +
      '<p><button data-cr-do="making" data-cr-id="' + id + '">' + (r.status === 'making' ? 'Change the day' : 'Set the day') + '</button> ' +
      '<button data-cr-do="ready" data-cr-id="' + id + '">' + (r.hasRules ? 'Send new rules to check' : 'Send the rules to check') + '</button> ' +
      '<button data-cr-do="close" data-cr-id="' + id + '">Close the request</button></p>' : '') + '</div>';
}

function contentRequestsHtml(list) {
  return '<h3>Content requests</h3>' + (!list ? '<p class="muted">Could not read them (the database lacks diag.ops_content_requests).</p>'
    : '<p class="muted">An organization sent its files and asks us to bring them in. 1. Get the files. 2. Set the day. 3. In the app, in an organization of yours: Reference material, Bring in our own content, give it the zip, correct the preview, then Save the rules as a file. 4. Send that file here. The organization checks the content and publishes it.</p>' +
    (list.length ? list.map(contentRequestHtml).join('') : '<p class="muted">None now.</p>'));
}

`;

export const CONTENT_REQUESTS_SCRIPT = String.raw`
${CONTENT_REQUESTS_LOGIC}
/** A rules file from the computer, read; null when the person closed the picker. Made on the tap: a page drawn again cannot fill a file box back in. */
function pickRules() {
  return new Promise((ok, no) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = () => { const f = input.files && input.files[0]; if (!f) ok(null); else f.text().then((t) => ok(JSON.parse(t))).catch(() => no(new Error('That file is not a set of rules from the app.'))); };
    input.oncancel = () => ok(null);
    input.click();
  });
}

document.addEventListener('click', async (e) => {
  const get = e.target.closest && e.target.closest('[data-cr-files]');
  if (get) {
    const body = await perform({ kind: 'content-files', id: get.dataset.crFiles }, get);
    const at = document.querySelector('[data-cr-links="' + get.dataset.crFiles + '"]');
    if (body && body.links && at) at.innerHTML = body.links.map((l, i) => ' <a href="' + esc(l) + '" download>Download the zip' + (body.links.length > 1 ? ' ' + (i + 1) + ' of ' + body.links.length : '') + '</a>').join('');
  }
  const b = e.target.closest && e.target.closest('[data-cr-do]');
  if (!b) return;
  const id = b.dataset.crId, does = b.dataset.crDo;
  const box = $('cr-text-' + id), text = box ? box.value.trim() : '';
  const action = { kind: 'content-request', id, do: does, text };
  if (does === 'making') {
    action.due = ($('cr-due-' + id) || {}).value || '';
    if (!action.due) return say('Choose the day first.', 'red');
  }
  if (does === 'say') {
    if (!text) return say('Write some words first.', 'red');
    action.answers = (($('cr-answers-' + id) || {}).value || '').split('|').map((x) => x.trim()).filter(Boolean).slice(0, 4);
  }
  if (does === 'ready') {
    try { action.rules = await pickRules(); } catch (err) { return say(err.message, 'red'); }
    if (!action.rules) return;
  }
  if (does === 'close' && !text) return say('Write to the organization why you close the request.', 'red');
  if (does === 'close' && !confirm('Close this request? The organization reads your words and can send a new one.')) return;
  const done = await perform(action, b);
  // Sent: the words are in the talk now, so the boxes are empty when the part is drawn again.
  if (done) for (const k of ['cr-text-', 'cr-answers-']) { const f = $(k + id); if (f) f.value = ''; }
});
`;
