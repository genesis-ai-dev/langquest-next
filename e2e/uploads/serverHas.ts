// What the local server holds of a pile of recordings, asked of its event log: the truth an upload
// test ends on, whatever the phone says.
import { createClient } from '@supabase/supabase-js';
import { localServer, type UiWorld } from '../ui/fixture';

const PAGE = 1000;

export interface ServerHas {
  /** Recordings and confirmed files of the language since `serverHas` was called: cheap, for the progress. */
  count(): Promise<{ recordings: number; files: number }>;
  /** Asked for each recording by name: files never confirmed, and files confirmed more than once. */
  check(hashes: readonly string[]): Promise<{ missing: number; twice: number }>;
}

export async function serverHas(world: UiWorld): Promise<ServerHas> {
  const s = localServer();
  const db = createClient(s.url, s.service, { auth: { persistSession: false } });
  const of = (type: string, what: string, opts?: { count: 'exact'; head: boolean }) =>
    db.from('events').select(what, opts).eq('org_id', world.orgId).eq('stream_id', world.languages.A.languageId).eq('type', type);
  const number = async (type: string): Promise<number> => {
    const { count, error } = await of(type, 'id', { count: 'exact', head: true });
    if (error) throw new Error(`count ${type}: ${error.message}`);
    return count ?? 0;
  };
  const before = { recordings: await number('v1.RecordingAdded'), files: await number('v1.BlobStored') };
  return {
    count: async () => ({ recordings: await number('v1.RecordingAdded') - before.recordings, files: await number('v1.BlobStored') - before.files }),
    check: async (hashes) => {
      const times = new Map<string, number>(hashes.map((h) => [h, 0]));
      for (let after = -1; ;) {
        const { data, error } = await of('v1.BlobStored', 'server_seq, hash:payload->>hash').gt('server_seq', after).order('server_seq').limit(PAGE);
        if (error) throw new Error(`confirmed files: ${error.message}`);
        const rows = data as unknown as { server_seq: number; hash: string }[];
        for (const { hash } of rows) if (times.has(hash)) times.set(hash, times.get(hash)! + 1);
        if (rows.length === 0) break;
        after = rows.at(-1)!.server_seq;
      }
      const counts = [...times.values()];
      return { missing: counts.filter((n) => n === 0).length, twice: counts.filter((n) => n > 1).length };
    }
  };
}
