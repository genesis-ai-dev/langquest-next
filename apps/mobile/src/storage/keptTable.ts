import AsyncStorage from '@react-native-async-storage/async-storage';
import { fileLedgerDriver } from './store';
import { SqliteTextRows } from './textRows';

const MOVE_AFTER_MS = 5000;
const MOVE_REST_MS = 100;

export interface KeptTable {
  get(key: string): Promise<string | null>;
  keep(key: string, text: string): Promise<void>;
  /** Every key kept, those still waiting to be moved too. */
  keys(): Promise<string[]>;
}

/**
 * A table of text by key that was among the saved keys before. The older
 * copies (the saved keys that `holds` names) are moved over a moment after
 * the table is first asked for, `atOnce` at a time, and not thrown away: a
 * phone offline cannot get them again. Until then they are found where they
 * are. A move that stops goes on when the app next starts. Phones only: a
 * browser's SQLite holds no third database (storage/store.ts).
 */
export function keptTable({ table, holds, atOnce, moveFailed }: {
  table: string; holds: (key: string) => boolean; atOnce: number; moveFailed: (e: unknown) => void;
}): KeptTable {
  let rows: Promise<SqliteTextRows> | undefined;
  /** The older copies are all here: a key not here is not kept at all. */
  let moved = false;

  function open(): Promise<SqliteTextRows> {
    rows ??= fileLedgerDriver().then((driver) => SqliteTextRows.open(driver, table)).then((r) => {
      setTimeout(() => { void move(r).catch(moveFailed); }, MOVE_AFTER_MS);
      return r;
    }).catch((error: unknown) => { rows = undefined; throw error; });
    return rows;
  }

  async function move(to: SqliteTextRows): Promise<void> {
    if (!(await to.allMoved())) {
      const keys = (await AsyncStorage.getAllKeys()).filter(holds);
      for (let i = 0; i < keys.length; i += atOnce) {
        const part = keys.slice(i, i + atOnce);
        const had = await AsyncStorage.multiGet(part);
        await to.moveIn(had.flatMap(([key, text]) => (text === null ? [] : [[key, text] as const])));
        await AsyncStorage.multiRemove(part);
        await new Promise<void>((resolve) => setTimeout(resolve, MOVE_REST_MS));
      }
      await to.noteAllMoved();
    }
    moved = true;
  }

  return {
    async get(key) {
      const r = await open();
      const here = await r.get(key);
      if (here !== null || moved) return here;
      // One moved between the two looks is in the table by now.
      return (await AsyncStorage.getItem(key)) ?? r.get(key);
    },
    async keep(key, text) {
      await (await open()).keep(key, text);
    },
    async keys() {
      const r = await open();
      // The saved keys first: one moved meanwhile is then in the table's list.
      const waiting = moved ? [] : (await AsyncStorage.getAllKeys()).filter(holds);
      return [...new Set([...waiting, ...(await r.keys())])];
    }
  };
}
