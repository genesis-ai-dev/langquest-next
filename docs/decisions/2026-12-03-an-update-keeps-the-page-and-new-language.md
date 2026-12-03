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
