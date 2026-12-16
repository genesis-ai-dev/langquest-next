# A Bible Brain Bible's size comes from the Worker before it downloads, and a type's items fold under its total

Date: 2026-12-15 · By: Carl Sauder · Status: accepted

Reason: a download's list says what each type will take, so a person can choose
before anything comes
(`docs/decisions/2026-12-11-reference-material-downloads-by-type-and-each-person-chooses.md`).
LangQuest keeps none of FCBH's content, so a Bible Brain Bible had no size to
show, and its rows said "Size not known yet". FCBH's `/download/{fileset}/{book}`
lists a whole book's files with `filesize_in_bytes` in one call, so the Worker
answers a book's recording sizes from it (`/api/bible/sizes/audio`, kept a week:
FCBH seldom replaces a file) and the list sums the chapters not yet on the phone.
FCBH lists no size for text. The Worker measures the book's first chapter as a
phone keeps it (`/api/bible/sizes/text`), and each chapter counts as that, verse
for verse where the template's numbering gives its verses. A size worked out
rather than listed says "About", not "or more" (Carl, 2026-12-15). The phone keeps
both answers a week, so a list worked out offline still says them
(`apps/mobile/src/study/contentList.ts` `bibleBrainSizesFor`,
`contentListModel.ts` `bibleBrainSizes`, `apps/web/worker/bible.ts`). Only sizes
pass through the Worker, never FCBH's text or links.

A type with several items (Bibles, guides, notes and dictionaries) shows its
total alone in the list, and each item folds under it, a tap away ("Show each
one", `ContentRows.tsx`). A total says what a person decides on. The items are
still there for someone who wants one and not another (Carl, 2026-12-15).

Reverse if: FCBH's `/download` stops listing a book's files with their sizes, or
asking it as a list opens costs too many FCBH calls; or the text estimate is far
from what phones keep, in which case measure each chapter.
