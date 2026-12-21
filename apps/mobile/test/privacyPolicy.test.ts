import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The privacy policy (public/privacy.html, decisions.md 46) against the app it describes. Why these
 * tests: the policy said Send diagnostics was under Settings for weeks after Settings became Me and
 * More settings was folded into it (decision 71, amended 2026-12-01), so a person who looked there
 * found nothing; and it left Share nearby's battery readings out of the diagnostics it lists
 * (docs/decisions/2026-11-30-share-nearby-records-the-battery.md), so people were told less than the
 * app sends.
 */

const html = readFileSync(join(__dirname, '../public/privacy.html'), 'utf8');
const en = JSON.parse(readFileSync(join(__dirname, '../src/i18n/en.json'), 'utf8')) as { account: { tabs: Record<string, string>; more: Record<string, string> } };
const text = (s: string) => s.replace(/<[^>]+>/g, '').replace(/&#x27;/g, "'");

describe('the privacy policy', () => {
  it('sends a person only to tabs the app has', () => {
    const tabs = Object.values(en.account.tabs);
    const places = [...text(html).matchAll(/in the app under ([A-Z][\w]*)/g)].map((m) => m[1]);
    expect(places.length).toBeGreaterThan(0);
    for (const place of places) expect(tabs).toContain(place);
  });

  it('names the Send diagnostics switch where Me shows it', () => {
    expect(text(html)).toContain(`in the app under ${en.account.tabs.me}, ${en.account.more.diagnostics}.`);
  });

  it('lists the battery readings Share nearby sends with the diagnostics', () => {
    const sync = readFileSync(join(__dirname, '../../../packages/sync/src/nearbyDiag.ts'), 'utf8');
    expect(sync).toContain("'batteryStart'");
    const diagnostics = text(html).split('Speed and error reports')[1]?.split('Diagnostics are on')[0] ?? '';
    expect(diagnostics).toContain('battery level');
    expect(diagnostics).toContain('whether the phone was charging');
  });

  // The server keeps the bell's number beside each push token, and each alert carries it for the
  // app's icon (docs/decisions/2026-12-16-the-app-icon-shows-the-bells-number.md). The policy said
  // only that a push token is kept and that an alert says there is an update (LAN-567).
  it('says the server keeps the Inbox number beside the push token and each notification carries it', () => {
    const root = join(__dirname, '../../..');
    const migration = readFileSync(join(root, 'supabase/migrations/20261216170000_push_badge.sql'), 'utf8');
    expect(migration).toMatch(/alter table public\.push_tokens add column if not exists badge integer/);
    const delivery = readFileSync(join(root, 'server/pushDelivery.ts'), 'utf8');
    expect(delivery).toMatch(/\{ badge \}/);
    const push = text(html).split('a push token')[1]?.split('Server logs')[0] ?? '';
    expect(push).toContain('how many items in your Inbox are new');
    expect(push).toContain('Each notification carries that number');
    expect(push).not.toContain('says only that there is an update');
  });
});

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

/**
 * The account deletion page (public/delete-account.html) is the page the app stores link for
 * deleting an account, and many people read only it. Its list of what is deleted and kept said less
 * than the policy's section 7 for weeks: it left out push tokens, blue-check and language requests,
 * blocks, names on reports and feedback, and that a requested language stays in the public list
 * (LAN-569). The two lists must say the same.
 */

const deletionPage = readFileSync(join(ROOT, 'apps/mobile/public/delete-account.html'), 'utf8');
const plain = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
/** The items of the first list after a heading, as plain words. */
function listAfter(html: string, heading: RegExp): string[] {
  const after = html.split(heading)[1] ?? '';
  const list = after.match(/<ul>([\s\S]*?)<\/ul>/)?.[1] ?? '';
  return [...list.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => plain(m[1]!));
}

describe('the account deletion page and the privacy policy', () => {
  const page = listAfter(deletionPage, /<h2>What Is Deleted and What Is Kept<\/h2>/);
  const policySection = listAfter(policy, /<h2>7\. Deleting Your Account<\/h2>/);

  it('lists what is deleted and kept as the policy does', () => {
    expect(policySection.length).toBeGreaterThan(0);
    expect(page).toEqual(policySection);
  });

  it('says a requested language stays in the public language list', () => {
    expect(page.some((item) => item.startsWith('Kept in the public language list:'))).toBe(true);
  });

  it('says a backup file in a folder is not deleted with the account', () => {
    const text = plain(deletionPage);
    expect(text).toContain("Copies in our database provider's backups are deleted when those backups expire.");
    expect(text).toMatch(/A backup file saved on a memory card, a USB stick or another folder is not deleted with your account/);
  });
});
