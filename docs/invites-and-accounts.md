# Invites, accounts and getting back in

Kind: plan · Status: in progress: designed 2026-10-01 (Caleb Koster). Decision 54 records it. Built in
the `invite-onboarding` branch; section 8 says what is built and what is
next. Updated 2026-10-05 for decision 59: joining by invite needs no
password, and a helper's code signs the person straight in.

## 1. What went wrong on 2026-10-01

Ryder made a QR invite: Translator, scoped to the Anglish language. Caleb
scanned it on Android while signed out, was sent to Sign In, created an
account, tapped Join, and landed on "What brings you here?" with no
organization. Ryder saw him as a member. Signing out and in changed nothing.

- **The cause.** The join worked: the membership is on the server. The phone
  could not download the organization. A phone with no local copy asks the
  server for a snapshot first, and the snapshot reads only admitted
  organization-wide members, while the event pull also admitted members of
  one language. Every sync of the org was refused, the org stayed empty, and
  an empty org routes to "What brings you here?". Fixed on its own in PR 22
  (`can_read_stream`, one rule for every read).
- **What made it confusing, and is fixed here:**
  1. A signed-out scan said "Continue to sign in", though the person had no
     account. The invite then waited in storage while they left the screen,
     and came back only if the timing worked out.
  2. After creating the account they had to find the invite again and tap
     Join, although they had already said yes.
  3. The held invite belonged to the phone, not to anyone: whoever signed in
     next on a shared phone was offered it.
  4. The app looked up "my organizations" when an account signed in. A slow
     reply that arrived after the join said "no organizations" and was
     believed.
- **Found on the way:** nobody can recover a lost password today. Sign-up
  sends no email, and the hosted project has no mail server for password
  resets. A translator who forgets their password has lost their account.

## 2. The principle

> **Getting in is always a key. An invite key puts a person on a team, a
> sign-in key puts a person into their account. The phone holds a key until
> it has been used, and the server decides what every key means.**

Everything below follows from that sentence.

- A key is one-time or counted, expires, and is checked by the server when
  used. What a QR or link says about itself is never shown as fact; what the
  server says about the key is.
- Scanning is the same act everywhere: the one scanner reads either kind of
  key, from the camera, a pasted code or a link that opened the app.
- "Holding" a key is the only state the flow has. Screens never remember an
  invite; they read the held key. Leaving a screen, signing up, losing the
  connection or restarting the app cannot lose it.
- A held invite is used by the account the person chose, never by whoever
  signs in next.

## 3. The two kinds of account

Every account has somebody who can get it back in.

| | Own email | Looked after |
| --- | --- | --- |
| Signs in with | email and password | nothing: the phone stays signed in (a sign-in name and an optional password, set on Edit Account, for another device) |
| Made by | Create Account | joining with an invite, as a new person, with no password (59) |
| Gets back in through | Forgot password: a link sent to their email (flow G) | a sign-in key from anyone with their own email who can invite them where they are, shown as a QR (59) |
| May invite others | when their role holds Invite | when their role holds Invite (decisions.md 67) |
| May help others sign in | when their role holds Invite where that person is | no |
| Becomes the other kind | n/a | by adding their own email on Edit Account (flow H) |

A third way in makes a looked-after account too: **joining offline**
(flow I, docs/nearby-sync-plan.md section 14). Its id is not the server's
choice but follows from the newcomer's install key, its `app_metadata`
holds that key as `chain_key`, and until that key's first session, proof
of the key signs it in (decision 75 as amended by Carl's answer 10); after
that it gets back in like any looked-after account, through a helper's code.

A looked-after account's address is `<sign-in name>@people.langquest.org`.
Nothing is delivered there: the domain has no mail server, and the app never
asks Supabase to email it. It exists because Supabase signs people in by
address. The sign-in name is the part before the `@`, made from the
person's name plus three digits (`nyibol-482`), so it is readable and does
not collide.

The **steward** is the person whose invite made the account (stored in
`account_stewards`, set by the server when that account redeems its first
invite). Since decision 59 it only says who to ask. Who may help is whoever
could invite the person back to everywhere they are, while they can: for
every membership the person holds in an organization they joined
themselves (an invite redeemed, a request admitted, or one they made),
Invite (`invite_members`) at that scope and every privilege of the role
(decision 75). The inviter can help because they could invite there, and
stops when they leave or lose the role (`may_help_sign_in`). A membership
someone else made for the person counts for nothing either way.

### Why not `inviter+username@inviter's-domain`

That was the first idea, and it gets the important thing right: the inviter
answers for the account. The address is the part that does not hold up:

- Many mail providers, including some church and NGO domains, do not support
  `+` addresses, so the account would be unrecoverable for exactly those
  inviters.
- A password reset would arrive in the inviter's inbox as a link for a
  browser, far from the translator's phone, and this project has no mail
  server for resets at all.
- The inviter's personal address would sit in another person's account, and
  deleting either account would leave it in a confusing state.
- If the inviter changes their own email, every account they made silently
  points at the old one.

The steward record keeps the relationship without borrowing an address, and
the steward helps in person, with a QR, which works in a village with one
bar of signal and no email at all.

## 4. Data model

Server tables (no new events: membership still enters the log as
`v1.MemberAdded` and `v1.InviteRedeemed`, as before):

- `invites`: unchanged columns, plus
  - `label`: the name the inviter typed ("Nyibol Deng"), shown to the person
    scanning so they know the code is theirs, and offered as their name.
    Kept out of the log, so deleting an account never has to chase it.
  - `max_uses`: 1 for one person, up to 50 for a group (a workshop table).
- `invite_redemptions (invite_id, profile_id, redeemed_at)`: one row per
  person who used a key. Using the same key again returns the same answer.
  `invites.redeemed_by` stays as the first redeemer, for old clients.
- `account_stewards (profile_id, steward_id, since)`: who looks after a
  looked-after account. Deleting either account removes the row.

Server functions:

- `preview_invite(token)`: what a key means, for anyone holding it (also
  signed out): organization, role, language, the label, who made it, the
  organization's blue check (`verified`: its domain and when it was granted,
  or null; docs/verified-organizations.md), and
  whether it is usable (`ok`, `expired`, `used`, `not_found`). This is what
  the scan screen shows. Offline, the screen says only "Invitation to join
  an organization", as today.
- `issue_invite_v3(…, label, max_uses)`: anyone whose role holds Invite at
  the scope. It refused looked-after accounts until decision 67.
- `redeem_invite_v2(token)`: the same contract, now counting uses and
  recording the steward. Idempotent per person.
- `sign-in-code` Edge Function: a helper makes a one-time key for a
  looked-after member (`issue_sign_in_code_v2`, checked by
  `may_help_sign_in`, valid one hour, optionally marking the old phone
  lost). The person's phone sends the key, and the function signs them in
  with Supabase's own one-time sign-in token, made and used on the server
  and never emailed, and returns the session and who helped. A key marked
  lost signs every other session of the account out. Builds from before 59
  send a password with the key; the function then sets it, as before.
- `change-email` Edge Function (LAN-304, flow H): the signed-in person's
  new address, which it sets with the service role and marks confirmed, so
  Auth sends no confirmation mail; nothing proves the address, as sign-up
  proves none. It refuses an address that is not one, a looked-after
  address, one another account has in any case (`email_taken`, service
  role only; `email_exists`), and any email for an account with no password
  yet (`password_required`). An account that was looked after loses its
  steward row.
- `join` Edge Function (59): a signed-out phone sends an invite, a request
  id and, for a group invite, the person's name. It makes the looked-after
  account (a random password nobody sees), adds the membership with
  `redeem_invite_for` (redeem_invite_v2's body for a named account, service
  role only), and returns a session. A repeat of the same request id
  (`invite_join_requests`) signs the same account in again, for an hour and
  only while the account is still looked after with no password (75); after
  that, getting back in is a helper's code. The app says so, and not that
  someone else used the invite. A phone that asked to join with an invite
  now used up offers Join again (`mayJoinAgain`), since the use may be its
  own.

Joining offline adds (docs/nearby-sync-plan.md 14.1, 5.12):

- **Join passes.** The Worker's certificate answer holds one for each
  language a person's phone named where they hold Invite, looked after or
  not, when their organization has both `nearby` and `nearby_join` on:
  the organization, language, inviter and inviter's key, the roles with no
  manage privilege they may grant, 10 uses, and an expiry at the end of a
  90-day window, which also fixes its id. In a window's last 30 days the
  answer holds the next window's pass too (2026-11-24). Nothing is written
  when one is issued. The expiry ends only who may be let in: someone let
  in is accepted for 90 days from when their invite link was made, which
  the inviter's phone signs into it (`madeAt`, decision 240 as amended).
- **The pass's invites row,** made by its first use at the server
  (`redeem_pass_for`), under the hash `pass:<passId>`, which no token's
  SHA-256 can equal, so `preview_invite`, `redeem_invite_v2` and the `join`
  function never reach it, and `issue_invite_v3` refuses it as a hash. Its
  first use appends `v1.InviteIssued` as the inviter; each use then redeems
  through `_redeem_invite_row` (redeem_invite_for's body, which
  `redeem_invite_for` now wraps) under the role the newcomer's link chose.
  `pass_refusal` holds every stop: past expiry or uses, either feature off,
  the inviter's key revoked, the inviter no longer able to grant the role,
  the role retired or given a manage privilege. Given the link's `madeAt`,
  past expiry means the link was made after the pass expired or more than
  90 days ago, and the row's own expiry no longer refuses a pass's use.
- **`deleted_profile_ids`**, the bare id of every deleted account
  (`_delete_account`), so a chain cannot bring a deleted newcomer back.
- **`POST /api/nearby/join`** on the Worker, signed out: the chain, proof of
  the key, the profile id, a request id and, for someone a pass no longer
  takes, an ordinary invite's token. It refuses any id but the one the key
  gives, and one someone already holds (an account, an imported v2 person's
  membership, a profile, a redemption, a join request, a v2 link) or that
  was deleted (`nearby_join_state`), asks the pass before making anything,
  makes the account with that id, records the key and redeems
  (`nearby_join_finish`), and returns a session only until the key's first
  session. The relay makes the same account for a newcomer whose work a
  teammate carries.

Phone state: one value, the **held key**, in `AsyncStorage` under
`held-invite`:

```ts
{ token, orgId?, heldAt, claim: 'unclaimed' | 'next-account' | <profileId> }
```

`apps/mobile/src/invites/heldInvite.ts` is the whole rule, pure and tested:

- `unclaimed`: scanned, nobody has said who is joining. A signed-in person
  is asked "Join as you?"; nothing joins on its own.
- `next-account`: a signed-out person chose "new person" or "I have an
  account". The next account to sign in on this phone takes it.
- `<profileId>`: that account joins, now or when the phone is next online.
- A held key is dropped after it is used, when the server says it is
  expired, used up or unknown, or when the invite expires (a week after it
  was scanned, if the phone never reached the server; it was 24 hours
  before decision 59).

## 5. Flows

Each is the whole sequence the person sees.

**A. Signed out, scans an invite (the field case).**
Scan → "Invite for Nyibol · Translator · Anglish · Ryder's Translation
Organization · from Ryder" → **Join as Nyibol** (primary) → the `join`
function makes the account and the membership, and the phone is signed in
→ Welcome: "Ryder invited you. You're a Translator on Anglish." Nothing to
remember: on a new phone, they ask for help (F). A group invite asks for
their name first. (Before 59: a name, a password twice, and a sign-in name
to write down.)

**B. Signed out, already has an account.**
Scan → same card → **I already have an account** → Sign In, with a line
"After you sign in you'll join Ryder's Translation Organization" → Welcome.

**C. Signed in, scans an invite.**
Scan → card → **Join as Caleb** → Welcome. Underneath: "Not Caleb? Sign out
first", which signs out and keeps the key for the next person (flow A or B).

**D. A link opens the app** (tapped in a message, or Android's camera).
The key is held, and the scan screen opens on the card: flow A, B or C.

**E. Offline.** Scanning works offline. The card says "Saved. You'll join
when you're connected" for an existing account; a new person needs a
connection to create the account, and the button says so, unless a
teammate lets them in with Share nearby (I). The key stays held across
restarts until it can be used.

**F. New phone, reinstalled, or signed out (looked-after account).**
A helper opens Members → the person → **Help {name} sign in on a new
device** → **Help them sign in** (with "Their
old phone is lost" when it is) → a QR. The person taps **Scan a code** on
Sign In → signed in, with nothing to type; their Settings says who helped.
(Before 59: they chose a new password.) The row also shows their sign-in name
(`sign_in_name_for`), for someone who has set a password: they can sign in
with the name and that password instead, with no helper (59 as amended
2026-12-18).

**G. Lost password (own email).** Sign In → **Forgot password?** → their
email → **Send link**. The `password-reset` function emails a one-time link
(`/signin#reset=<code>`) through the Cloudflare email worker, in the
language the app showed; it opens **New password** in the app (app links,
iPhone ones since decisions.md 58 was amended on 2026-11-03) or the web app,
where the new password is set and they are signed
in. It works once, for an hour. The answer is the same whether or not the
address has an account; an address unknown here is passed to LangQuest v2,
which sends its own reset email (decisions.md 200). A sign-in name has no
email: Forgot password says so and offers Scan a code, for F. On New
password, "A phone of mine was lost or taken", off unless turned on, also
revokes the person's nearby keys, and Me has a row of that name that only
emails this link (docs/nearby-sync-plan.md section 6). The store
review account gets no link and no invite email, though the answer says sent
(`docs/decisions/2026-12-01-no-email-for-the-store-review-account.md`). A person sends at most 50 invite emails and blue check codes
together in a day; the next invite email is refused with `too_many`, and the
app says to share the code or link
(`docs/decisions/2026-12-15-emails-a-person-sends-are-limited-per-day.md`).

**I. Joining offline** (Android, an organization with `nearby_join` on;
docs/nearby-sync-plan.md section 14). On a phone with nobody on it, the
newcomer scans the QR on a teammate's Let someone in screen and types their
name; the teammate taps "Let Nyibol in?" after comparing two pictures; the
newcomer's phone takes a starting copy of the language from them, then on
the same link the work newer than the copy and the files it wants
(docs/decisions/2026-11-24-the-join-link-runs-the-ordinary-exchange.md), and
works as a local person with no account. The teammate's phone lets in at
most its pass's count of people, and shows no code while its own copy is not
whole; a copy left short, or one an app update removed, is taken again from
any teammate on Share nearby or while LangQuest is open, and the phone looks
for no app update until its first download replaces the copy
(docs/decisions/2026-11-24-a-starting-copy-comes-whole-from-one-checkpoint.md,
docs/decisions/2026-11-24-a-lost-or-short-copy-is-taken-again-and-updates-wait.md). The first time it reaches the server it
calls `POST /api/nearby/join`: the account is made with the id its key
gives, the pass's role is granted, and the phone is signed in, then asks
for its certificate at once, which ends key sign-in. If the pass has
stopped meanwhile, the work stays on the phone, and anyone with Invite
there can let the same id in with an ordinary invite, scanned on Me or
Sync. If a teammate's phone reaches the server first carrying the
newcomer's work, the relay makes the same account while the pass allows.
The app itself comes to the new phone as a carried build: an APK the
carrier downloaded while online from `https://next.langquest.org/apk/<name>`
and passes on by Quick Share, SD card or USB, named by versions alone, which
Let someone in names so the carrier can compare (docs/nearby-sync-plan.md
14.4, decisions.md 246). The app never downloads or installs it.

**H. Adding or changing your email, and your password.** Me → your
account card → Edit Account, the one place for both (LAN-304,
docs/decisions/2026-11-18-edit-profile-holds-email-and-password.md). Type
an email and Save: the `change-email` function makes it the account's
address at once, with nothing sent to prove it, as Create Account sends
nothing. A looked-after account becomes an own-email account: it signs in
with the email from then on, not its sign-in name; helpers' codes stop
(59) and Forgot password reaches it; its steward row goes. An account with
no password must choose one with its first email, set before the email so a
failure leaves it the sign-in name and the password. Someone with an email
changes it the same way, and an email cannot be taken away. The password
field below it sets a first password or a new one, for any account, typed
twice. Both need a connection; the name saves offline as before. The
phone renews its session so the new address shows at once, and the offline
lock (168) is found by the new address.

## 6. How each situation falls out

| Situation | What happens | Why, in the model |
| --- | --- | --- |
| Caleb's case: one-language invite, signed out | A, lands on Welcome in that language | PR 22, and the key is claimed by the new account |
| Leaves the scan screen, signs up elsewhere | Still joins | The key is held, not the screen |
| Translator without email | A: a looked-after account | Section 3 |
| A new phone, or signed out | F, from anyone who can invite them where they are | Every account has someone who can get it back in |
| Phone lost or stolen | F with "Their old phone is lost", or G with "A phone of mine was lost or taken": the old phone is signed out and its nearby keys revoked | The code or new password ends every other session (59, 200) |
| Inviter leaves the organization | They can no longer help; anyone else with Invite there can | `may_help_sign_in` follows current roles (59) |
| The reply to Join is lost | Tapping Join again within the hour signs the same account in | One request id per join (59, 75) |
| Shared phone, several translators | Each picks a picture and draws a pattern (or uses their password) at sign-out; Sign In shows the pictures, never names | The session is locked on the phone under their pattern or password (168) |
| Signs out, then wants back in with no connection | Taps their picture and draws their pattern, or types their password: back in, with all their work | The lock opens on the phone; the server is not asked (168) |
| Signs out of a shared phone with work unsent | Signs out anyway; the work still goes, as them, when the phone is online, and they can still come back to this phone | The hand-over keeps their session until it has gone (60), then it stays locked for them (168) |
| Someone else signed in when a key is scanned | Asked "Join as X?", with "Not X?" | `unclaimed` never joins on its own |
| Scans the same code twice | Joins once, the second scan says "You're already in" | Redemption is idempotent per person |
| Someone else's used code | "This invite has been used. Ask for a new one." | `preview_invite` says `used` |
| Expired code | "This invite has expired. Ask … for a new one." | Server status, key dropped |
| Already a member, new invite for another role | Adds that role | A membership is per scope; the server keeps both |
| A workshop of 20 | One group QR with 20 uses | `max_uses` |
| Scans offline | Saved, joins when online | E |
| Edited or forged link | Shows only what the server says the token means | `preview_invite`; the link carries the token alone |
| Looked-after account tries to invite | No Invite button; the server refuses too | The privilege is removed in the session and in SQL |
| Account deleted | Memberships end as before; steward rows go | Foreign keys cascade from `auth.users` |
| The invite's role was retired | "This invite can no longer be used" | Server check, unchanged |
| Let in offline, then reaches the server | I: the account is made with the id their key gives, and signed in | `POST /api/nearby/join`, under the pass's stops |
| The join reply is lost | The phone asks again whenever it next gets a signal, and is signed in until the key's first session | The id is fixed, and a redemption already made answers the organization |
| Offline newcomer's pass, or 90 days from being let in, ran out first | Their work stays on the phone; an ordinary invite from anyone with Invite lets the same id in | `pass_refusal`; the token is the permission (59) |
| Someone else's chain, an imported person's id, or a deleted account's id | Refused, and no account is made | The id follows from the key; `nearby_join_state` and `deleted_profile_ids` |

## 7. Requirements from the brief, and what became of them

- **Inviter-managed accounts for people without email.** Kept, as stewards
  (section 3), with a non-delivering address instead of `inviter+name`.
- **Inviting is a role permission.** Already true: `invite_members`
  (decision 23). Looked-after accounts never hold it, whatever their role.
- **Only email-verified users can invite.** Looked-after accounts cannot
  invite now. Sign-up does not prove an address (confirmation is off and
  Auth has no mail server), and since LAN-304 neither does adding or
  changing one on Edit Account, so "verified" cannot mean anything; Carl
  chose (2026-11-18) that changing an email is no stricter than signing up
  with one.
- **Signed out: new account first, existing account second.** Flow A and B.
- **Signed in: join with the current account.** Flow C, with a guard for
  shared phones.

## 8. Built here, and next

Built in this branch:

- The held key and its rule (`heldInvite.ts`), one redeemer, and the
  organization lookup race fixed.
- Flows A to F; the scan screen reads both kinds of key.
- `preview_invite`, labels, group invites, `invite_redemptions`,
  `account_stewards`, the invite refusal for looked-after accounts (lifted
  by decision 67), and the
  `sign-in-code` function for stewards.
- Sign in by sign-in name.

Built later: G, Forgot password (decisions.md 200); H, an email and a
password on Edit Account, without proving the address (LAN-304).

Not planned: proving an address, and "only proven addresses may invite"
with it (section 7).
