# The contact address is contact@langquest.org, and a copy of each email to it shows on the ops dashboard

Date: 2026-12-18 · By: Caleb Koster · Status: accepted

Reason: Caleb Koster, 2026-12-18: "Apparently we have a new contact email address for the app
contact@langquest.org ... Make it so that emails dropped into here are sent to the dashboard." Until now the app,
the privacy policy, the delete-account page and the Play listing gave admin@frontierrnd.com, a mailbox the team does
not watch with the rest of its work.

So:

- Every place that gives people an address gives contact@langquest.org: the sign-in screen's "Write to" button
  (`apps/mobile/src/auth/legal.ts`), the Terms and the "too many reports" message in all 16 app languages, the
  privacy policy and the delete-account page, and the Play Console listing (`docs/play-store-declarations.md`). The
  server's own "too many reports" text keeps the old address: it is the code the app turns into its translated
  words (`apps/mobile/src/account/accountText.ts`), and a shipped migration does not change. The ETEN pages keep
  Ryder's own address, and invitations still come from invites@frontierrnd.com: neither is the contact address.
- The mailbox stays where langquest.org's mail is (MXroute, its MX record); people answer from it. Every 10 minutes
  `.github/workflows/contact-emails.yml` (`scripts/contact-emails.mjs`) signs in over IMAP, opens the inbox with
  EXAMINE (read-only: nothing is marked read, moved or deleted), and sends the emails of the last 14 days that the
  dashboard lacks through the app Worker's door `/api/contact-emails` (`apps/web/worker/contactEmails.ts`), which
  lets in that workflow on main by its OIDC token. `ops.contact_emails` keeps who sent each, to whom, the subject,
  the text (20,000 characters at most) and each file's name, type and size, never the file; a copy goes a year
  after it arrived (pg_cron `langquest-purge-contact-emails`). The User reports page shows the last 90 days under
  "Emails to contact@langquest.org", with when the job last read the mailbox; a failed or late read is a line.
- The mailbox's password is the GitHub secret `CONTACT_MAILBOX_PASSWORD`, which Caleb types on GitHub's secret
  page: no person or Claude reads it back, and no production key is in the workflow
  ([decision 141](./0141-server-jobs-too-big-for-an.md) keeps those out of GitHub Actions). The job is
  in GitHub Actions and not the job container because a scheduled run that is late or dropped only shows an email
  10 minutes later, as `claude-sessions.yml` does
  ([2026-12-17-each-issue-card-shows-its-agents-and-tokens](./2026-12-17-each-issue-card-shows-its-agents-and-tokens.md)),
  and the secret then needs no `.env.keys`. The repository is public: the script prints counts only.
- Claude's read-only logins never read an address. claude_reader reads the subject, text and files' names, as it
  reads feedback; agent_reader reads the subject and text through `masked.contact_emails`, with emails, phone
  numbers and IP addresses taken out ([2026-11-24-agents-read-everything-but-personal-data](./2026-11-24-agents-read-everything-but-personal-data.md)).
  The privacy policy says all of this under "Emails to us".
- Not done: forwarding the mailbox to a Cloudflare Email Worker. It needs no password, but langquest.org's MX is
  MXroute, so it needs a subdomain on Email Routing and a forward rule at MXroute, and a forwarded email can fail
  its sender's DMARC check and be refused.

Reverse if: the mailbox moves off IMAP or gets so much mail that reading 14 days each run is slow (then keep the
last UID read), or the team answers email from the dashboard and needs the reply to leave from contact@langquest.org.

Amended (2026-12-19, Caleb Koster): claude_reader no longer reads an email's subject, text or files' names whole.
The privacy policy's "Emails to us" says Claude reads the subject and text only with email addresses and phone
numbers taken out, and claude_reader is a Claude login too (LAN-559, found by the research team). Both logins now
read `ops.contact_emails` only for when and where each email came, and its words through `masked.contact_emails`
(migration `20261221210000_contact_emails_masked_for_claude.sql`); `server/claudeReadersSmoke.sql` fails when
either reads another column of the table. The bullet above on Claude's logins is superseded by this paragraph.
