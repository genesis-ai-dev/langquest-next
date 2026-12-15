import { describe, expect, it } from 'vitest';
import {
  afterAnswer, compareVersions, dayOf, daysBelow, GRACE_DAYS, offerFor, parseBelowDays, showsUpdateLine, storeUrl, updateBy, versionParts
} from '../src/appVersion/appVersionModel';

// Telling people to update (appVersionModel.ts, decisions.md 154).

const ios = (version: string | null, minVersion = '0', nextMinVersion: string | null = null, nextMinAt: number | null = null) =>
  ({ platform: 'ios' as const, version, minVersion, nextMinVersion, nextMinAt });
const now = Date.UTC(2026, 11, 10);

describe('versions', () => {
  it('compare as numbers, part by part', () => {
    expect(compareVersions('1.0.0', '2026.1022.1830')).toBeLessThan(0);
    expect(compareVersions('2026.1022.930', '2026.1022.1830')).toBeLessThan(0);
    expect(compareVersions('2026.1101.5', '2026.1022.1830')).toBeGreaterThan(0);
    expect(compareVersions('1.0', '1.0.0')).toBe(0);
  });

  it('read only numbers', () => {
    expect(versionParts('1.0.0-beta')).toBeNull();
    expect(versionParts(null)).toBeNull();
  });
});

describe('what a phone shows', () => {
  it('says a new version is available on an older version, until it is dismissed', () => {
    expect(offerFor({ running: '2026.1022.1830', versions: ios('2026.1101.900'), dismissed: null, now, daysBelow: 0 })).toBe('available');
    expect(offerFor({ running: '2026.1022.1830', versions: ios('2026.1101.900'), dismissed: '2026.1101.900', now, daysBelow: 0 })).toBe('none');
    expect(offerFor({ running: '2026.1022.1830', versions: ios('2026.1201.900'), dismissed: '2026.1101.900', now, daysBelow: 0 })).toBe('available');
  });

  it('says nothing on the newest version or when nothing is known', () => {
    expect(offerFor({ running: '2026.1101.900', versions: ios('2026.1101.900'), dismissed: null, now, daysBelow: 0 })).toBe('none');
    expect(offerFor({ running: '2026.1101.900', versions: ios(null), dismissed: null, now, daysBelow: 0 })).toBe('none');
    expect(offerFor({ running: '2026.1101.900', versions: null, dismissed: null, now, daysBelow: 0 })).toBe('none');
  });

  it('below the minimum, says to update now until the third day with a connection, then requires it, dismissed or not', () => {
    const below = ios('2026.1101.900', '2026.1022.1830');
    expect(offerFor({ running: '1.0.0', versions: below, dismissed: '2026.1101.900', now, daysBelow: 0 })).toBe('grace');
    expect(offerFor({ running: '1.0.0', versions: below, dismissed: '2026.1101.900', now, daysBelow: GRACE_DAYS - 1 })).toBe('grace');
    expect(offerFor({ running: '1.0.0', versions: below, dismissed: '2026.1101.900', now, daysBelow: GRACE_DAYS })).toBe('required');
    expect(offerFor({ running: '2026.1022.1830', versions: below, dismissed: null, now, daysBelow: 5 })).toBe('available');
  });

  it('counts each day the server says the version is below the minimum once, and starts again after an update', () => {
    const below = ios('2026.1101.900', '2026.1022.1830');
    const day = (d: number) => dayOf(now + d * 86_400_000);
    let record = afterAnswer(null, '1.0.0', below, day(0));
    record = afterAnswer(record, '1.0.0', below, day(0));
    expect(daysBelow(record, '1.0.0')).toBe(1);
    // A week offline between answers is still one more day, not eight.
    record = afterAnswer(record, '1.0.0', below, day(8));
    expect(daysBelow(record, '1.0.0')).toBe(2);
    record = afterAnswer(record, '1.0.0', below, day(9));
    expect(daysBelow(record, '1.0.0')).toBe(GRACE_DAYS);
    // Another version (after an update) counts none of them, and a version at the minimum keeps no record.
    expect(daysBelow(record, '2026.1022.1830')).toBe(0);
    expect(afterAnswer(record, '2026.1022.1830', below, day(10))).toBeNull();
    expect(afterAnswer(record, null, below, day(10))).toBeNull();
    expect(parseBelowDays(JSON.stringify(record))).toEqual(record);
    expect(parseBelowDays('{"running":"1.0.0","days":[3]}')).toBeNull();
    expect(parseBelowDays('nope')).toBeNull();
  });

  it('says to update by the day the minimum rises past it, in the last week, dismissed or not', () => {
    const soon = ios('2026.1201.900', '0', '2026.1101.900', now + 3 * 86_400_000);
    expect(offerFor({ running: '2026.1022.1830', versions: soon, dismissed: '2026.1201.900', now, daysBelow: 0 })).toBe('due');
    expect(offerFor({ running: '2026.1022.1830', versions: ios('2026.1201.900', '0', '2026.1101.900', now + 8 * 86_400_000), dismissed: null, now, daysBelow: 0 })).toBe('available');
    expect(offerFor({ running: '2026.1101.900', versions: soon, dismissed: null, now, daysBelow: 0 })).toBe('available');
  });

  it('knows the day to update by from the first time it hears of the next minimum', () => {
    const weeks = ios('2026.1201.900', '0', '2026.1101.900', now + 20 * 86_400_000);
    expect(updateBy('2026.1022.1830', weeks)).toBe(now + 20 * 86_400_000);
    expect(updateBy('2026.1101.900', weeks)).toBeNull();
    expect(updateBy('2026.1022.1830', ios('2026.1201.900'))).toBeNull();
  });

  it('never stops a version that it cannot read', () => {
    expect(offerFor({ running: null, versions: ios('2026.1101.900', '9999'), dismissed: null, now, daysBelow: 0 })).toBe('none');
  });
});

// One bar about updates at a time (2026-12-15-one-update-bar-at-a-time).
describe('the small update line beside the store bar', () => {
  it('waits while the bar for a newer store version shows, and shows once that bar is closed', () => {
    expect(showsUpdateLine('available')).toBe(false);
    expect(showsUpdateLine('none')).toBe(true);
  });

  it('stays beside a bar with no close button, so a person who cannot install still gets it', () => {
    for (const offer of ['due', 'grace', 'required'] as const) expect(showsUpdateLine(offer), offer).toBe(true);
  });
});

describe('the Update button', () => {
  it('opens the app\'s own store page', () => {
    expect(storeUrl('ios')).toBe('https://apps.apple.com/app/id6812492008');
    expect(storeUrl('android')).toBe('https://play.google.com/store/apps/details?id=com.frontierrnd.langquestnext');
  });
});

describe('the server rows and the saved answer', () => {
  it('picks this platform\'s row and renames min_version', async () => {
    const { versionsFromRows } = await import('../src/appVersion/appVersionModel');
    const rows = [{ platform: 'android', version: '2.0.0', min_version: '1.0.0' }, { platform: 'ios', version: null, min_version: '1.5.0' }];
    expect(versionsFromRows(rows, 'ios')).toEqual({ platform: 'ios', version: null, minVersion: '1.5.0', nextMinVersion: null, nextMinAt: null });
    expect(versionsFromRows(rows, 'android')).toEqual({ platform: 'android', version: '2.0.0', minVersion: '1.0.0', nextMinVersion: null, nextMinAt: null });
    expect(versionsFromRows([], 'ios')).toBeNull();
    expect(versionsFromRows(null, 'ios')).toBeNull();
    expect(versionsFromRows([{ platform: 'ios', version: '1' }], 'ios')).toBeNull();
  });

  it('asks at most once an hour', async () => {
    const { dueToAsk, ASK_EVERY_MS } = await import('../src/appVersion/appVersionModel');
    expect(dueToAsk(0, Date.now())).toBe(true);
    expect(dueToAsk(1000, 1000 + ASK_EVERY_MS - 1)).toBe(false);
    expect(dueToAsk(1000, 1000 + ASK_EVERY_MS)).toBe(true);
  });

  it('trusts a saved answer only when it has the shape that was saved', async () => {
    const { parseCachedVersions } = await import('../src/appVersion/appVersionModel');
    const good = { platform: 'ios', version: '2.0.0', minVersion: '1.0.0' };
    expect(parseCachedVersions(JSON.stringify({ versions: good }))).toEqual({ ...good, nextMinVersion: null, nextMinAt: null });
    expect(parseCachedVersions(null)).toBeNull();
    expect(parseCachedVersions('not json')).toBeNull();
    expect(parseCachedVersions('{"versions":null}')).toBeNull();
    expect(parseCachedVersions(JSON.stringify({ versions: { platform: 'web', version: null, minVersion: '1' } }))).toBeNull();
    expect(parseCachedVersions(JSON.stringify({ versions: { platform: 'ios', version: 3, minVersion: '1' } }))).toBeNull();
  });
});
