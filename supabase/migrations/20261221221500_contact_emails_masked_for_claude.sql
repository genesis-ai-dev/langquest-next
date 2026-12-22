-- Claude reads an email to contact@langquest.org only with email addresses and phone numbers taken out (LAN-559).
--
-- The privacy policy ("Emails to us") says: Claude may read the subject and text, with email addresses and phone
-- numbers taken out. Migration 20261218190000_contact_emails.sql held agent_reader to masked.contact_emails, but
-- gave claude_reader (a developer's Claude session) the subject, the text and the files' names whole, so a number a
-- person typed in an email reached that session. Now claude_reader reads ops.contact_emails as agent_reader does:
-- when and where each email came, never its words, and the subject and text only through masked.contact_emails
-- (docs/decisions/2026-12-18-the-contact-address-and-its-emails-on-the-dashboard.md, amended 2026-12-19).
-- server/claudeReadersSmoke.sql fails when either login reads another column of the table.

-- Revoking the table's select revokes each column's too; then the columns that hold no words come back.
revoke select on ops.contact_emails from claude_reader;
grant select (id, mailbox, uid_validity, uid, received_at, sent_at, cut, at) on ops.contact_emails to claude_reader;
