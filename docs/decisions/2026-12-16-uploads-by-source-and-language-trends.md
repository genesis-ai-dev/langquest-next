# The Uploads page shows the LangQuest Next app and v2 apart, and each language's trend in a grid instead of lines

Date: 2026-12-16 · By: Caleb Koster · Status: accepted

Reason: Caleb asked whether the Uploads page's "Recorded on the phone" chart
mixed recordings from the LangQuest Next app with LangQuest v2 imports. It
did: the days it was recorded had no split, and by the day it arrived the
app's share was a sliver at the foot of v2's bars (in the 8 weeks to
2026-12-16, 390 app recordings against 198,637 from v2). He also found the
lines "this language sent under half its usual week", one card each (8 on
2026-12-16), took much space and said less than a grid of small line charts
he can sort by the steepest fall or rise. Decided:
- **Two charts, each on its own scale.** Recordings shows the app and v2 as
  two charts, with the same Arrived / Recorded and Days / Weeks switches.
  `diag.ops_uploads()` adds `days[].recordedApp` and `langs[].appDays`
  (migration `20261216053000_ops_uploads_by_source.sql`, read only).
- **A grid of small lines leads the page.** Each language with recordings in
  the last 5 weeks is a tile: its 8 weeks by the day work arrived (v2 and the
  app as two lines), and its last 7 days against its usual week. Most down,
  Most up and Most recordings sort it; languages under 100 recordings in both
  come last; 12 show until Show all.
- **The trend is the week against the usual week, not a fitted slope.** v2
  work arrives in import batches, so a line fitted to 8 weekly counts said
  Koch Rajbanshi rose 30% in the week it sent 94 recordings against a usual
  5,071. The same comparison the lines used puts the same languages first.
- **No lines.** `uploads-language-dropped` and `uploads-language-quiet` are no
  longer raised; their kinds stay in `alertKinds.ts` so older lines still read.
  The Uploads page has no count in the menu and adds none to the Overview.
Amends docs/decisions/2026-12-11-ops-dashboard-uploads-page.md ("A drop is a
person's question").
Reverse if: a language stops and nobody sees it for a week because no line
said so (then raise one line that names all the languages that fell).
