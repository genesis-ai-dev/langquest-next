import type { SupabaseClient } from '@supabase/supabase-js';
import { VERSION_PATTERN, VERSION_TEXT } from '@langquest-next/core';

/**
 * The store check (decisions.md 154): which version of the app people can
 * download, recorded only once it is live, so the app can say "New version
 * available" on an older one. The Worker's ten-minute cron runs it once an
 * hour.
 *
 * iPhone: Apple's public lookup answers with the version that is live on the
 * App Store and the time it was released; a version that waits for review is
 * not there yet. It needs no key.
 *
 * Android: Google Play's public app page shows the version that people can
 * download now, and only once Google has approved it (the version
 * update-check libraries such as react-native-version-check read). Google's
 * Play Developer API cannot say this: it reports a production release as
 * completed from the moment it is sent, before review
 * (issuetracker.google.com/208842993). If the page changes and the version
 * cannot be found, nothing is recorded and the run says so.
 *
 * Each also says the oldest iOS or Android the build runs on, which keeps the
 * minimum version from rising to a build that a phone cannot install
 * (migration *_version_floor.sql). A version is recorded without it when the
 * store does not show it, and gets it the next time the store does.
 */

/** The App Store's id for LangQuest Next (apps/mobile/eas.json, submit.production.ios.ascAppId). */
const APP_STORE_ID = '6812492008';
/** The app's id on Google Play (app.json, android.package). */
const PLAY_ID = 'com.frontierrnd.langquestnext';
/** The storefront asked: the version is the same in every storefront where the app is live. */
const COUNTRY = 'us';

interface LiveVersion {
  platform: 'ios' | 'android';
  version: string;
  liveSince: string | null;
  /** The oldest OS version the build runs on ('16.4', '7.0'), or null when the store does not say. */
  minOs: string | null;
}

/** A version the store printed, or null for anything else. */
const versionOrNull = (v: unknown): string | null => (typeof v === 'string' && VERSION_PATTERN.test(v) ? v : null);

/** The live iPhone version in Apple's lookup answer, or null when the app is not live. */
export function liveFromLookup(body: unknown): LiveVersion | null {
  const result = (body as { results?: { version?: unknown; currentVersionReleaseDate?: unknown; minimumOsVersion?: unknown }[] })?.results?.[0];
  if (!result || typeof result.version !== 'string' || !VERSION_PATTERN.test(result.version)) return null;
  const at = typeof result.currentVersionReleaseDate === 'string' ? result.currentVersionReleaseDate : null;
  return { platform: 'ios', version: result.version, liveSince: at, minOs: versionOrNull(result.minimumOsVersion) };
}

/** The live Android version on Google Play's app page, or null when the page shows none. */
export function liveFromPlayPage(html: string): LiveVersion | null {
  // The page carries its data as JSON; the current version is the only string in a [[["…"]] of its own,
  // followed by the target and the lowest API level with its Android version: [[["2026.1209.1835"]],[[[36]],[[[24,"7.0"]]]]].
  const found = new RegExp(`\\[\\[\\["(${VERSION_TEXT})"\\]\\](?:,\\[\\[\\[\\d+\\]\\],\\[\\[\\[\\d+,"(${VERSION_TEXT})"\\]\\])?`).exec(html);
  return found?.[1] ? { platform: 'android', version: found[1], liveSince: null, minOs: found[2] ?? null } : null;
}

/**
 * The live iPhone version on the App Store's public page for the app, or null.
 * The page shows "Version x.y.z" once the app is live, and answers 404 before,
 * and "Requires iOS x.y or later" under Compatibility.
 */
export function liveFromAppStorePage(html: string): LiveVersion | null {
  const version = new RegExp(`Version (${VERSION_TEXT})\\b`).exec(html)?.[1];
  const minOs = new RegExp(`Requires iOS (${VERSION_TEXT}) or later`).exec(html)?.[1] ?? null;
  return version ? { platform: 'ios', version, liveSince: null, minOs } : null;
}

/** One platform's lowest version that may still sync, the version that becomes it next and when (version_floor()). */
export interface Floor {
  platform: 'ios' | 'android';
  minVersion: string;
  nextMinVersion: string | null;
  nextMinAt: string | null;
}

/**
 * Each platform's floor, for GET /api/version-floor: store versions only, so
 * the route is public. scripts/server-calls.mjs reads it, and a store build
 * below its platform's floor no longer counts as supported there (decision
 * 151). Null when the database cannot say.
 */
export async function versionFloors(db: SupabaseClient): Promise<Floor[] | null> {
  const floors: Floor[] = [];
  for (const platform of ['ios', 'android'] as const) {
    const { data, error } = await db.rpc('version_floor', { p_platform: platform });
    const row = (Array.isArray(data) ? data[0] : null) as { min_version?: unknown; next_min_version?: unknown; next_min_at?: unknown } | null;
    if (error || !row || typeof row.min_version !== 'string') return null;
    floors.push({
      platform,
      minVersion: row.min_version,
      nextMinVersion: typeof row.next_min_version === 'string' ? row.next_min_version : null,
      nextMinAt: typeof row.next_min_at === 'string' ? row.next_min_at : null
    });
  }
  return floors;
}

/** Whether a cron tick at `scheduledTime` runs the store check: the first ten-minute tick of each hour. */
export function storeCheckDue(scheduledTime: number): boolean {
  return new Date(scheduledTime).getUTCMinutes() < 10;
}

/**
 * What a store check saw, kept in the cron's job run (diag.job_runs, `npm run
 * diag -- jobs`) so a failure can be read without the Worker's logs: each
 * store's HTTP status, whether Google sent the request away from
 * play.google.com (a consent or captcha page), and whether a version was
 * found. No page text.
 */
interface StoreCounts {
  appleStatus: number;
  /** The App Store page's status, when the lookup was refused and the page was asked instead; 0 when it was not. */
  applePageStatus: number;
  appleFound: number;
  /** Which source answered for iPhone: 1 the lookup, 2 the App Store page, 0 neither. */
  appleSource: number;
  playStatus: number;
  playRedirected: number;
  playFound: number;
}

/**
 * The request a browser in the US makes for the app's Play page. Cloudflare's
 * cron may run anywhere, and from Europe Google first sends a visitor to its
 * consent page; the SOCS and CONSENT cookies say the choice was made (only the
 * necessary cookies), so the app page comes back instead.
 */
const BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

/**
 * Apple's lookup refused Cloudflare's servers (403 on 2026-10-23) while it
 * answered a laptop, so it is asked as a browser, and the App Store's public
 * page is the fallback.
 */
export const APPLE_REQUEST: RequestInit = { headers: { 'user-agent': BROWSER, 'accept-language': 'en-US,en;q=0.9', accept: 'application/json' } };
const APPLE_PAGE_REQUEST: RequestInit = { headers: { 'user-agent': BROWSER, 'accept-language': 'en-US,en;q=0.9', accept: 'text/html' }, redirect: 'follow' };

export const PLAY_REQUEST: RequestInit = {
  headers: {
    'user-agent': BROWSER,
    'accept-language': 'en-US,en;q=0.9',
    accept: 'text/html',
    cookie: 'SOCS=CAESEwgDEgk0ODE3Nzk3MjQaAmVuIAEaBgiA_LyaBg; CONSENT=PENDING+987'
  },
  redirect: 'follow'
};

/**
 * Look at the stores and record what is live. A store that cannot be read
 * records nothing, says why in the counts, and fails the check. Apple's
 * lookup is cached for a day at each address, so `t` makes each check's
 * address a new one (decisions.md 155, amended 2026-12-22).
 */
export async function checkStores(db: SupabaseClient, fetcher: typeof fetch = fetch, now = Date.now()): Promise<{ live: LiveVersion[]; counts: StoreCounts; problems: string[] }> {
  const live: LiveVersion[] = [];
  const problems: string[] = [];
  const counts: StoreCounts = { appleStatus: 0, applePageStatus: 0, appleFound: 0, appleSource: 0, playStatus: 0, playRedirected: 0, playFound: 0 };

  const apple = await fetcher(`https://itunes.apple.com/lookup?id=${APP_STORE_ID}&country=${COUNTRY}&t=${now}`, APPLE_REQUEST).catch(() => null);
  counts.appleStatus = apple?.status ?? 0;
  if (apple?.ok) {
    counts.appleSource = 1;
    const v = liveFromLookup(await apple.json());
    if (v) { live.push(v); counts.appleFound = 1; }
  } else {
    // The lookup refused: the App Store's page says the same, and 404 there means not live yet.
    const page = await fetcher(`https://apps.apple.com/${COUNTRY}/app/id${APP_STORE_ID}`, APPLE_PAGE_REQUEST).catch(() => null);
    counts.applePageStatus = page?.status ?? 0;
    if (page?.status === 404) counts.appleSource = 2;
    else if (!page?.ok) problems.push(`Apple's lookup answered ${counts.appleStatus} and the App Store page ${counts.applePageStatus}`);
    else {
      counts.appleSource = 2;
      const v = liveFromAppStorePage(await page.text());
      if (v) { live.push(v); counts.appleFound = 1; }
      else problems.push("The App Store page shows no version: its layout may have changed");
    }
  }

  const play = await fetcher(`https://play.google.com/store/apps/details?id=${PLAY_ID}&hl=en&gl=US`, PLAY_REQUEST).catch(() => null);
  counts.playStatus = play?.status ?? 0;
  const host = play?.url ? new URL(play.url).hostname : 'play.google.com';
  if (host !== 'play.google.com') counts.playRedirected = 1;
  if (!play?.ok) problems.push(`Google Play's page answered ${counts.playStatus}`);
  else if (counts.playRedirected) problems.push(`Google Play sent the request to ${host}`);
  else {
    const v = liveFromPlayPage(await play.text());
    if (v) { live.push(v); counts.playFound = 1; }
    else problems.push("Google Play's page shows no version: its layout may have changed");
  }

  for (const v of live) {
    const { error } = await db.rpc('record_app_release', { p_platform: v.platform, p_version: v.version, p_live_since: v.liveSince, p_min_os: v.minOs });
    if (error) problems.push(`record_app_release: ${error.message}`);
  }
  return { live, counts, problems };
}
