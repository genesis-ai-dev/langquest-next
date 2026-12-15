# Every issue card says whether its cause is proven, and proves it with numbers

Date: 2026-12-14 · By: Caleb Koster · Status: partly superseded by 2026-12-15-a-cause-is-proven-only-with-its-proof

Reason: on 2026-12-14 Caleb read the card of LAN-380 (the Notifications
switch on Me goes back to off on Android) and found no sign that anyone had
confirmed the issue or found its cause: "the root cause of any issue needs to
be determined by the agentic team(s). If it cannot be determined, it needs to
explain why, or what I need to do to enable the agents to have the tools they
need". He also asked how the card's proposal would help, and said the card was
cut off and too long.

The rule was there (`docs/decisions/2026-11-21-the-issue-manager-proves-the-cause-or-carries-out-a-plan.md`,
`docs/decisions/2026-11-22-an-issue-card-never-ends-at-no-fix.md`), and the
issue manager had kept it: ten minutes after the watch filed LAN-380, the
manager proved the cause (the Android app has no Google push project). The
card did not show it:

- The card showed the watch's first lines, written before anyone read the
  code, under "Known", and the watch's first idea of a fix under Claude's
  choice. The proven cause stood behind Details, under "What Claude did".
- The manager's card (`docs/decisions/2026-12-04-the-issue-manager-writes-the-card.md`)
  came eight hours after this issue's run, and older records never got one.
- The watch wrote a fact it had not read: "All hits are on one update". The
  failures were on 6 updates.
- The manager's choice was 111 words and was cut at 600 characters, in the
  middle of option 3.
- The manager checked the step that failed and not the person's goal: no
  alert had ever reached any phone, also on the iPhone.

Caleb approved a card that keeps nine rules, now in `docs/card-words.md`
("Find, prove and explain the cause"): say the state of the cause; prove it
with numbers; when it is not proven, say what is missing and what Claude does
next or needs; only facts the run read, with test robots counted apart; say
what the part does; follow the whole path and say what else is in the way
("Also found"); a short choice; a face of at most 150 words, never cut; the
proven cause replaces the first guess.

Decision:

- The dashboard (`apps/admin/src/pageIssues.ts`, `causeOf`) names the Cause
  line by its state from the manager's verdict: "Cause · proven", "Cause · not
  proven yet" (the watch's line then reads as "What the records show") or
  "Cause · no bug found", and puts the state on the card's top line. A record
  from before cards shows its own cause line. The watch's first idea of a fix
  leaves the face once Claude has a choice or a card of its own.
- The manager's card has a line `also` ("Also found"). `card-words.mjs`
  (`causeProblems`) refuses a verdict past `unconfirmed` with no card, a
  cause with no number in it, and a face over 150 words; the choice (`why`)
  is held to 70 words. A cut ends at a whole sentence.
- The skills of the watch, the issue manager, the research team and Ask
  Claude carry the rules.
- LAN-380's card gets the words Caleb approved
  (`supabase/migrations/20261214233000_lan_380_card.sql`).

Consequences: a reader sees on every card whether the cause is known, what
proves it, and what else blocks the person, before any choice. A manager that
skips the card or the proof is sent back by `card-words.mjs` in its own run.
The count of people still includes the store review account; the card's
words name it apart until the watch counts it apart.

Reverse if: a card shows a cause that later proves wrong more than once,
because the state came from the verdict alone; then the state needs a proof
of its own (a test, a read) that the dashboard can check.

Amended (2026-12-15, Caleb Koster): the "Reverse if" came true on LAN-322,
where the card said "Cause · proven" from the verdict `review` while the
cause was not proven. The state now comes from the manager's own proof of
the cause, not from its verdict:
`docs/decisions/2026-12-15-a-cause-is-proven-only-with-its-proof.md`.
The other rules of this decision stay.
