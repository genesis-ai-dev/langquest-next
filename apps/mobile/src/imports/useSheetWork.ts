import { useState } from 'react';

/** What an import sheet does around each action: its button is busy while it runs, and the last problem goes as it starts. */
export function useSheetWork(): { busy: boolean; problem: string | null; setProblem: (problem: string | null) => void; work: (action: () => Promise<void>) => Promise<void> } {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  async function work(action: () => Promise<void>) {
    setBusy(true);
    setProblem(null);
    try { await action(); } finally { setBusy(false); }
  }
  return { busy, problem, setProblem, work };
}
