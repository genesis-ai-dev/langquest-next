# A simulated phone shows a fix for phones before a person sees its card

Date: 2026-12-31 · By: Caleb Koster · Status: accepted

Reason: cards ended with "nobody tried it on a phone", and asked Caleb Koster to
do it. He has no real iPhone, and a phone that runs on his own computer takes
that computer from him. The fix team could already run the phone tests on
GitHub with its change, but nothing asked it to. He said yes to this on the page
"How repairs reach you": a simulated phone on GitHub shows the repair first, and
then the card comes to him with the picture.

- **Code says which fixes need it**: a phone's own files, native code, and what
  records, plays, keeps, backs up, shares between phones, alerts and updates
  (`PHONE_ONLY` in `scripts/phone-change.mjs`). The issue manager can add any
  other fix (`onPhone`), and cannot take one of these out.
- **It must be this very change.** The phone helper, which runs as root, keeps
  what each check ran and gave, with a digest of the app's code. The gate counts
  only a check that passed with the code as it is in the pull request
  (`scripts/phone-seen.mjs`). Tests and documents may change after it.
- **The card gets two pictures**: the same screen before the fix and with it.
- **Before anything else.** Without it the fix goes back to Claude, up to its
  three tries, also when a person must say yes to it anyway.
- **An honest no.** A simulated phone has no microphone that hears a voice, no
  second phone and no calls. The manager then writes what it lacks (`noPhone`),
  and the fix waits for a person, also when it holds no choice.
- **An almost full phone** can be made on Android (`--room`), since a full phone
  is what stops translators most. An iPhone simulator uses the storage of the
  Mac it runs on.

A check takes 40 to 70 minutes on GitHub's own machines, which cost nothing for
a public repository. The source files of the app's own native modules may go
into it now; what builds them may not. A run with a change saves no cache that
a later run reads.

Reverse if: the phone tests fail so often for reasons of their own that good
fixes wait for them.
