# The library seed keeps a published FIA guide when FIA's material no longer covers its verses

Date: 2026-12-03 · By: Carl Sauder · Status: accepted

Reason: the seed builds each language's FIA guide collection (`langquest.fia.<language>`) from what FIA's API
gives, and publishes it as the next version of the collection. On 2026-12-02 FIA's API answered Numbers
5:5–10, 5:11–31 and 20:1–13 with an error in every language ("Cannot return null for non-nullable field
StepRendering.id"), so the material fetched then lacks them. Published as it was, English's next version
would have left out three guides that work today (17 of 18 of their step recordings still load), and taken
them away from every organization that follows FIA's guides with automatic updates. `--compare` stopped the
run on it, but its only answer was to publish without them.

The choice: before building, the seed reads the version of each FIA collection the target publishes now
(`publishedGuidesToKeep` in `scripts/library-seed.ts`), and keeps every published guide whose verses no
passage of FIA's material covers (`scripts/seed-carry.ts`). A kept guide is numbered in English as the rest
and, with `--fia-files`, becomes `study@2` with LangQuest's copies of its files
(docs/decisions/2026-12-02-langquest-keeps-the-files-its-fia-guides-name.md); a file FIA no longer has stays
at FIA's address with `--allow-missing-files`, and `--check-files` does not ask for it again. A published
guide that a passage of FIA's material overlaps is not kept: FIA divided those verses anew, and its own
passage takes their place, so a collection never has two guides over the same verses.

Considered:

- Waiting for FIA to fix its API before re-seeding. The three passages have errored since at least
  2026-12-02, and any later run can meet another; every passage FIA's API fails on would hold up every
  language.
- Publishing without them, as `--compare` allowed. It takes working guides away for a fault on FIA's side.
- Keeping FIA's own JSON for a passage from an earlier fetch (a second `--fia-dir`). Nothing earlier was
  kept on this machine, and the published guide is the copy people already use.

Reverse if: FIA retires a passage on purpose without dividing its verses into others, so a kept guide stays
where FIA wants none (then a passage would need leaving out by name); or FIA's API stops failing on
passages, so nothing is ever kept.
