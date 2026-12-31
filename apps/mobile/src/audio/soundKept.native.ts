import { noteExpected } from '../diagnostics/report';
import { keptTable } from '../storage/keptTable';
import { isSoundKey } from './soundKeys';

/**
 * Where this phone keeps what it worked out about recordings' sound
 * (barsStore.ts, loudnessStore.ts): a table in the file ledger's database.
 * They were saved keys until 2026-12-11. One is kept for every recording ever
 * shown, and the saved keys' store holds 6 MB on Android, so in time they
 * would have kept a draft from being saved; an iPhone writes out its whole
 * list of saved keys at each change. The older copies are moved over
 * (storage/keptTable.ts), not thrown away: a phone cannot read a part's bars
 * from its file once it is AAC.
 */
const sounds = keptTable({ table: 'sound_rows', holds: isSoundKey, atOnce: 200, moveFailed: (e) => noteExpected('sound: move', e, 'write') });

export const keptSound = (key: string): Promise<string | null> => sounds.get(key);
export const keepSound = (key: string, text: string): Promise<void> => sounds.keep(key, text);
