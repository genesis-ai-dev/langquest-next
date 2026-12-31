# Each address of the team chooses which emails it gets, on one page of the ops dashboard

Date: 2026-12-29 · By: Caleb Koster · Status: accepted

Reason: Caleb Koster, 2026-12-29, asked for an email to admins when someone comments on a YouTube video, reports a
problem or an idea in the app, asks for help to bring in their content, or anything else worth a developer's email:
"Ideally there would be one central place in the dashboard to add emails, and each email can have a checkmark for each
item that would be forwarded to them." The list of
[2026-12-18-reports-and-contact-emails-go-by-email-to-a-list](./2026-12-18-reports-and-contact-emails-go-by-email-to-a-list.md)
sent each address everything it sent, and only two kinds of thing. Its "Reverse if" named this case.

So:

- There is still one list, `ops.forward_addresses`, now on a page of its own, Emails to the team (it was a tab of User
  reports). Each address has `kinds`: app reports, contact emails, YouTube comments, content requests, blue checks,
  missing languages, roadmap ideas and urgent faults (`server/teamEmails.ts`). An address on the list before keeps the
  two kinds it had. A new one starts with every kind: a checkmark nobody set would be news nobody gets.
- One table, `ops.forward_copies`, says where each email is, whatever its kind, and `ops.forward_waiting()` says what
  came in. A new kind is a branch in that function, one in `ops.forward_item()`, its words in
  `apps/web/worker/forwardReports.ts` and a line in `server/teamEmails.ts`. The `forward_*` columns of `diag.feedback`
  and `ops.contact_emails` are not used any more. The rules of the first list stay: the app Worker's ten-minute cron
  sends, a claim holds 15 minutes, 3 tries, the last 2 days only, nothing for test accounts.
- An urgent fault is a line the ops dashboard calls urgent, and three more: the second copy at Backblaze stopped or
  fails, and a content report near its 24 hours (`apps/admin/src/alertKinds.ts` `mailedLines`). The cron asks the
  dashboard's Worker only while an address wants them. A fault goes after two looks saw it, so one check that failed
  sends nothing, and once: again only when it comes back after a day.
- The email about a YouTube comment names the video and links to the comment. It does not hold the comment's words:
  YouTube's rules and our privacy policy let us keep those 30 days, and an email stays in a mailbox.
- Anyone can suggest something on the public roadmap without an account, and these emails share Cloudflare's sending
  limits with invitations and password resets. So at most 50 roadmap ideas go by email in a day; the dashboard shows all.
- The privacy policy says which of these go to the team by email, with what they hold.
- Not done: comments the moment they are posted. The job reads YouTube once a day, so an email can come a day later.

Reverse if: one email for each thing is too many for someone (then send one a day with all of them), or people want
their own rules (one language, one organization) and not a checkmark for each kind.

Amended (2026-12-30, Caleb Koster): the page is a grid, a row for each address and a column for each kind, and each has
a history ([2026-12-30-each-email-to-the-team-is-kept-for-its-history](./2026-12-30-each-email-to-the-team-is-kept-for-its-history.md)).

Amended (2026-12-30, Caleb Koster): the roadmap checkmark, now Roadmap feedback, also covers a note that a person writes
about an item of the public roadmap, not only a suggestion of a new one. An answer that only says how important an item
is sends nothing. The limit of 50 a day is for both together.

Amended (2026-12-31, Caleb Koster): the page is Who gets an email, at the end of the tabs of
Messages, with no menu line of its own
(`docs/decisions/2026-12-31-nine-pages-and-one-name-for-who-acts-next.md`).
