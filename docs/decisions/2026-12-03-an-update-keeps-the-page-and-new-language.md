# An update's restart reopens the page that was open, and New language is kept on the phone as it is set up

Date: 2026-12-03 · By: Caleb Koster · Status: accepted

Reason: Caleb (2026-12-03) was part way through New language when the
update line came up. He tapped it, the app restarted, and he had to set the
language up again from the start. He asked for the app to keep the progress
and open on the same page, and said yes to both parts. New language held its
six steps only in the screen's state (`org/useNewLanguage.ts`, step 2 in
`breakup/useTranslate.ts`, its checks in `checks/draft.ts`), which decision
127's drafts never covered, and a restart opened the app on its home.
Chosen:
- **New language is a draft on the phone** (decision 127). Its step and
  page, every answer, its checks' draft, the languages a Continue already
  added, and the invite page once they are added are one kept value
  (`org/newLanguageDraftModel.ts`, `org/useNewLanguageKept.ts`), written 400
  ms after each change by `drafts/useKeptForm.ts` under a `draftKey` that
  names the person, the organization and which New language it is (one
  language, from a cluster, or a new cluster). Opened again after any
  restart (an update, a crash, the phone turned off) or after leaving by a
  tab, it is on the same page with the same answers. ✕ then Leave forgets
  it; leaving the invite page finishes it; an added set-up older than an
  hour opens fresh. The overview with nothing answered keeps nothing. A
  value this version cannot read is dropped, not shown half. No new event:
  an unfinished language is not on the record.
- **An update's restart keeps the page.** Tapping the update line (phones
  and web) first writes every draft still waiting (`drafts/flushDrafts.ts`),
  then keeps the screens open with their params (`shell/reopen.ts`,
  `shell/reopenModel.ts`), then restarts. Once the person is home again,
  `useRouting` opens that stack, once. A kept page older than five minutes,
  a screen this version does not know, or a signed-out screen is not
  reopened; a link or push that moved the person first wins. Only an update's
  restart keeps a page: an app the person opens starts on its home as
  before.
Reverse if: reopening a page after an update lands people on a screen that
no longer fits (a role taken away while it restarted), or a kept New
language confuses someone who meant to start again (then ✕ asks whether to
keep or forget it).

Amended (2026-12-09, Caleb Koster): **any restart keeps the page, a store
update too.** Caleb was part way through New language, put a new store build
on the phone, and the app opened on its home. His answers were still kept
(they are on the phone, and a store update keeps the app's saved data), but
only the update line kept the page, so nothing opened it. He said yes to the
app keeping the open page each time the person moves, so that any restart
opens it again. Now, on phones (`shell/useKeepOpenPage.ts`): the open stack
is kept on each move, and again when the app goes to the background (the
store's Update, the home button), after the drafts still waiting are
written. It names the person and the store build (`shell/appBuild.ts`). Once
the person is home again, `useRouting` opens it, once, if it is the same
person's and was kept in the last hour; after a store update (another build)
in the last day, since a store can put the build on the phone hours later,
at night. Never reopened: another person's page, signed-out screens, a
question that confirms (sign out, delete the account), the welcome screens,
and Share nearby's screens, which start the radios (`shell/reopenTake.ts`).
Signing out forgets the kept page. So "an app the person opens starts on its
home as before" now holds only after an hour away (a day after a store
update). A browser keeps its page in the address, as before; only its update
line keeps one. Reverse if: people are opened on a page they left on purpose
and are lost there; then shorten the hour.
