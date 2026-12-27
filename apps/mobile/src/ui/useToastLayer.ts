import { useEffect, useState, useSyncExternalStore } from 'react';
import { anySheetOpen, openSheet, sheetId, sheetOnTop, shownToast, subscribeToasts, type Shown } from './toastLayer';

/** The toast showing now, for a sheet to draw (toastLayer.ts). */
export function useShownToast(): Shown {
  return useSyncExternalStore(subscribeToasts, shownToast, shownToast);
}

/** Is a sheet open? The screen leaves the toast to it then. */
export function useSheetOpen(): boolean {
  return useSyncExternalStore(subscribeToasts, anySheetOpen, () => false);
}

/** Is this sheet, while visible, the one on top (the newest open)? */
export function useSheetOnTop(visible: boolean): boolean {
  const [id] = useState(sheetId);
  useEffect(() => (visible ? openSheet(id) : undefined), [visible, id]);
  return useSyncExternalStore(subscribeToasts, () => visible && sheetOnTop(id), () => false);
}
