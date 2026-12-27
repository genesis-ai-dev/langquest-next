# Staff mark each report and contact email, turn one into an issue, and the watch reads the emails

Date: 2026-12-21 · By: Caleb Koster · Status: accepted

Reason: Caleb Koster, 2026-12-21: "Add the ability to mark incoming emails and user feedback as archived, resolved,
in progress, or turn into an issue", and "agents should have access to these emails and review them to determine if
they're bugs. They should be able to automatically read them, determine if it's a bug, turn it into an issue, and
resolve the bug on its own if needed/appropriate." The User reports page showed the emails to contact@langquest.org
([2026-12-18-the-contact-address-and-its-emails-on-the-dashboard](./2026-12-18-the-contact-address-and-its-emails-on-the-dashboard.md))
only as a list, and staff could not say which report or email someone took care of.

So:

- Each report card and each email on the User reports page has In progress, Resolved and Archived; a click on the
  marked one opens it again. `ops.report_marks` keeps each click as a row (who, when, which mark); the newest row is
  the item's mark (`ops.report_mark_now`), so no status column holds it (PLAN.md section 4) and the page can say who
  marked it and when. A report's mark also sets its Seen and Done (`diag.feedback.seen_at`, `done_at`), so the
  Support page and the watch agree: Resolved and Archived are Done. A resolved or archived report or email goes to
  the watch no more. Resolved goes in the closed tab, Archived in a tab of its own.
- Turn into an issue (on a report or email in no issue: an idea, one the watch called noise, or one it did not
  look at yet) files it in Linear from the app Worker (`apps/web/worker/reportActions.ts`), with what the person
  wrote, addresses and phone numbers out (`ops_report_for_issue`), and the watch's agent notes. The issue is kept
  as one the watch filed (`ops_report_filed`: kind `feedback:<id>` or `email:<id>`, verdict filed), so the fix team
  takes it as an issue Claude never tried, first, because a person sent it; the tap starts the watch's workflow at
  once. The issue's state stays Linear's.
- The watch's kinds get the family `email`. `ops_user_issue_watch()` hands each email of the last 14 days that no
  look judged and staff did not resolve or archive, with the problems people sent, first. It never hands the sender's
  name or address, and the subject and text come with addresses and phone numbers taken out (`masked.personal`), as
  the privacy policy already said. Claude decides as for a report (`.agents/skills/user-issues/SKILL.md`): a new
  issue, an issue the team has, already fixed, or not a problem (a question, spam, a mail server's report) with a
  short note. A filed email then goes to the fix team like any other issue, which fixes it on its own when its rules
  allow ([2026-11-19-an-agent-team-fixes-user-issues](./2026-11-19-an-agent-team-fixes-user-issues.md)). The email list shows what
  Claude decided and its tabs follow the reports'.
- Not done: Claude marks no item. Its verdict shows on its own line and puts the email in a tab; staff's marks stay
  staff's, so a mark always says what a person did.

Reverse if: staff want to answer an email from the dashboard (then a reply needs the mailbox's password in the
Worker), or the watch's 20 kinds a run fill with emails (then emails get their own limit).

Amended (2026-12-27, issue LAN-659, found by the research team): an email's words reach Claude through
`masked.email_words`, not `masked.personal` alone. It also takes out the name the email was sent with and phone
numbers in local styles, which a signature under the text showed until now. The watch, Turn into an issue and
`masked.contact_emails` all use it (migration `20261227065500_email_names_out.sql`; `server/reportMarksSmoke.sql`
holds it). No filter finds every name, so the privacy policy now says that other names, and numbers written in an
unusual way, can stay.
