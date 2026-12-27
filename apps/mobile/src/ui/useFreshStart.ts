import { useState } from 'react';

/**
 * Starts a sheet or a pad afresh each time it opens, and only then: `reset`
 * sets the component's own state in the draw that opens it. An effect that
 * also watched what the sheet starts from threw away what a person had typed
 * when a teammate's change arrived. `opening` is whether the sheet shows, or
 * what it opens for when it goes from one thing to the next.
 */
export function useFreshStart(opening: boolean | string | number, reset: () => void): void {
  const [was, setWas] = useState<boolean | string | number>(false);
  if (was === opening) return;
  setWas(opening);
  if (opening !== false) reset();
}
