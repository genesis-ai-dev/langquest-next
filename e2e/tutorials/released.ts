// The features some videos are about that people do not all have yet: staff turn each on for one organization at a time
// (`npm run org-feature -- grant`). A video of a screen its viewers cannot find teaches nothing, so a script about one of
// these waits (all.ts WAITING): it can be walked and filmed by hand, and a pull request that changes its screens walks it,
// but the nightly neither films nor publishes it, and no other video names it.
//
// When every organization has a feature, turn it to true here, run `npx tsx e2e/tutorials/screen-videos.ts --write`, and
// the nightly translates, films and publishes its videos (docs/tutorial-videos.md, Videos that wait for a feature).
export const RELEASED = {
  /** Save a backup, keep one on the memory card, restore, and upload one (docs/backups.md). */
  backup: false,
  /** Share nearby between teammates (docs/nearby-sync-plan.md). */
  nearby: false,
  /** Give the app and Let someone in, on Android phones (docs/nearby-sync-plan.md 14). */
  nearby_join: false
} satisfies Record<string, boolean>;

export type WaitedFor = keyof typeof RELEASED;
