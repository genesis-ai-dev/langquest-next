import { noteExpected } from '../diagnostics/report';
import { keptTable } from '../storage/keptTable';
import { CACHE_PREFIX } from './bibleBrain';

/**
 * Where this phone keeps Bible Brain's answers (store.ts): a table in the
 * file ledger's database. They were saved keys until 2026-12-27. A chapter is
 * 6 KB in English and 15 KB in Hindi, none is removed, and the saved keys'
 * store holds 6 MB on Android: the New Testaments of two Hindi Bibles filled
 * it, and no draft could be saved after that. The older copies are moved over
 * a few at a time, as each is a whole chapter (storage/keptTable.ts).
 */
export const answersKept = keptTable({
  table: 'bible_answers', holds: (key) => key.startsWith(CACHE_PREFIX), atOnce: 20, moveFailed: (e) => noteExpected('bible answers: move', e, 'write')
});
