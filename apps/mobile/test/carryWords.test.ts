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

  // 2026-12-04: a meeting, not opening Share nearby, renews the days (docs/decisions/2026-12-04-a-meeting-switch-and-share-nearby-a-view.md).
  it('says until when this phone shares with them automatically, a nudge from three days before, and when it has stopped', () => {
    expect(quietWords({ t: 'until', at: TUESDAY })).toBe(`Automatically shares until ${formatDay(TUESDAY)}`);
    expect(quietWords({ t: 'soon', at: TUESDAY })).toBe(`Turn on Meeting together before ${formatDay(TUESDAY)} so Automatically keeps sharing`);
    expect(quietWords({ t: 'lapsed' })).toBe('Automatically no longer shares with them. Turn on Meeting together.');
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
