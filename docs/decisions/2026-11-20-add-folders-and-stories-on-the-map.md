# Folders, stories and books are changed on the map, and each change is for the open language only

Date: 2026-11-20 · By: Caleb Koster · Status: accepted

Reason: people could not add or rename folders and stories where they
translate. They had to leave for Manage › Content Templates, which most of
them cannot open (LAN-239, the walk-through on pull request 383). Caleb chose
(2026-11-20) to put the buttons on the map, and to change only the open
language's template: the language gets its own copy on its first change,
and other languages keep the template they had. Rejected: changing the
shared template for every language that uses it (a team's folder would
appear in another team's map), and asking each time (one more question for
a choice that is almost always "this language").
- **Who.** Only someone who may edit templates sees the buttons
  (`mayWriteLibrary(…, 'template')`, as for dividing a book from the map).
- **This language only.** The change is published as dividing a book from
  the map publishes one for the languages chosen (decision 74), with only
  the open language chosen (`useMapTemplateEdit.ts`, `publishChange`). The
  first change copies the template for this language ("Village stories
  (Tessa)"), keeping its part ids, even when no other language uses it, so
  the library's template stays as it was for the next language that picks
  it. Later changes are new versions of that copy (`ownCopy`: this
  organization's, named for this language alone). A Bible book the template
  has but the language does not cover only widens the language's `books`.
- **A rename reaches the language.** A unit's label comes from its first
  `v1.UnitAdded` (earliest wins, decision 36), so a later version could add
  parts but never rename one. `v1.UnitRenamed { unitId, label }`, a register
  per unit (manage_templates), carries the new name; the selector appends it
  for an outline part whose title changed, so a rename in the template
  editor now reaches languages too. Older app builds keep the old name until
  they update.
- **An empty folder is a folder.** An outline node with `children`, even
  none, becomes a `folder` unit, which is never a passage, so a folder just
  made shows on the map, empty, ready for its first story.
Reverse if: teams want a change on one language's map to reach the other
languages that share its template; then offer the choice decision 74's
dividing a book already asks.

Amended (2026-12-26, Caleb Koster): the map also moves and removes, and its
buttons say the team's own words. Caleb asked how people tell a "story" from
a "book" or something else, and settled that the word is the template's level
name, changed in the template's settings and not from the map; the first
level names a folder and the last what is recorded. A place, like a label,
came only from the first `v1.UnitAdded`, so a part moved in a template never
moved in a language: `v1.UnitPlaced { unitId, parentUnitId, order }`, a
register per unit (manage_templates), carries it, and the selector appends
it only for an outline whose parts do not already sit in the version's
order, so adding a lesson writes no more than before. Moves and removals are
made on a page of their own and saved as one version, since each version is a
document every phone downloads. Removing hides (`v1.UnitHidden`), as it
always did.
