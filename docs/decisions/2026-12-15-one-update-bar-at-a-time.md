# One bar about updates at a time, and the first start of a new store version waits for the newest update

Date: 2026-12-15 · By: Caleb Koster · Status: accepted

Reason: a phone with both a newer store version (decision 154,
`AppVersionPrompt.tsx`) and an over-the-air update ready
(`UpdateBanner.tsx`) showed two bars, one above the other. Caleb said
(2026-12-15) that people may find two bars confusing, and that the store
version is the one to offer. So while the "new version available" bar shows,
the over-the-air line waits under it (`showsUpdateLine` in
`appVersionModel.ts`). Once the person closes that bar, the line shows again,
because a person who cannot install the store version yet may still need the
over-the-air update. The bars with no close button (`due`, `grace`, and the
bar after "Keep working") leave the line beside them: hiding it there would
leave a person who cannot install with no way to get the update. The line's
looks for an update, and its counts of failures, go on while it waits.

Caleb also asked that a phone updated from the store not ask for a second tap
to get the over-the-air update made for its new version. Decision 153's wait
did this only after install: its mark survived a store update, so the first
start of a new store version opened on its built-in code, and the line then
asked for a restart. Now the mark names the store version and build number
that looked (`lookedOnThisBuild`, `storeBuildOf` in `firstLaunchModel.ts`),
so the first start of each new store version waits up to 5 seconds as well,
and restarts into the update when it arrives in time. A mark from before
holds a time, so the first store version with this code waits once too. The
code is in the store version's built-in code, so it starts with the first
store version built after this change.

Reverse if: people close the store bar and then miss the store version for
long, so it should come back (then show it again after some days); or the
wait at the first start of a store version times out often enough that it
only delays people.

Amended (2026-12-15, Caleb Koster): no store bar has a close button now. Caleb chose (2026-12-15) that "New version available" loses its × too, so the store bar stays until the person updates from the store, and the over-the-air line shows only while no store bar shows (`showsUpdateLine` is true only for `none`). A person who cannot install the store version gets no over-the-air update while the store bar shows; Caleb accepted this. A version closed before this change ('app-versions:dismissed') is no longer read, so its bar comes back.
