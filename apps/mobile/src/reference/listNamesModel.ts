// Names from the language list (docs/languoids.md) for the codes the app
// cannot name itself (docs/decisions/2026-12-09-a-language-without-a-name-takes-the-language-lists.md).
// The shared library has Bibles in about 1,000 languages; the app
// names some 45, and phones' Hermes names none of the rest, so they showed
// as "RMY", "CAK". `languageLabel` asks here before falling back to the code,
// and notes each code it could not name; `useListNames` reads those from the
// language list and keeps them on the phone. It imports nothing, so
// reference/languages.ts can use it. Pure but for its one store, so it is tested.

/** A row of the language list's codes, with its languoid's name and level. */
export interface NameRow {
  unique_identifier: string;
  languoid: { name: string | null; level: string; active: boolean } | { name: string | null; level: string; active: boolean }[] | null;
}

const names = new Map<string, string>();
const wanted = new Set<string>();
const asked = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;
let onWant: (() => void) | null = null;

/**
 * A code worth asking the list for: three letters, a glottocode, or a code LangQuest gave a language it added to the
 * list ("x-rasuwa-tamang": a pending language someone asked for, PR 980).
 */
const askable = (code: string) =>
  /^[a-z]{3}$/.test(code) || /^[a-z]{4}\d{4}$/.test(code) || /^x-[a-z0-9-]{2,60}$/.test(code);

/** The language list's name for a code, if this phone has it; else the code is noted to be asked for. */
export function listName(code: string): string | null {
  const c = code.toLowerCase();
  const had = names.get(c);
  if (had) return had;
  if (askable(c) && !wanted.has(c)) {
    wanted.add(c);
    onWant?.();
  }
  return null;
}

/** The language list's name for a code if this phone keeps it, without asking for it (for search names, not shown). */
export function keptListName(code: string): string | null {
  return names.get(code.toLowerCase()) ?? null;
}

/** The codes noted and not yet asked for, which are then counted as asked. */
export function takeWanted(): string[] {
  const out = [...wanted].filter((c) => !names.has(c) && !asked.has(c));
  for (const c of out) asked.add(c);
  return out;
}
/** A code asked for whose answer did not come (offline) may be asked again. */
export function forgetAsked(codes: readonly string[]): void {
  for (const c of codes) { asked.delete(c); wanted.add(c); }
}

/** Add names, and tell the screens that show them. */
export function addListNames(found: Readonly<Record<string, string>>): void {
  let changed = false;
  for (const [code, name] of Object.entries(found)) {
    const c = code.toLowerCase();
    if (name && names.get(c) !== name) { names.set(c, name); changed = true; }
  }
  if (!changed) return;
  version++;
  for (const l of listeners) l();
}

/** Every name this phone has, to keep. */
export function allListNames(): Record<string, string> {
  return Object.fromEntries(names);
}

/** Called when a new code is noted (once, by useListNames). */
export function whenWanted(fn: () => void): void {
  onWant = fn;
}

export function subscribeListNames(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export const listNamesVersion = () => version;

/**
 * Each code's name from the rows read for it: a language's before a
 * dialect's, never a family's ("nep" is a family in Glottolog).
 */
export function namesFromRows(rows: readonly NameRow[]): Record<string, string> {
  const best = new Map<string, { name: string; rank: number }>();
  for (const r of rows) {
    const l = Array.isArray(r.languoid) ? r.languoid[0] : r.languoid;
    if (!l?.active || !l.name || (l.level !== 'language' && l.level !== 'dialect')) continue;
    const code = r.unique_identifier.toLowerCase();
    const rank = l.level === 'language' ? 0 : 1;
    const had = best.get(code);
    if (!had || rank < had.rank) best.set(code, { name: l.name, rank });
  }
  return Object.fromEntries([...best].map(([code, b]) => [code, b.name]));
}
