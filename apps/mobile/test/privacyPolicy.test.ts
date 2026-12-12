import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The privacy policy says what we keep (public/privacy.html: "Keep its text
 * in step with what the code keeps"). A table of ours that keeps a caller's
 * IP address is kept by us, not only in a provider's logs, so the policy
 * must name it and say how long it stays (LAN-433).
 */

const ROOT = join(__dirname, '../../..');
const MIGRATIONS = join(ROOT, 'supabase/migrations');
const policy = readFileSync(join(ROOT, 'apps/mobile/public/privacy.html'), 'utf8');

/** Each table that keeps an IP address, with the words the policy uses for it. */
const KEPT: Record<string, RegExp> = {
  'public.password_reset_tries': /password resets/,
  'v2_import.sign_in_failures': /signing in with an original LangQuest account/,
};

/** The tables that a migration gives a column named `ip`. */
function tablesWithIp(): string[] {
  const found = new Set<string>();
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
    const sql = readFileSync(join(MIGRATIONS, file), 'utf8');
    for (const m of sql.matchAll(/create table (?:if not exists )?([\w.]+)\s*\(([\s\S]*?)\n\);/gi)) {
      if (/^\s*ip\s+(text|inet)\b/im.test(m[2]!)) found.add(m[1]!);
    }
    for (const m of sql.matchAll(/alter table (?:if exists )?([\w.]+)\s+add column (?:if not exists )?ip\s+(text|inet)\b/gi)) found.add(m[1]!);
  }
  return [...found].sort();
}

describe('the privacy policy and the IP addresses our database keeps', () => {
  it('knows every table that keeps an IP address', () => {
    expect(tablesWithIp()).toEqual(Object.keys(KEPT).sort());
  });

  it('says the database keeps the IP address, for what, and for how long', () => {
    const text = policy.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');
    expect(text).toMatch(/our database keeps the IP address of each request/);
    for (const words of Object.values(KEPT)) expect(text).toMatch(words);
    expect(text).toMatch(/IP addresses and emails kept to limit password resets and sign-ins: an hour/);
  });
});
