// In a browser the other languages' catalogs are files beside the page
// (/i18n/<code>.json: copied there by scripts/export-web.mjs, served by
// Metro in development), fetched when someone picks one, so the JavaScript
// every visit downloads carries English only (the web budget, decisions.md 58).
import type { UiLanguage } from './languages';

/** Changes with the words and not with each build, so a browser keeps a catalog until it changes (scripts/export-web.mjs); '' in development. */
const WORDS_ID: string = process.env.EXPO_PUBLIC_WORDS_ID ?? '';

export function loadCatalog(_code: Exclude<UiLanguage, 'en'>): object | null {
  return null;
}

export async function loadCatalogAsync(code: Exclude<UiLanguage, 'en'>): Promise<object> {
  const res = await fetch(`/i18n/${code}.json${WORDS_ID ? `?v=${encodeURIComponent(WORDS_ID)}` : ''}`);
  if (!res.ok) throw new Error(`catalog ${code}: ${res.status}`);
  return (await res.json()) as object;
}
