/**
 * Word that work was saved on this phone, for what follows the work from outside the open language:
 * the copy on the memory card (backup/useCopySoon.ts), mounted above it in App.tsx. The language says
 * it (useTellSavedHere.ts) and does not know who listens, so no feature folder is imported here.
 */
const listeners = new Set<() => void>();

export function onSavedHere(heard: () => void): () => void {
  listeners.add(heard);
  return () => { listeners.delete(heard); };
}

/** Says so as the count of changes waiting goes up, and once now with some waiting, which the last copy may have missed. */
export function tellSaves(status: { get: () => { pending: number }; subscribe: (heard: () => void) => () => void }): () => void {
  let waiting = 0;
  const look = () => {
    const { pending } = status.get();
    if (pending > waiting) for (const heard of [...listeners]) heard();
    waiting = pending;
  };
  look();
  return status.subscribe(look);
}
