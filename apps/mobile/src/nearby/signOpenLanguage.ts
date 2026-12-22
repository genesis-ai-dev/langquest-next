/**
 * Signs what is still unsigned in the language open now, before a backup is written (docs/backups.md,
 * decision 236), so a teammate's phone or the web app can deliver it as its author's. Signing is
 * the open language's own work (`SyncClient.signUnsigned`), and the kept folder's update runs above any
 * language, so the open one says here how to sign it (useSignsOpenLanguage.native.ts). With none open, or
 * where nearby is off, the work goes unsigned, and its author delivers it.
 */
let signOpen: (() => Promise<unknown>) | null = null;

export async function signOpenLanguage(): Promise<void> {
  await signOpen?.();
}

/** Says how the open language signs; answers what takes it back, unless another has said since. */
export function setSignOpenLanguage(sign: () => Promise<unknown>): () => void {
  signOpen = sign;
  return () => { if (signOpen === sign) signOpen = null; };
}
