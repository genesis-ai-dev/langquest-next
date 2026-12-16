// A browser fetches Clean up's files on its first use in a tab (decision
// 179): its own code, onnxruntime-web and the model. Fetching one fails with
// no connection; cleaning itself needs none. A failure to fetch carries this
// mark, so the app can tell the two apart (useCleanUp.ts) and keep the
// error's own name for diagnostics.
const marked = new WeakSet<object>();

/** Marks `e` as a failure to fetch one of Clean up's files, and throws it on. */
export function throwNotLoaded(e: unknown): never {
  if (e && typeof e === 'object') marked.add(e);
  throw e;
}

/** Whether `e` came from fetching one of Clean up's files rather than from cleaning. */
export function isNotLoaded(e: unknown): boolean {
  return !!e && typeof e === 'object' && marked.has(e);
}
