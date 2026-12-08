// The world's language list as an import step reads it (server/languoidLink.ts):
// `sb.from('languoid_source').select(...).eq(...).eq(...).in(...)`, answering
// the rows whose code was asked for.

/** A languoid's ISO 639-3 row and the languoid's level. */
export interface FakeLanguoid { code: string; id: string; level?: 'language' | 'dialect' | 'family'; active?: boolean }

/** English, French, Mandarin, Nepali and "nep" filed under a family, as Glottolog files them. */
export const LANGUOIDS: FakeLanguoid[] = [
  { code: 'eng', id: '00000000-0000-4000-8000-000000000e01' },
  { code: 'fra', id: '00000000-0000-4000-8000-000000000f01' },
  { code: 'cmn', id: '00000000-0000-4000-8000-000000000c01' },
  { code: 'npi', id: '00000000-0000-4000-8000-000000000a01' },
  { code: 'nep', id: '00000000-0000-4000-8000-000000000a02', level: 'family' },
  { code: 'hin', id: '00000000-0000-4000-8000-000000000b01' }
];

/** `from` for a fake SupabaseClient; `asked` collects each list of codes read. */
export function languoidTable(rows: readonly FakeLanguoid[] = LANGUOIDS, opts: { fail?: boolean } = {}) {
  const asked: string[][] = [];
  const from = (table: string) => {
    if (table !== 'languoid_source') throw new Error(`no table ${table} in this fake`);
    const q = {
      select: () => q,
      eq: () => q,
      in: (_col: string, codes: string[]) => {
        asked.push(codes);
        if (opts.fail) return Promise.resolve({ data: null, error: { message: 'down' } });
        const data = rows.filter((r) => codes.includes(r.code))
          .map((r) => ({ unique_identifier: r.code, languoid_id: r.id, languoid: { level: r.level ?? 'language', active: r.active ?? true } }));
        return Promise.resolve({ data, error: null });
      }
    };
    return q;
  };
  return { from, asked };
}
