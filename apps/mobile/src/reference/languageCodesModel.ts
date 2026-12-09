// Codes that name one language for a reader (decision 84). It imports
// nothing, so the library's own models can use it without a cycle. Pure,
// so it is tested.

/**
 * Codes a reader takes for one language: a macrolanguage and the language
 * most people mean by it (FIA writes Swahili `swa`, Bible Brain `swh`).
 */
const SAME: readonly (readonly string[])[] = [
  ['swa', 'swh'], ['arb', 'ara'], ['npi', 'nep'], ['cmn', 'zho'], ['fas', 'pes'], ['msa', 'zsm'], ['tgl', 'fil']
];

/** Every code a reader takes for this language: the code itself first, then the others it is taken for. */
export function sameCodes(code: string): string[] {
  const c = code.toLowerCase();
  return [c, ...(SAME.find((g) => g.includes(c)) ?? []).filter((x) => x !== c)];
}

/**
 * ISO 639-3 codes to ask Bible Brain about, each once, in the order given, so
 * the languages a page lists first are answered first (LAN-382: sorted by
 * code, English waited behind every code before it).
 */
export function askOrder(codes: readonly string[]): string[] {
  return [...new Set(codes.map((c) => c.toLowerCase()).filter((c) => /^[a-z]{3}$/.test(c)))];
}

/** Do two codes name the same language for a reader? */
export function sameLanguage(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const x = a.toLowerCase(), y = b.toLowerCase();
  return x === y || SAME.some((g) => g.includes(x) && g.includes(y));
}
