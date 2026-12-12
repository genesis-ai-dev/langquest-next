import AsyncStorage from '@react-native-async-storage/async-storage';
import { noteExpected } from '../diagnostics/report';
import { fileLedgerDriver } from '../storage/store';
import { isSoundKey } from './soundKeys';
import { SqliteSoundRows } from './soundRows';

/**
 * Where this phone keeps what it worked out about recordings' sound
 * (barsStore.ts, loudnessStore.ts): a table in the file ledger's database.
 * They were saved keys until 2026-12-11. One is kept for every recording ever
 * shown, and the saved keys' store holds 6 MB on Android, so in time they
 * would have kept a draft from being saved; an iPhone writes out its whole
 * list of saved keys at each change. The older copies are moved over a
 * moment after the first is asked for, a few at a time, and not thrown away:
 * a phone cannot read a part's bars from its file once it is AAC.
 */
const MOVE_AFTER_MS = 5000;
const MOVE_AT_ONCE = 200;
const MOVE_REST_MS = 100;

let rows: Promise<SqliteSoundRows> | undefined;
/** The older copies are all here: a sound not here is not kept at all. */
let moved = false;

function open(): Promise<SqliteSoundRows> {
  rows ??= fileLedgerDriver().then((driver) => SqliteSoundRows.open(driver)).then((r) => {
    setTimeout(() => { void move(r).catch((e: unknown) => noteExpected('sound: move', e, 'write')); }, MOVE_AFTER_MS);
    return r;
  }).catch((error: unknown) => { rows = undefined; throw error; });
  return rows;
}

async function move(to: SqliteSoundRows): Promise<void> {
  if (!(await to.allMoved())) {
    const keys = (await AsyncStorage.getAllKeys()).filter(isSoundKey);
    for (let i = 0; i < keys.length; i += MOVE_AT_ONCE) {
      const part = keys.slice(i, i + MOVE_AT_ONCE);
      const had = await AsyncStorage.multiGet(part);
      await to.moveIn(had.flatMap(([key, text]) => (text === null ? [] : [[key, text] as const])));
      await AsyncStorage.multiRemove(part);
      await new Promise<void>((resolve) => setTimeout(resolve, MOVE_REST_MS));
    }
    await to.noteAllMoved();
  }
  moved = true;
}

export async function keptSound(key: string): Promise<string | null> {
  const here = await (await open()).get(key);
  return here ?? (moved ? null : AsyncStorage.getItem(key));
}

export async function keepSound(key: string, text: string): Promise<void> {
  await (await open()).keep(key, text);
}
