/**
 * The page Emails to the team: a grid with a row for each address and a column for each kind of email
 * (server/teamEmails.ts), a checkmark where they meet. A tap on an address or on a kind opens its history in a window
 * (`/ops/api/team-email-history`). What a kind is shows over its heading. Browser code; pageOpsRender.ts's `forwarding`
 * draws the grid, and pageOpsVideos.ts sends the checkmarks, Add and Remove
 * (docs/decisions/2026-12-29-each-address-chooses-which-emails-it-gets.md,
 * docs/decisions/2026-12-30-each-email-to-the-team-is-kept-for-its-history.md).
 */
import { EMAIL_KINDS } from '../../../server/teamEmails';

export const TEAM_EMAILS_CSS = String.raw`
/* The grid scrolls sideways on a phone, and the addresses stay in view. */
.tebox { overflow-x: auto; margin: 10px 0 12px; }
.tegrid th, .tegrid td { vertical-align: middle; padding: 0 4px; }
.tegrid thead th { vertical-align: bottom; text-align: center; }
.tegrid th:first-child { position: sticky; inset-inline-start: 0; z-index: 1; background: var(--card); text-align: start; padding-inline-end: 12px; }
.tegrid tbody th { color: var(--ink); overflow-wrap: anywhere; min-width: 150px; }
.tegrid thead th:first-child { padding-bottom: 14px; }
.tegrid th button.link { min-height: 48px; min-width: 48px; font-weight: 600; font-size: 13px; line-height: 1.25; text-decoration: none; white-space: normal; }
.tegrid th button.link:is(:hover, :focus-visible) { text-decoration: underline; }
.tegrid thead button.link { width: 100%; padding: 4px 2px; text-align: center; overflow-wrap: normal; }
.tegrid tbody th button.link { display: block; padding-top: 10px; font-size: 14px; text-align: start; }
.tegrid tbody th small { display: block; margin: 0 0 10px; font-weight: 400; }
.tegrid td button { min-height: 48px; }
.tegrid td { text-align: center; }
.tegrid td label { display: grid; place-items: center; min-width: 48px; min-height: 48px; margin: 0; cursor: pointer; }
.tegrid td input[type="checkbox"] { width: 20px; height: 20px; margin: 0; }
.tegrid td input:disabled { cursor: progress; }
.tegrid tr:last-child :is(th, td) { border-bottom: 0; }
.fwdadd { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 0 0 12px; }
.fwdadd input { flex: 0 1 320px; min-width: 0; min-height: 48px; padding: 6px 10px; }
.fwdadd button { min-height: 48px; }
#te-dlg { width: min(860px, calc(100vw - 32px)); max-height: calc(100vh - 48px); padding: 0; border: 0; border-radius: 18px; background: var(--bg); color: var(--ink); box-shadow: 0 20px 60px rgb(0 0 0 / .35); }
#te-dlg::backdrop { background: rgb(15 15 20 / .5); }
.te-top { display: flex; align-items: center; justify-content: space-between; gap: 12px; position: sticky; top: 0; z-index: 2; padding: 14px 18px 10px; background: var(--bg); }
.te-top h2 { margin: 0; font-size: 18px; overflow-wrap: anywhere; }
.te-top button { flex: none; min-height: 48px; min-width: 48px; font-size: 22px; line-height: 1; border: 1px solid var(--line); border-radius: 50%; background: var(--card); color: var(--ink); }
#te-body { padding: 0 18px 18px; }
#te-body td:first-child { white-space: nowrap; }
`;

/** Pure: apps/admin/test/teamEmails.test.ts runs these with new Function, with the page's own esc, num, when and table. */
export const TEAM_EMAILS_LOGIC = String.raw`
/** The kinds of email the team can get, one column each (server/teamEmails.ts). */
const EMAIL_KINDS = ${JSON.stringify(EMAIL_KINDS)};
const emailKind = (id) => (EMAIL_KINDS.find((k) => k.id === id) || { label: id }).label;
/** The grid, the form that adds a row, and how the emails of the last 7 days went. */
function teamEmailsHtml(d) {
  let h = '<div class="tebox"><table class="tegrid"><thead><tr><th scope="col">Address</th>' + EMAIL_KINDS.map((k) =>
      '<th scope="col"><button type="button" class="link" aria-haspopup="dialog" data-te-kind="' + k.id + '" data-help="' + esc(k.said) + '. Click to see the emails of this type." aria-description="' + esc(k.said) + '">' + esc(k.label) + '</button></th>').join('') +
    '<th></th></tr></thead><tbody>' + d.to.map((a) => '<tr><th scope="row"><button type="button" class="link" aria-haspopup="dialog" data-te-to="' + esc(a.email) + '" data-help="Click to see the emails sent to this address.">' + esc(a.email) + '</button>' +
        '<small class="muted">added ' + when(a.addedAt) + (a.kinds.length ? '' : ', gets no emails') + '</small></th>' +
        EMAIL_KINDS.map((k) => '<td><label><input type="checkbox" data-fwd-kind="' + k.id + '" data-fwd-to="' + esc(a.email) + '" aria-label="' + esc(k.label) + ' to ' + esc(a.email) + '"' + (a.kinds.includes(k.id) ? ' checked' : '') + '></label></td>').join('') +
        '<td><button type="button" class="ghost" data-fwd-remove="' + esc(a.email) + '" aria-label="Remove ' + esc(a.email) + '">Remove</button></td></tr>').join('') +
    '</tbody></table></div>';
  if (!d.to.length) h += '<p class="muted">No address gets emails yet.</p>';
  h += '<form class="fwdadd" data-fwd-form><label for="fwdnew">Add an address</label> <input id="fwdnew" type="email" autocomplete="off" maxlength="254" placeholder="name@example.org" required> <button type="submit">Add</button></form>';
  const said = (f) => esc(emailKind(f.kind)) + ', ' + when(f.at) + ': ' + (f.partly ? 'some addresses did not get it' : 'no address got it') + (f.error ? ' (' + esc(f.error) + ')' : '');
  h += '<p class="muted">' + num(d.sent) + (d.sent === 1 ? ' email' : ' emails') + ' went in the last 7 days.' + (d.failed.length ? '' : ' None failed.') + '</p>';
  if (d.failed.length) h += '<ul class="bad">' + d.failed.map((f) => '<li>' + said(f) + '</li>').join('') + '</ul>';
  return h;
}
/** What an email was about; the thing itself can be deleted since, and a voice note has no words. */
const teAbout = (s) => s.title === null || s.title === undefined ? '<span class="muted">deleted since</span>'
  : s.title ? esc(s.title) : '<span class="muted">' + (s.kind === 'feedback' ? 'a voice note' : s.kind === 'email' ? 'no subject' : 'no name') + '</span>';
/** What a kind is, under the title of its history: a phone has no pointer to hold over the heading. */
const teSaid = (kind) => { const k = EMAIL_KINDS.find((x) => x.id === kind); return k ? '<p class="muted">' + esc(k.said) + '.</p>' : ''; };
/** The history of one address (kind null) or of one kind: each email, the newest first. */
function teamEmailHistoryHtml(d, kind) {
  if (!d.sends.length) return '<p class="muted">' + (kind ? 'No email of this type was sent yet.' : 'No email was sent to this address yet.') + '</p>';
  return table([
    { h: 'When', v: (s) => esc(new Date(s.at).toLocaleString([], { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })) },
    kind ? { h: 'To', v: (s) => esc(s.to) } : { h: 'Type', v: (s) => esc(emailKind(s.kind)) },
    { h: 'About', v: teAbout },
    { h: 'Result', v: (s) => s.error ? '<span class="bad">Not sent (' + esc(s.error) + ')</span>' : 'Sent' }
  ], d.sends) + '<p class="muted">' + (d.total > d.sends.length ? 'The newest ' + num(d.sends.length) + ' of ' + num(d.total) + ' emails. ' : '') + 'The history keeps one year.</p>';
}
`;

export const TEAM_EMAILS_SCRIPT = String.raw`
/** The history asked for last: an answer that comes after another ask, or after the window closed, is not shown. */
let teAsk = 0;
function teDialog() {
  let d = $('te-dlg');
  if (d) return d;
  d = document.createElement('dialog'); d.id = 'te-dlg';
  d.setAttribute('aria-labelledby', 'te-title');
  d.innerHTML = '<div class="te-top"><h2 id="te-title"></h2><button type="button" data-te-close aria-label="Close">×</button></div><div id="te-body" aria-live="polite"></div>';
  document.body.appendChild(d);
  d.addEventListener('click', (e) => { if (e.target === d || (e.target.closest && e.target.closest('[data-te-close]'))) d.close(); });
  d.addEventListener('close', () => { teAsk += 1; $('te-body').textContent = ''; hideTip(); });
  return d;
}
async function teOpen(kind, to) {
  const d = teDialog(), mine = ++teAsk, body = $('te-body');
  hideTip();
  $('te-title').textContent = kind ? emailKind(kind) + ': emails sent' : 'Emails sent to ' + to;
  body.innerHTML = teSaid(kind) + '<p class="muted">Loading…</p>';
  if (!d.open) d.showModal();
  let h;
  try { h = teamEmailHistoryHtml(await api('/ops/api/team-email-history?' + (kind ? 'kind=' + encodeURIComponent(kind) : 'to=' + encodeURIComponent(to))), kind); }
  catch (err) { h = '<p class="bad" role="alert">The history did not load: ' + esc(err.message) + '</p>'; }
  // Signed out while it loaded: the sign-in is behind this window.
  if (mine === teAsk && !$('signin').hidden) d.close();
  if (mine === teAsk) body.innerHTML = teSaid(kind) + h;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-te-kind], [data-te-to]');
  if (b) teOpen(b.dataset.teKind || null, b.dataset.teTo || null);
});
`;
