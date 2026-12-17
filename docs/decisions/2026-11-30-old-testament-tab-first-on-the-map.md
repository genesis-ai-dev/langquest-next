# The map lists the Old Testament before the New Testament

Date: 2026-11-30 · By: Caleb Koster · Status: accepted

Reason: the partner demo's Map put the New Testament pill first, and the map
opened on it. A whole-Bible language then showed the New Testament on the
left of the Old Testament, against the order of every printed Bible. Caleb
asked for the Old Testament first. `mapShelf` in
`apps/mobile/src/map/mapModel.ts` now lists `['ot', 'nt']`, and the map
opens on the first testament that is there, so a whole-Bible language opens
on the Old Testament (a filter still opens where the matches are). The order
is logical, not left or right: the pills are a row, and a row follows the
reading direction, so a right-to-left app language (Arabic) shows the Old
Testament on the right. A language with only one testament shows no pills, so
nothing changes for it.

Reverse if: translators of whole-Bible languages say they start in the New
Testament and the extra tap to reach it costs them time; then keep the order
and open on the testament the "Next" card points at.
