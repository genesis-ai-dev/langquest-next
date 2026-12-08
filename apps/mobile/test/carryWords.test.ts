import '../src/nearby/nearbyWords';
import { lastFailedWords, lastSharedWords, quietWords, teammateSub } from '../src/nearby/carryWords';
import { formatDay, formatDayTime, formatTime } from '../src/i18n/format';

/**
 * The words of Share nearby's Teammates list (docs/nearby-sync-plan.md 15.4,
 * docs/decisions/2026-11-30-teammates-on-share-nearby.md). Why: "Today" alone read as "we
 * shared today" (Carl, 2026-11-24), but it means the newest work this phone holds from that
 * teammate is from today; no phone keeps when two last shared (decision 230).
 */

const TUESDAY = new Date(2026, 10, 24, 15, 5).getTime();

describe('the teammates\' words', () => {
  // Carl, 2026-11-25: "Has their work up to…" had no subject and read too terse; the phone is what holds it. And
  // 2026-11-30: "Nothing new from them" claimed what the teammate did, which a phone that has not met them cannot know.
  it('a row says what this phone holds of their work, up to when, or that nothing is new since it was last online', () => {
    expect(teammateSub({ profileId: 'sam', seen: 'today', newestMs: TUESDAY })).toBe(`This phone has their work up to ${formatTime(TUESDAY)} today`);
    expect(teammateSub({ profileId: 'sam', seen: 'since-online', newestMs: TUESDAY })).toBe(`This phone has their work up to ${formatDayTime(TUESDAY)}`);
    expect(teammateSub({ profileId: 'joe', seen: 'not-since-online', newestMs: null })).toBe('This phone has none of their work from after you were last online');
  });

  // 2026-12-08: Keep sharing, a share tapped for while together, renews the days (docs/decisions/2026-12-08-share-nearby-is-one-switch.md).
  it('says until when the switch shares with them by itself, a nudge to tap Keep sharing from three days before, and when it has stopped', () => {
    expect(quietWords({ t: 'until', at: TUESDAY })).toBe(`Shares by itself until ${formatDay(TUESDAY)}`);
    expect(quietWords({ t: 'soon', at: TUESDAY })).toBe(`Stops sharing by itself on ${formatDay(TUESDAY)}. Tap Keep sharing when you are together.`);
    expect(quietWords({ t: 'lapsed' })).toBe('No longer shares with them by itself. Tap Keep sharing when you are together.');
  });

  it('says when this phone last finished sharing with them, today by the time alone, or unknown, and a later try that did not finish', () => {
    const todayStart = new Date(2026, 10, 24).getTime();
    const yesterday = new Date(2026, 10, 23, 9, 30).getTime();
    expect(lastSharedWords(TUESDAY, todayStart)).toBe(`Last shared today at ${formatTime(TUESDAY)}`);
    expect(lastSharedWords(yesterday, todayStart)).toBe(`Last shared ${formatDayTime(yesterday)}`);
    expect(lastSharedWords(null, todayStart)).toBe('Last shared: unknown');
    expect(lastFailedWords(TUESDAY, todayStart)).toBe(`The last try did not finish (${formatTime(TUESDAY)})`);
    expect(lastFailedWords(yesterday, todayStart)).toBe(`The last try did not finish (${formatDayTime(yesterday)})`);
  });
});
