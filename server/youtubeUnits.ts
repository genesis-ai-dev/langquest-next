import type { Fetch } from './youtube';

/**
 * What the YouTube jobs spend of the Google project's day (docs/decisions/2026-12-16-count-youtube-units.md):
 * YouTube gives the project 10,000 units a day for every call but an upload, and 100 uploads (videos.insert) in a
 * bucket of their own (developers.google.com/youtube/v3/determine_quota_cost, read 2026-12-16). Google shows the
 * day's use only in the Cloud console, so each job counts its own calls by that table, and its job run keeps the
 * count: the ops dashboard's Tutorial videos page shows each day's units beside its uploads.
 *
 * A call that YouTube answered counts its whole cost; a call it refused counts 1 (Google takes "at least one point"
 * from any call). The count is the table's price, not Google's meter: it shows where the units go.
 */

/** The parts of the day's units, as the job run keeps them (`units_<part>`). */
export type UnitPart = 'home' | 'playlists' | 'videos' | 'channel' | 'comments' | 'other';

/** The count of one run: units in all and by part, and the uploads, which use the other bucket. */
export interface UnitTally { units: number; parts: Record<UnitPart, number>; uploads: number }

export const freshTally = (): UnitTally => ({ units: 0, parts: { home: 0, playlists: 0, videos: 0, channel: 0, comments: 0, other: 0 }, uploads: 0 });

const API = 'https://www.googleapis.com/youtube/v3/';
const UPLOAD = 'https://www.googleapis.com/upload/youtube/v3/';

/**
 * A call's price in the day's units and its part, or null for a call that is not YouTube's Data API (Google's
 * sign-in, the Worker) or that the price list does not charge again (the bytes of an upload already begun).
 * `upload` is true for the start of an upload, which takes one of the 100 uploads and no units.
 */
export function priceOf(method: string, url: string): { units: number; part: UnitPart; upload?: true } | null {
  const verb = method.toUpperCase();
  if (url.startsWith(UPLOAD)) {
    const path = url.slice(UPLOAD.length).split('?')[0]!;
    if (path === 'videos') return /[?&]upload_id=/.test(url) ? null : { units: 0, part: 'videos', upload: true };
    if (path === 'channelBanners/insert') return { units: 50, part: 'channel' };
    return { units: 50, part: 'other' };
  }
  if (!url.startsWith(API)) return null;
  const resource = url.slice(API.length).split(/[?/]/)[0]!;
  const units = verb === 'GET' ? 1 : 50;
  const part: UnitPart = resource === 'channelSections' ? 'home'
    : resource === 'playlists' || resource === 'playlistItems' ? 'playlists'
      : resource === 'videos' ? 'videos'
        : resource === 'channels' ? 'channel'
          : resource === 'commentThreads' || resource === 'comments' ? 'comments' : 'other';
  return { units, part };
}

/** A fetcher that counts each YouTube call into `tally` as it is answered. */
export function countingFetcher(fetcher: Fetch, tally: UnitTally): Fetch {
  return async (input, init) => {
    const price = priceOf(init?.method ?? 'GET', input);
    const response = await fetcher(input, init);
    if (price) {
      if (price.upload && response.ok) tally.uploads += 1;
      const units = response.ok ? price.units : Math.min(1, price.units);
      tally.units += units;
      tally.parts[price.part] += units;
    }
    return response;
  };
}

/** The tally as a job run's numbers: `units`, `units_<part>` for each part that spent any, and `uploads_started`. */
export function tallyNumbers(tally: UnitTally): Record<string, number> {
  const out: Record<string, number> = { units: tally.units, uploads_started: tally.uploads };
  for (const [part, units] of Object.entries(tally.parts)) if (units) out[`units_${part}`] = units;
  return out;
}
