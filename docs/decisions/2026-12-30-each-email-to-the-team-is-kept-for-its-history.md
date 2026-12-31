# Each email to the team is kept for a year, so an address and a kind of email have a history

Date: 2026-12-30 · By: Caleb Koster · Status: accepted

Reason: Caleb Koster, 2026-12-30, about the page Emails to the team: "this page can be reorganized as a grid. Each new
row is a new email address and columns are types of email. A row heading can be clicked to see a history of emails sent
to that address, and each column heading can be clicked to see a history of that type of report." Until then
`ops.forward_copies` said that an email went, not to whom, and kept it 30 days.

So:

- `ops.forward_sends` has one row for each email to each address: its kind, the row it is about, the address, when, and
  Cloudflare's code when it was refused. The app Worker names each address it tried when it says how a copy went
  (`ops_forward_done`). A row stays a year, also when the address leaves the list.
- The history never copies a person's words. `ops.forward_title()` reads what an email was about from the thing itself,
  so when a report, an email or a request is deleted, the history says "deleted since". A comment on YouTube shows its
  video, as its email does. An urgent fault stays a year for the same reason (it was 30 days).
- "Sent" means that Cloudflare took the email. It does not say that the person's mailbox did.
- The page reads a history only when an admin opens it (`/ops/api/team-email-history`), the newest 200, not with the
  dashboard's other numbers every five minutes.
- Claude's read-only logins read when an email went and why not, never the address.

Reverse if: the team wants the whole text of each email back (then keep the emails, with a rule for how long).
