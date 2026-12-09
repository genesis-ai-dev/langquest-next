# Each person sees the helps and Bibles in their own languages first

Date: 2026-12-04 · By: Caleb Koster · Status: accepted

Reason: a partner reported from the field that several people who review
the same passage, in the same language and the same check, can read
different languages, so each needs the reference material in a language
they know (Caleb, 2026-12-04). A language can already have reference
material in several languages (decisions 84 and 130), and a check can carry
helps in several languages (decision 91); until now every reviewer saw the
same list, in the same order, and Background opened on the Bible the
translator used, whatever its language.

Caleb chose (2026-12-04) the smallest change that does this:

- **Each person says which languages they know.** Me → Languages I know:
  the chosen languages are a list, each with × to take it off; the others
  are pills with + (the app's language, English, the organization's
  languages and the team's reference languages), and "Another language"
  finds any other in the language list, as in decision 84's picker. A
  language is in one place only, so a colour never has to say what is
  chosen (Caleb, 2026-12-07). Each tap is kept at once. With none chosen,
  the app's language stands in, and the last language in the list has no ×.
- **Sort, never hide.** In a review, the check's helps and the Bibles in
  Background are split in two: those in a language the person knows (and
  those that name no language) first, then the rest under "Other
  languages", one tap away. When nothing is in the person's languages,
  everything shows as before. Background opens on the translator's Bible
  only when the reviewer knows its language; otherwise on the first Bible
  in a language they know (`knownModel.ts`).
- **No new assignment.** Nothing is sent to one person only, a check gets
  no new setting, and the admin still chooses the material. Each phone
  sorts for the person using it, from what it already holds, so it works
  offline.
- **The list is the person's own.** It is kept on the phone
  (`languages-known:<actor>`) and sent to the person's stream as
  `v1.LanguagesKnownSet` through the account outbox
  (`record_user_event`, migration 20261208043000). `get_user_state` gives
  the latest back as `languagesKnown`, and a phone that has kept no list
  takes it, so a new phone brings the choice back. This is the first person
  setting that changes: each change is kept and the latest wins, and the
  same list again is answered as done, with at most 1000 changes an account
  (decision 169 kept the other person events once each).

Not done now, and the next steps if partners ask: a coordinator sets a
member's languages for them (that needs the list where others can read it,
on the organization stream); a check shows a mark when none of its people
reads a help it carries; the translator's own Bible list (My Bibles) and
the study guide's language follow the same list.

Reverse if: reviewers say they miss material that waits under Other
languages; then show every help again in one list, with each one's
language beside its name.

Amended (2026-12-08, Caleb Koster): the study guide's language now follows
the list. An admin can tick several languages for a guide set (FIA), and
each phone shows the guide in the first language its person knows, else
the team's, with a mark when the person's language has no guide for the
passage (decision 84, amended the same day).
