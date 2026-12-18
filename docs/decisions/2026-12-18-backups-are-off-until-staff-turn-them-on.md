# Backups are off until staff turn them on, and make no key

Date: 2026-12-18 · By: Carl Sauder · Status: accepted

Reason: backups move work off a phone in a file anyone can copy, so they
start off for everyone, as Share nearby did (decision 220), and staff turn
them on one organization at a time: a `backup` row in `org_features`
(`npm run org-feature -- grant backup <org>`). A phone learns of it from
`get_user_state`'s `orgFeatures`, and keeps the answer in its log
(`backupOrgs:<profileId>`), since a backup is wanted most when the server
cannot be reached. The Backup fold shows only where the feature is on and the
build carries a server key.

Backups make no key of their own. Where nearby is on, the phone already has
its install key (decision 217), and a backup's work is signed; where it is
off, the work goes unsigned, and only its author can deliver it through the
web app
(`docs/decisions/2026-12-18-the-web-app-delivers-a-backup-by-the-relays-rule.md`).
A key for backups alone would have needed its own certificate, revocation and
sign-in rules, for a case nearby already covers.

Reverse if: organizations with nearby off need teammates to deliver each
other's backups.
