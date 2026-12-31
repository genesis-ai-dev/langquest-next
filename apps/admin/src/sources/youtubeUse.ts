/**
 * The Tutorial videos page's tab "YouTube use" (pageYouTubeUse.ts, docs/decisions/2026-12-16-count-youtube-units.md):
 * for each day of YouTube's (midnight to midnight in California, when Google's day begins), what Google allows the
 * project, how many videos went up and which, why the day's uploads stopped, and the units the jobs counted; then what
 * waits now in each language. Read from the films (diag.ops_tutorial_films) and the runs of the two jobs that spend
 * the day (diag.ops_youtube_runs).
 */

/** One film, as diag.ops_tutorial_films() gives it (sources/videos.ts FilmRow). */
interface UseFilm { tutorial: string; language: string; sha256?: string; madeAt: string; chosenAt: string | null; publishedAt: string | null; youtubeId: string | null }

/** One run of tutorial_publish or tutorial_comments, as diag.ops_youtube_runs() gives it. */
export interface YouTubeRun { job: 'tutorial_publish' | 'tutorial_comments'; at: string; ms: number; outcome: string; error: string | null; n: Record<string, number> }

/** Why a day's uploads stopped: the units ran out, a channel reached its own limit, nothing more waited, the job failed, or no upload run. */
export type DayStop = 'units' | 'channel' | 'done' | 'error' | 'none';

export interface UseUpload {
  at: string; tutorial: string; language: string; video: string;
  /** This version on YouTube (https://youtu.be/…). */
  youtube: string;
  /** When the version it replaced went up; null when it is the video's first in that language. */
  before: string | null;
}

export interface UseDay {
  /** YYYY-MM-DD in California. */
  day: string;
  uploads: UseUpload[];
  stop: DayStop;
  /** Units the jobs counted that day (server/youtubeUnits.ts); null on days before the count. */
  units: number | null;
  /** The same by part: home, playlists, videos, channel, comments, other. */
  parts: Record<string, number> | null;
  /** Upload runs that day, and those that found the day's units gone before they began. */
  runs: number;
  emptyRuns: number;
}

export interface YouTubeUse {
  /** What Google allows the project each day (determine_quota_cost, read 2026-12-16). */
  limits: { units: number; uploads: number };
  /** The newest day first. */
  days: UseDay[];
  /** Each language with videos that wait: how many, and since when the one that waits longest has waited. */
  waiting: { language: string; videos: number; since: string }[];
}

export const UNITS_A_DAY = 10_000;
export const UPLOADS_A_DAY = 100;
/** The days shown. */
const DAYS = 21;
/** A replaced version younger than this went up "again soon". */
export const AGAIN_DAYS = 7;

const PACIFIC = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' });
/** The day in California of a time: YouTube's day. */
export const pacificDay = (iso: string | number) => PACIFIC.format(new Date(iso));

/** Why a day's uploads stopped, from that day's upload runs: the run that put up the most says it. */
export function dayStop(runs: YouTubeRun[]): DayStop {
  const publish = runs.filter((r) => r.job === 'tutorial_publish');
  if (!publish.length) return 'none';
  const main = [...publish].sort((a, b) => (b.n['published'] ?? 0) - (a.n['published'] ?? 0) || (b.n['due'] ?? 0) - (a.n['due'] ?? 0))[0]!;
  if ((main.n['out_of_quota'] ?? 0) > 0) return 'units';
  if ((main.n['channels_full'] ?? 0) > 0) return 'channel';
  if (main.outcome === 'error') return 'error';
  return 'done';
}

/** `stay`: the films (SHA-256) that use no upload, as a viewer sees no difference (an upload score of 0). */
export function youtubeUse(films: UseFilm[] | null, runs: YouTubeRun[] | null, title: (tutorial: string) => string, now = Date.now(), stay: ReadonlySet<string> = new Set()): YouTubeUse {
  const all = films ?? [];
  const byVideo = new Map<string, UseFilm[]>();
  for (const f of all) {
    const k = `${f.tutorial}\n${f.language}`;
    byVideo.set(k, [...(byVideo.get(k) ?? []), f]);
  }
  const days = new Map<string, UseDay>();
  const today = pacificDay(now);
  for (let i = 0; i < DAYS; i += 1) {
    const day = pacificDay(now - i * 86_400_000);
    if (!days.has(day)) days.set(day, { day, uploads: [], stop: 'none', units: null, parts: null, runs: 0, emptyRuns: 0 });
  }
  for (const list of byVideo.values()) {
    const up = list.filter((f) => f.publishedAt && f.youtubeId).sort((a, b) => a.publishedAt!.localeCompare(b.publishedAt!));
    up.forEach((f, i) => {
      const d = days.get(pacificDay(f.publishedAt!));
      if (d) d.uploads.push({ at: f.publishedAt!, tutorial: f.tutorial, language: f.language, video: title(f.tutorial), youtube: `https://youtu.be/${f.youtubeId}`, before: i > 0 ? up[i - 1]!.publishedAt : null });
    });
  }
  const runsOf = new Map<string, YouTubeRun[]>();
  for (const r of runs ?? []) {
    const day = pacificDay(r.at);
    runsOf.set(day, [...(runsOf.get(day) ?? []), r]);
  }
  for (const d of days.values()) {
    d.uploads.sort((a, b) => a.at.localeCompare(b.at));
    const rs = runsOf.get(d.day) ?? [];
    d.stop = d.day === today && !rs.some((r) => r.job === 'tutorial_publish') ? 'none' : dayStop(rs);
    const publish = rs.filter((r) => r.job === 'tutorial_publish');
    d.runs = publish.length;
    d.emptyRuns = publish.filter((r) => (r.n['published'] ?? 0) === 0 && (r.n['out_of_quota'] ?? 0) > 0).length;
    const counted = rs.filter((r) => typeof r.n['units'] === 'number');
    if (counted.length) {
      d.units = counted.reduce((s, r) => s + (r.n['units'] ?? 0), 0);
      const parts: Record<string, number> = {};
      for (const r of counted) for (const [k, v] of Object.entries(r.n)) if (k.startsWith('units_')) parts[k.slice(6)] = (parts[k.slice(6)] ?? 0) + v;
      d.parts = parts;
    }
  }
  // What waits: a video whose newest film is chosen and not up; since the first film made after its last upload.
  const waits = new Map<string, { videos: number; since: string }>();
  for (const list of byVideo.values()) {
    const sorted = [...list].sort((a, b) => a.madeAt.localeCompare(b.madeAt));
    const newest = sorted[sorted.length - 1]!;
    if (newest.youtubeId || !newest.chosenAt || stay.has(newest.sha256 ?? '')) continue;
    const lastUp = sorted.filter((f) => f.youtubeId).map((f) => f.madeAt).pop() ?? '';
    const since = sorted.find((f) => f.madeAt > lastUp)!.madeAt;
    const w = waits.get(newest.language) ?? { videos: 0, since };
    waits.set(newest.language, { videos: w.videos + 1, since: since < w.since ? since : w.since });
  }
  return {
    limits: { units: UNITS_A_DAY, uploads: UPLOADS_A_DAY },
    days: [...days.values()].sort((a, b) => b.day.localeCompare(a.day)),
    waiting: [...waits].map(([language, w]) => ({ language, ...w })).sort((a, b) => b.videos - a.videos)
  };
}
