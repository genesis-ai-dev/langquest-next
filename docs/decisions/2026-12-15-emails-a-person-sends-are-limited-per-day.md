# A person makes LangQuest send at most 50 emails a day to addresses they type, at most 10 of them blue check codes

Date: 2026-12-15 · By: the developer who approves LAN-459 · Status: accepted

Reason: invite emails (`supabase/functions/send-invite`) and blue check codes
(`verify-org-email`, decision 173) go to addresses the signed-in person types,
from the invite address, and share the email service's one daily quota per
Cloudflare account with Forgot password (decision 200). Cloudflare publishes
no number for that quota: a new account starts low and it grows with the
sender's reputation. Nothing counted these emails per person. Each invite is
one email and invites have no limit; codes were limited per organization only
(one a minute, five a request, ten a day), and one account may make five
organizations a day and 20 in all (`_org_creation_refusal`). A person who
wants to do harm could spend the quota, so a reset or an invitation of another
team would not arrive, and could send many strangers mail in LangQuest's name.

So `email_sends` (`supabase/migrations/20261215150000_email_sends_per_person.sql`)
keeps who sent which kind and when, for a day, never the address.
`email_send_take` counts an invite email before send-invite asks the email
service, and `org_verification_begin` counts a code beside the organization's
own limits. A person gets 50 such emails a day, of which ten codes. An invite
email counts when it is asked for, so one that fails still counts. The app
says to share the code or link, or to try again tomorrow
(`org.invite.emailTooMany`). Forgot password keeps its own limits per address,
per network address and for everyone.

The numbers are a developer's choice; the research team found the gap
(LAN-459), and production sent 2 invite emails and no blue check codes in the
30 days before. A limit for everyone together (a total of invite emails and
codes a day, below the quota) is not in this: it would keep resets arriving
against many accounts at once, but one person with many accounts would then
stop every team's invites for a day.

Reverse if: an admin who invites a large team in one day reaches the 50 (then
raise it, or let a verified organization send more); or the send counts show
many new accounts sending together (then add the limit for everyone).
