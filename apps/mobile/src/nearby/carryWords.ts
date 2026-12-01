import { t } from '../i18n';
import { formatDay, formatDayTime, formatTime } from '../i18n/format';
import type { QuietLine } from './quietUntilModel';
import type { CarryTeammate } from './readyToCarryModel';
import { SEEN_WORDS } from './shareNearbyModel';

/**
 * A teammate's line in Share nearby's Teammates list (docs/nearby-sync-plan.md 5.8, 15.4,
 * docs/decisions/2026-11-30-teammates-on-share-nearby.md): what this phone holds of their work, up to when they made
 * the newest of it ("Has their work up to 3:05 PM today"), or that it holds nothing of theirs newer than
 * this phone's last time online: said of what the phone holds, never that they made nothing new, which a phone
 * that has not met them cannot know (Carl, 2026-11-30). Never when the two last shared: a teammate who did no work today
 * shows an older time though the phones met (Carl, 2026-11-24, after "Today" read as a sync).
 */
export function teammateSub(m: CarryTeammate): string {
  if (m.seen === 'today' && m.newestMs !== null) return t(SEEN_WORDS.today, { time: formatTime(m.newestMs) });
  if (m.seen === 'since-online' && m.newestMs !== null) return t(SEEN_WORDS['since-online'], { when: formatDayTime(m.newestMs) });
  return t(SEEN_WORDS['not-since-online']);
}

/**
 * Until when this phone shares with a teammate while LangQuest is open, as far as it knows (15.8):
 * the day, from three days before a nudge to open Share nearby together, then that it has stopped.
 */
export function quietWords(line: QuietLine): string {
  if (line.t === 'until') return t('nearby.carry.quietUntil', { day: formatDay(line.at) });
  if (line.t === 'soon') return t('nearby.carry.quietSoon', { day: formatDay(line.at) });
  return t('nearby.carry.quietLapsed');
}

/**
 * When this phone last finished a session with a teammate (`nearbyLast`,
 * docs/decisions/2026-11-30-a-phone-keeps-its-last-session-with-each-teammate.md): today's time,
 * another day's day and time, or unknown with none in the last 14 days.
 */
export function lastSharedWords(okAt: number | null, todayStartMs: number): string {
  if (okAt === null) return t('nearby.last.unknown');
  if (okAt >= todayStartMs) return t('nearby.last.okToday', { time: formatTime(okAt) });
  return t('nearby.last.ok', { when: formatDayTime(okAt) });
}

/** A try after the last finished session that did not finish, with when: the time alone if it was today. */
export function lastFailedWords(failedAt: number, todayStartMs: number): string {
  return t('nearby.last.failed', { when: failedAt >= todayStartMs ? formatTime(failedAt) : formatDayTime(failedAt) });
}
