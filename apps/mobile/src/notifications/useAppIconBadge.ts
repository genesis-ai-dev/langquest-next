/**
 * The bell's number on the app icon: an iPhone's (useAppIconBadge.ios.ts).
 * An Android phone shows its own mark for the alerts it holds, and a browser
 * has no icon, so here it does nothing
 * (docs/decisions/2026-12-16-the-app-icon-shows-the-bells-number.md).
 */
export function useAppIconBadge(_count: number): void {
  // Nothing to do.
}
