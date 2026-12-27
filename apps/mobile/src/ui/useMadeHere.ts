import { useState } from 'react';

/**
 * What is picked on a page where the thing to pick can also be made (a role,
 * an outline): made from here, it comes back picked (design principle 12).
 * The page names the new item (`making`) before it opens the editor, and only
 * that item is picked: one that a teammate makes in the meantime is another
 * choice, and backing out of the editor changes nothing. `made` says that the
 * pick is the item just made.
 */
export function useMadeHere<K extends string | null>(offered: readonly string[], first: K): {
  picked: string | K; made: boolean; pick: (key: string | K) => void; making: (key: string) => void;
} {
  const [picked, setPicked] = useState<string | K>(first);
  const [named, setNamed] = useState<string | null>(null);
  const made = named !== null && offered.includes(named);
  return {
    picked: made ? named : picked,
    made,
    pick: (key) => { setNamed(null); setPicked(key); },
    making: (key) => { if (made) setPicked(named); setNamed(key); }
  };
}
