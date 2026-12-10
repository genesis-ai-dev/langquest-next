// What a shared words' language is called (docs/decisions/2026-12-03-shared-words-in-any-language.md).
// The app names the languages it knows in the language showing. Any other
// one, picked from the language list or typed in, goes by the name the
// organization gave it (`v1.OrgKeyTermLanguageNamed`). Until a word in it is
// saved, this phone keeps the name it was picked or typed with, here.
import { sharedLanguageName, type OrgState } from '@langquest-next/core';
import { appLanguageName, languageLabel } from '../reference/languages';

const found = new Map<string, string>();

/** Keep the name a language was picked or typed with, when the app has no name of its own for it. */
export function rememberLanguageName(code: string, name: string): void {
  const n = name.trim();
  if (n && !appLanguageName(code)) found.set(code, n);
}

/** What people read for a shared words' language: the app's name, the organization's, the one picked here, else the code. */
export function sharedLanguageLabel(org: OrgState | null | undefined, code: string): string {
  if (!code) return '';
  return appLanguageName(code) ?? sharedLanguageName(org?.sharedKeyTerms, code) ?? found.get(code) ?? languageLabel(code);
}

/** The name to write with a new word in `code`: the one picked here, when neither the app nor the organization names it. */
export function languageNameToWrite(org: OrgState | null | undefined, code: string): string | null {
  if (appLanguageName(code) || sharedLanguageName(org?.sharedKeyTerms, code)) return null;
  return found.get(code) ?? null;
}
