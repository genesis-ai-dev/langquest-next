/**
 * What Supabase's log store does with a query before it runs it (Logflare,
 * `lib/logflare/sql/clickhouse_sandbox.ex`, from December 2026): a
 * text in quotes whose value holds a backslash, a NUL byte or two
 * apostrophes in a row refuses the whole query. A fake log store in a test
 * answers this first, so a query the real one refuses fails here too.
 */
export function logStoreRefusal(sql: string): string | null {
  for (const [, text] of sql.matchAll(/'((?:[^'\\]|\\[^]|'')*)'/g)) {
    const value = text!.replace(/''/g, "'");
    if (/\\|\0|''/.test(value)) return 'String literals in sandboxed ClickHouse SQL cannot contain backslashes, NUL bytes, or consecutive apostrophes';
  }
  return null;
}
