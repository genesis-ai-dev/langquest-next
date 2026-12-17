# A language's file plan and default offline scopes are kept between changes and patched from the change log

Date: 2026-12-16 · By: Carl Sauder · Status: accepted

Reason: the fleet's large runs spent 83 to 85 per cent of their time on
file work (`docs/fleet-simulation.md`, What it found). The passages asked
of a person were cut first: they now come from that person's requests.
What was left was the rest of a work list. After every change, the
download and upload workers rebuilt the language's file plan: every file
every record names, in order, each passage's files, and the parts set
aside. They also rebuilt each person's worked-in passages. Both walked the
whole language: 11.7 ms a list at 10,000 passages on a Mac, several times
that on a slow phone, after each sync of a busy language.

Now, for a state the fold applies events to, `blobs.ts` keeps the plan and
each person's default scope, and patches them as the passage views are
patched (`docs/decisions/0120-passage-views-are-patched-per-published.md`).
Beside `touchedBy`, the reducer records what each event may change in the
files (`filesTouchedBy`, `packages/core/src/changes.ts`). That is one of: a
record that names files, added under a new id; a take composed or archived;
or a file whose verdict or format may have been set. A new record's files
are appended to their kind of record, in the order a full build walks the
kinds, so lists keep the order they had (`FilePlan.order` numbers files by
kind). The answers of `forScope` are patched with the plan, and an answer
the plan stopped keeping is worked out again. The plan is built again from
nothing after:

- any event whose type was not checked against it (the default for new
  types);
- a record under an id the state already held;
- a file a full build would now give to an earlier kind;
- the compose of a take that a file's passage was read from;
- a take that plays a part a cleaned sound replaces;
- cleaned parts, materials, key terms, links, units, the template, the flow
  or a redaction.

`defaultOfflineScope` returns the same read-only Set while the scope holds,
and the session keeps its own Set while neither that scope nor the
passages kept by choice change, so `forScope` answers from what it already
worked out. The record indexes now copy only the maps a change edits.

`packages/core/test/keptFilePlan.test.ts` holds a patched plan and scope
equal to ones built from nothing, after every event of the fixtures and of
the hard cases in any order. Breaking each patch rule makes it fail.

One work list after one event now takes 0.024, 0.042, 0.11 and 0.51 ms at
300, 1,000, 3,000 and 10,000 passages, against 0.21, 0.67, 2.6 and 11.7 ms.
In `normalDay` at 3,000 passages for two days, work lists take 3.8 s of CPU
instead of 21.6, and the run 34 s instead of 78, with every count the same.

Turned down:

- Keeping the plan on disk: it is a cache of the fold, never a queue
  (`docs/blobs.md` rule 1).
- Ordering files by the log's clocks instead of by kind: patching would be
  simpler, but every list would change order.
- Persistent maps for the record indexes. What is left, about 0.5 ms at
  10,000 passages, is their copy per change, which decision 120 chose so
  that a view a screen holds never changes under it.

Reverse if: a patched plan is found to differ from one built from nothing,
and keeping `filesTouchedBy` in step costs more than the rebuild it saves;
or the plan comes to read state the file touch does not follow (a
passage's files read from its unit's fields, say).
