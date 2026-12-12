import { readFileSync } from 'node:fs';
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
});
