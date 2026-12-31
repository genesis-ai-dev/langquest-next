# A copy of each report and each email to contact@langquest.org goes by email to a list staff keep on the dashboard

Date: 2026-12-18 · By: Caleb Koster · Status: partly superseded by 2026-12-29-each-address-chooses-which-emails-it-gets

Reason: Caleb Koster, 2026-12-18: "Can we also include a section in user feedback so users can add email addresses to
a growing list for in-app feedback and emails to be automatically forwarded to?" The team sees a report or an email
only when someone opens the User reports page; a copy in their own mailbox reaches them at once, and lets them
answer the person who sent it.

So:

- The User reports page has a part "Copies by email": the addresses on the list, Remove on each, and a box to add
  one. Only a Global Viewer on a session verified with their authenticator may change it, through the app Worker's
  OpsActions (`forward-address`), as every other tap on the dashboard ([decision 162](./0162-staff-may-mark-feedback-and-run.md)).
  `ops.forward_addresses` holds at most 20 addresses, with who added each; ops.actions logs each change without the
  address, because Claude's read-only logins read that log and never read the list.
- What gets a copy: each problem or idea sent from help mode (`diag.feedback`), with its picture of the screen, its
  picture and its voice note attached, and each email copied from contact@langquest.org
  ([2026-12-18-the-contact-address-and-its-emails-on-the-dashboard](./2026-12-18-the-contact-address-and-its-emails-on-the-dashboard.md)),
  with its text and the names of its files. Reply-To is the person's address, when they gave one, so a reply
  answers them. Reports from test accounts and the store review accounts (`ops.watch_ignored`) get none.
- Who sends: the app Worker, every 10 minutes in its cron (and at once after the contact-emails door keeps a new
  email), claims what waits (`ops_forward_claim`) and calls the invite email Worker's `ForwardMail` entrypoint over a
  service binding, one email for each address, from invites@frontierrnd.com. That Worker already sends with
  Cloudflare Email Sending from frontierrnd.com, whose sending DNS is set up: no new secret, domain or provider.
  A claim holds 15 minutes, so the preview Worker and production, which share the database, never send one copy
  twice; a copy that missed every address is tried 3 times, and one that missed some is not tried again. The page
  says how many copies went in the last 7 days and each that failed, with Cloudflare's code; a failure is a line.
- Only what arrived in the last 2 days goes, so the first address on the list does not get the whole year. A loop
  cannot start: a contact mailbox cannot be on the list, and an email from invites@frontierrnd.com is never copied.
- The privacy policy says the team gets these copies by email, and that they stay in the team's mailboxes until the
  team deletes them.
- Not done: forwarding at MXroute. It would copy the mailbox's emails, but not the reports from help mode, and its
  list would live outside the dashboard, where no one on the team sees or changes it.

Reverse if: the team wants a copy only of some kinds (problems and not ideas, or one language), or the volume makes
one email for each report too many (then send one email a day with all of them).
