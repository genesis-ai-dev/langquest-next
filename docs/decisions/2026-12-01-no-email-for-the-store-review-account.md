# The server sends no reset link or invite email for the store review account, and answers as if it sent one

Date: 2026-12-01 · By: Caleb Koster · Status: accepted

Reason: Google Play's pre-launch robot signs in as the store review account
(`docs/play-store-declarations.md`, App access) on every new Android build and
taps every button. It asked for reset links (More settings, "A phone of mine
was lost or taken") about once a build and sent email invites to addresses
it made up. On 2026-11-19 an invite bounced and on 2026-11-30 a reset link
bounced; the email service blocked both addresses, and the robot's next nine
reset links were refused (LAN-354), which the watch for user issues reported
as a failing job. No person was refused. Every bounce counts against the
domain that sends every real person's invite and reset link, so the robot can
put their mail in spam. `supabase/functions/_shared/storeReview.ts` lists the
review account; `password-reset` and `send-invite` answer it `sent: true` and
send nothing, so the robot's test and the reviewers' view do not change.
Reviewers sign in with the password in App access and need no email. Turning
the pre-launch report off would lose its crash and screen checks on many
phones; making the mailbox real would still send a few emails a day that
nobody reads.

Reverse if: a store review needs one of these emails, or the review account
changes (then list the new one), or Play lets an app stop the robot from
tapping a given button.
