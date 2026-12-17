/** A browser has no Back key that reaches a sheet past the keyboard: Escape closes it, as before. keyboardBack.ts is a phone's. */
export function sheetBack(back: () => void): () => void {
  return back;
}
