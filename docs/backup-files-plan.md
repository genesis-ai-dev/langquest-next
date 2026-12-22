# Plan: backup files, so a lost or taken phone loses no offline work

Kind: plan · Status: built, all phases, while an organization has backups on (2026-12-18); what
is built is `docs/backups.md`, which says where it differs from this plan. The real-phone test
(section 8) is still to run · Carl Sauder, with Claude · 2026-12-17 · LAN-245. Carl's answers are in
section 2; nothing is open.

## 1. The goal

A person who works offline saves their phone's unsent work to a file on an SD card or a USB
stick. If the phone is lost, taken, broken or reset before it reaches the server, the file
brings the work back. A backup holds only what the server lacks (section 3).

**Where unsent work is safe.** When teammates share nearby, each phone takes every event and
recording the server lacks from the other, and delivers them when it reaches the server
(`docs/nearby-sync-plan.md`, decision 236). Backups cover what Share nearby does not (answer 1):

| Situation | Without backups | With a backup |
| --- | --- | --- |
| Nearby is on, and the person has met a teammate since doing the work | Safe on the teammate's phone | Not needed |
| Nearby is on, but the person works alone or has met no teammate since | Lost with the phone | Brought back from the card |
| Nearby is off for the organization | Lost with the phone | Brought back from the card; only its author can deliver it (answer 8) |
| The whole team's phones are taken at once | Lost | Brought back from a card kept elsewhere, such as a hidden one or a copy in town. Where nearby is on, one backup saved after the team shares nearby holds everyone's work up to that share, except teammates' recordings the phone freed when space ran short (decision 226); anyone who can open the language can upload it. Where nearby is off, each person saves and delivers their own |
| A planned move to a new phone | The old phone syncs first | The same; if the old phone cannot reach the server, a backup carries its work over (answer 7, section 6.3) |

**How the work comes back.**

- **On the person's phone**, a new one or the same one after a reset (a reinstall starts a new
  database). They sign in and download their language while online, as today; then Restore
  from a backup works with no internet (section 6.1).
- **Through the web app**, uploaded from any computer with internet by someone signed in
  (section 6.2). Where nearby is on, anyone who can open the language can upload a person's
  backup; where it is off, only its author can.

**Not in this plan:**

- Wiping a lost phone remotely (LAN-442).
- Anything the server already holds: a language's text, its audio, or the organization's data,
  which the organization export covers (`docs/org-export.md`; answer 2).
- Signing in, or moving to a new phone, with no internet (answers 6 and 7).
- A teammate's phone taking a backup in, and a drop page for people without an account (answer
  6).
- Copies of a saved backup. Someone may copy the file anywhere, such as a laptop or a
  teammate's phone; the app has no part in it, and a copy restores or uploads as the original
  does.

## 2. Carl's answers

Given on 2026-12-17 and 2026-12-18; they override anything else in this plan.

| # | Question | Answer | Where |
| --- | --- | --- | --- |
| 1 | Which situations must the first release cover? | Every situation in section 1 where work is lost today, a new phone and a planned move included. | 1 |
| 2 | What does a backup hold? | Only what the server lacks: every unsent event and recording on the phone, teammates' work that Share nearby brought included. No language's text, no audio the server has, and no work from another organization on a shared phone. | 3 |
| 3 | How is the file protected? | Sealed so that only LangQuest's server, or the person with their password, can open it. A card someone finds shows nothing, and anyone can carry the file to town. | 4 |
| 4 | Which password? | The person's own. Someone without one sets one first, on the phone if offline, and it becomes their account password when they are next online. A pattern has too few choices to protect a file someone has copied. | 4 |
| 5 | How are backups made? | A Save a backup button on Android and iPhone, saving to any place the person picks. On Android the person can also pick a folder once, and the phone keeps the backup there up to date after each session of work. No reminders; Me says when that kept copy could not be written (2026-12-21). On a disguised phone the file has no LangQuest name, and automatic saving stays off unless turned on. | 5 |
| 6 | Where does a backup come back? | On the person's own phone, once they have signed in and downloaded their language online, as today; the restore itself needs no internet. Or through the web app, by someone signed in, and since 2026-12-21 from a phone too, for a backup it cannot open itself. Not through a sign-in with no server, not on a teammate's phone, and not on a drop page for people without an account. | 6.1, 6.2 |
| 7 | Is there a special way to move to a new phone? | No. The old phone syncs if it can; if not, the person saves a backup on it and restores it on the new phone. | 6.3 |
| 8 | Who gets it, and who can deliver a backup? | Nobody until staff turn it on, one organization at a time. A phone makes no new key: where nearby is on, a backup's work is signed and anyone who can open its language can deliver it, as the relay does (decision 236); where nearby is off, it is unsigned and only its author can. | 6.2, 7 |
| 9 | How does it merge? | Once at the end, as nearby did. | 8 |

**Turned down on 2026-12-18**, each to keep the plan simple: a spare key that signed a
restored phone in with no server, with its revocation rules and restore limit; a teammate's
phone taking a backup in and carrying it to the server; install keys where nearby is off; the
language's text in a backup, which would have loaded only at the same app version; and a Move
that also copied the audio the server has. Sections 6.1 and 6.3 say what leaving them out
gives up.

## 3. What a backup holds

Only what the server lacks (answer 2).

**Unsent work.** Every event on the phone that is `pending`, `nearby` or `rejected`, in the
organizations the person saving it belongs to; rejected events stay marked, because invariant 1
says a rejected event stays and is shown. With nearby on, events go as signed batches with
their chains (`BatchManifest`, `packages/core/src/nearbySigning.ts`), exactly as Share nearby
sends them: the phone signs what is still unsigned first (`SyncClient.signUnsigned`), so the
relay can deliver each event as its author's (decision 236). With nearby off, the phone has no
install key, so events go unsigned (answer 8). The backup also holds every file those events
name that the server has not confirmed: the upload list (`uploadWorkOf`) and the nearby files
marked under decision 226.

**Left out.** The language's text (checkpoint, passage rows, member names, library documents),
since a restore assumes the phone has downloaded it, so nothing in a backup depends on the
app's reducer version. Any session, token or key, so a backup never signs anyone in. The
phone's lock (decision 168), the disguise code and diagnostics. The work of anyone on a shared
phone in an organization the person saving does not belong to.

**Sizes.** By decision 227's arithmetic, a phone that holds teammates' recordings takes about
8.7 GB a month when five people each record an hour a day; one person alone, about 1.7 GB.

## 4. The file and its seal

**One file that can go anywhere.** An uncompressed zip (audio is already compressed, and sealed
bytes do not compress) of:

- `header`, in the clear: the format version, the organization ids (UUIDs, no names), the
  server key's id and the two wraps of the data key.
- `index`, sealed: who saved the backup, and each piece with its kind, size and hash.
- the pieces, sealed: batches, and each recording or other file.

A file over 2 GB is split into parts (`… part 1 of 3`), because FAT32 sticks take at most 4 GB
a file and messaging apps about 2 GB. Each part restores what it holds, and a restore asks for
the parts still missing. The Android folder (section 5) holds the same pieces without the zip.

**The seal.** A random 256-bit data key seals every piece with AES-256-GCM, in chunks whose
number and piece are bound into each, so pieces cannot be reordered, swapped or cut short
unnoticed. Audio needs native code, since JavaScript AES is too slow for gigabytes; phase 0
measures it. The data key is wrapped twice:

- **For the server:** X25519MLKEM768 to the server's backup key, the hybrid nearby sessions use
  (`docs/decisions/2026-12-10-nearby-opens-only-with-x25519mlkem768.md`); a card can sit in a
  drawer for years, so later quantum attacks matter. The private half is a new secret that a
  person applies (decision 51). The public halves ship in the app's public settings with key
  ids, as `EXPO_PUBLIC_NEARBY_CERT_KEYS` does, so the key can rotate; a retired id stays listed
  while backups made under it may exist.
- **For the person:** their password, through a slow, memory-hard derivation (Argon2id or
  scrypt, native, tuned to about a second on the cheapest field phone; phase 0 picks one).
  Decision 168's PBKDF2 at 10,000 rounds is too weak for a file anyone can copy and attack at
  leisure.

**The password.** The phone checks it offline against the person's password wrap (decision 168,
`rememberPassword`), so a mistyped password is caught before the phone writes a backup nobody
can open. Someone with no password wrap (joined by QR or a helper's code, or uses a pattern)
sets one first. Offline, it becomes their password wrap, and when they are next online the app
makes it their account password (answer 4). Phase 2 checks what happens when the account
already has a password the person does not use on this phone.

**Who sees what.**

| Who | What they get |
| --- | --- |
| Someone who finds the card, or is given a copy | The organization ids and the sizes; nothing else without the password |
| Someone who takes the phone | What the phone already shows; the card adds nothing |
| LangQuest's server | Everything, as after a sync |
| Someone with the card and the password | Everything in the backup, but no way to sign in or work as that person, since a backup holds no key |

**Checking.** The sealed index holds every piece's hash. Signed batches are checked as Share
nearby checks them (the chain, the signature, every event's digest), unsigned events by their
piece's hash, and files by their hash (decision 17). A tampered piece is refused alone, and the
refusal names it.

## 5. Saving a backup

Both phones save backups; only Android keeps a folder up to date (answer 5). The web app never
makes one, since a browser forgets everything on sign-out (decision 11).

**Where.** Sync and offline (`docs/decisions/2026-11-18-sync-and-offline-one-screen.md`) gets a
Backup fold. It says when the last backup was saved and what has waited since, as a line, not a
nudge. Under it are **Save a backup**, **Restore from a backup** (section 6.1) and, on Android,
**Keep a backup in a folder**.

**Save a backup:**

1. The person types their password, and the phone checks it offline.
2. They pick where the file goes. On Android: the system save picker (the Storage Access
   Framework's `ACTION_CREATE_DOCUMENT`: SD cards, USB sticks, Downloads) or Share (Quick
   Share, Bluetooth, a messaging app). On an iPhone: the Files save picker (a stick or card
   reader on the port) or the share sheet (AirDrop).
3. The phone writes under a temporary name and renames the file once it is whole, so a card
   pulled out early never holds half a backup that looks whole. The screen shows progress.
4. The screen says what the backup holds in plain words: "12 recordings and 340 changes, from 3
   people · 410 MB".

Neither phone needs a new permission: the system picker grants access to the one file or folder
chosen.

**Keep a backup in a folder (Android).** The person picks a folder once
(`ACTION_OPEN_DOCUMENT_TREE`, kept with `takePersistableUriPermission`) and types their password
once; the phone keeps a key derived from it, device-only in the Keystore. After each session of
work (the app going to the background, or a recording session ending), if something new is
waiting, the phone updates the folder. Pieces are sealed one by one and files named by hash, so
an update writes only new events, new recordings and a new index, and removes what the server
has confirmed. The folder always holds one backup, current to the last session. If the card is
gone or full, Sync and offline says so in its line, with no toast.

**On a disguised phone** the file is named plainly (`backup-20261217.bin`), and automatic saving
stays off unless the person turns it on.

**Diagnostics** stay free of content (decision 39): how many backups and restores, how large,
how long they took, and which failures.

## 6. Restoring a backup

### 6.1 On the person's phone

A backup never signs anyone in. The person first signs in as today, which needs the server
(their password or a helper's code), and downloads their languages while online. Then
**Restore from a backup** works with no internet, on a new phone or the same one after a
reset. The person picks the file, the folder or every part, types their password, sees what the
backup holds, and restores it. The sealed index names who saved it, and a restore refuses
anyone else's.

- Their own events go into the log as `pending` and push when the phone is next online.
- Teammates' events go in as `nearby`, with their files marked as nearby files (decision 226),
  and are delivered as Share nearby's are (decision 236).
- Rejected events stay rejected and shown.

If a language is not on the phone yet, the restore says which. Its work waits in the log and
shows once the language downloads, since the fold does not depend on the order events arrive
in.

A lost or taken old phone is handled where it is today, when the person signs in on the new
one: New password's "A phone of mine was lost or taken" or a helper's lost-phone code revokes
its key (decision 237).

Signing in with no server was left out (answer 6). It needed a spare key per person, a new link
in the certificate chain and rules to revoke it, which would have changed decisions 213, 219,
237 and 243. A new phone usually runs a newer app than one that has been offline for a month,
so it could not have opened the language offline anyway. What this gives up: someone whose
phone is lost far from internet cannot work as themselves until they reach it, and their work
waits safely on the card.

### 6.2 Through the web app

A signed-in member gets **Upload a backup**; its place is decided with the screens.

- **The upload** is resumable and goes in pieces straight to storage (R2 multipart), since
  connections in town drop. Before taking any bytes, the Worker checks that the uploader is a
  live member of the organization named in the header.
- **Opening it** is a server job, not the Worker, whose memory and CPU limits do not fit
  gigabytes (decision 141, `docs/server-jobs.md`). The job holds the server's backup key, which
  never leaves its host. Signed batches are checked as the relay checks them and appended per
  author through `relay_append_events` (decision 236, within decision 237's limits), only into
  languages the uploader may read. Unsigned events go only when the uploader is their author,
  as a push from them: anyone can seal a file for the server, since its key is public, so an
  unsigned event proves nothing about who wrote it (answer 8). Files are stored as the relay
  stores them (`x-named-by`).
- **The result** shows, per author, what was delivered, what the server already had, and what
  was refused and why. Work the uploader cannot deliver is listed as waiting, by language or
  for its author, so they can pass the file on.
- **The file** is deleted once everything in it is delivered, and after 7 days at most, as the
  organization export's is.

### 6.3 Moving to a new phone

There is no special move (answer 7). The new phone signs in and downloads the person's
languages, audio included, as today. If the old phone can reach the server, it sends
everything first, teammates' work included, and no backup is needed. If it cannot, the person
saves a backup on it and restores it on the new phone (6.1). The old phone then signs out as
usual (decisions 60 and 168), or stays, since one person may have two phones.

A move wholly offline was left out. It would need the app installed with no store (impossible
on an iPhone; on Android only from the install file made for joining offline,
`docs/nearby-sync-plan.md` 14.4, fetched beforehand), a sign-in with no server, and the
language's text at the same app version. It could work only on Android with nearby on. Joining
offline already does most of this for a newcomer; an offline move would be a plan of its own
built on it.

## 7. Who gets it

A new feature, `backup`, in `org_features`, granted by staff (`npm run org-feature`) and off for
everyone, as nearby started (decision 220); the phone learns of it from `get_user_state`'s
`orgFeatures`. Backups make no key (answer 8): where nearby is on, the phone already has its
install key (decision 217) and a backup's work is signed; where it is off, the work goes
unsigned. Nothing in Share nearby's code changes.

## 8. Phases

| Phase | What | Needs a phone? |
| --- | --- | --- |
| 0 | The format and the seal in `packages/core`, with test vectors. Property tests: any subset of pieces, in any order, restores to the same state (invariants 2 and 3), and a tampered piece is refused. Measurements on the cheapest field phone: the key derivation and native AES-GCM | Only for the measurements |
| 1 | Server: the `backup` feature and the server's backup key (applied by a person). SQL smokes | No |
| 2 | Save a backup, on both phones: the password check, setting a password, plain naming on a disguised phone, diagnostics | Yes |
| 3 | Keep a backup in a folder (Android) | Yes |
| 4 | Restore on the person's phone: their own events, and teammates' as nearby | Yes |
| 5 | The web app's upload and the server job that opens it: signed work whoever uploads it, unsigned work only from its author | No |

**One merge** (answer 9). As with nearby, the phases are built on one branch and reach main
together, with their decisions. Tests run with nearby on, where a backup's work is signed, and
with nearby off, where it is not.

**The real-phone test before release:** an SD card and a USB-C stick on Android, and a stick on
an iPhone; a backup of over 4 GB onto a FAT32 stick; a card pulled out while a backup is being
written; a restore before the language has downloaded; a restore with no internet on a new
phone signed in once in town; one backup restored twice; and a backup uploaded through the web
app by a teammate after the old phone's key was revoked.

Tests go in the lowest layer that can see each thing (`docs/testing.md`): core property tests,
sync tests with a fake file system, SQL smokes, web UI tests for the screens, and phone flows
for the pickers. Once it is released, a tutorial video ("Keep your work safe with a backup")
follows `docs/tutorial-teaching.md`.

## 9. Decisions this will add or amend

Each is written with the phase that makes it, and all reach main in the one merge.

New:

- Backups are sealed for the server and for the person's password (phase 0).
- A backup holds only unsent work: no language's text and no file the server has (phase 0).
- Backups are off until staff turn them on, and make no key: where nearby is off, their work is
  unsigned (phases 0 and 1).
- An Android phone keeps a backup in a folder the person picks (phase 3).
- A backup never signs anyone in and comes back only on its owner's phone or through the web
  app; there is no special move to a new phone (phase 4).
- The web app delivers signed work for anyone who can open its language, and unsigned work only
  from its author (phase 5).

Amended: 168 (the password wrap checks a backup's password, and people with only a pattern set a
password, offline too) and 236 (the server job appends through the relay's function, by the
same language rule).

No invariant in `PLAN.md` changes; the plan gives invariant 1 one more way to hold. No event
changes shape, no event type is added, and `REDUCER_VERSION` stays the same.

## 10. Store declarations

Expected, to be checked as each phase lands, updating `docs/play-store-declarations.md` and
`docs/app-store-declarations.md` in the same change:

- No new permission or identifier: the system pickers grant access to one file or folder, and
  backups make no key.
- No new data type: a web upload is the same data a sync sends, and a saved file stays on
  storage the person chose.
- The seal uses standard algorithms, like nearby's encryption; check the App Store's export
  compliance answer when phase 2 lands.
