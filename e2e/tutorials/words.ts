// The app's words in one language, as a film's screen has them: the app's own catalog (apps/mobile/src/i18n) with the
// two that are kept apart from it, backups' and Share nearby's, joined as the web export joins nearby's (mergeWords.cjs).
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

export type Catalog = { [key: string]: string | Catalog };
const { mergeWords } = createRequire(import.meta.url)('../../apps/mobile/scripts/mergeWords.cjs') as { mergeWords: (into: Catalog, from: Catalog) => Catalog };

/** Where the app keeps its words, the app's own first. */
export const WORDS_IN = ['apps/mobile/src/i18n', 'apps/mobile/src/backup/i18n', 'apps/mobile/src/nearby/i18n', 'apps/mobile/src/ownContent/i18n'];

export function appWords(code: string): Catalog {
  const files = WORDS_IN.map((dir) => path.join(dir, `${code}.json`));
  return files.reduce<Catalog>((all, file, i) => (i > 0 && !existsSync(file) ? all : mergeWords(all, JSON.parse(readFileSync(file, 'utf8')) as Catalog)), {});
}
