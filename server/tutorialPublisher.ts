import {
  accessToken, addToPlaylist, brandChannel, brandOf, channelFull, channelViews, entriesOf, heldComments, outOfQuota, placeInPlaylist, playlistFor, playlistsOf, publicOf,
  homeOf, homeRows, removeEntry, retire, setHome, TRAILER, uploadVideo, YouTubeError, type ChannelLanguage, type Client, type Fetch
} from './youtube';

/**
 * What the publish job does (server/tutorialPublish.ts, decisions.md 180),
 * with the database and the files given in so a test can play YouTube: each
 * video a Publish chose goes up on its language's channel, in the order of
 * its score (docs/decisions/2026-12-28-the-upload-order-is-a-score.md), and the database is told which YouTube video it became as soon as
 * it is up, so a later failure never puts it up twice. A new version takes
 * the old one's place in its playlist, and the old one is unlisted with a
 * line pointing to the new one. The trailer (decisions.md 189) goes first in
 * its playlist and becomes the channel's trailer, the video the channel
 * shows people who have not subscribed. Before any video, each channel that does not
 * yet look as it should (its description, language and banner: youtube.ts
 * `brandChannel`) is brought up to date, its home page gets a row for each
 * playlist it has and one of the other channels (`setHome`, decisions.md
 * 191), and the comments YouTube holds for review on each are counted for
 * the dashboard. A channel that got a new playlist during the run gets its
 * row at the end of the same run (decisions.md 192). Each channel's
 * playlists are put in order too (`tidyChannel`): what an upload left undone,
 * its playlist place or its old version unlisted, is done on the next run.
 *
 * YouTube allows the whole Google Cloud project a number of uploads a day, all
 * channels together, and of units for everything else (100 and 10,000 until
 * Google gives more; a video and its playlist place cost about 100). The run
 * knows neither number: when YouTube refuses for the day, it stops and the rest
 * wait for the next day's run. Each channel has its own limit too, lower for
 * a new channel (Arabic's first morning stopped at 10): a channel that
 * reaches it waits, and the others go on.
 */

/** One version due, as `ops_tutorials_due` answers it. */
export interface Due {
  tutorial: string;
  language: ChannelLanguage;
  sha256: string;
  title: string;
  description: string;
  playlist: string;
  bytes: number;
  channelId: string;
  /** The YouTube video an older version became, which this one replaces. */
  replaces: string | null;
}

/** A video's newest version up on YouTube, and the older ones it replaced, as `ops_tutorials_up` answers it. */
export interface Up {
  tutorial: string;
  language: ChannelLanguage;
  channelId: string;
  playlist: string;
  /** Its place among the language's videos, the plan's order. */
  position: number;
  youtubeId: string;
  /** The YouTube videos its older versions became. */
  older: string[];
}

/** A connected channel, and the look last put on it (youtube.ts `brandOf`), as `ops_youtube_channels` answers it. */
export interface Channel {
  channelId: string;
  language: ChannelLanguage;
  branded: string | null;
  /** The home page's rows last put on the channel (youtube.ts `homeOf`); null before the first. */
  home?: string | null;
  /** The YouTube video the language's newest trailer became, once one is up (decisions.md 189). */
  trailer?: string | null;
}

interface PublisherDeps {
  fetcher: Fetch;
  client: Client;
  channels(): Promise<Channel[]>;
  /** The channel's banner, as the web app serves it. */
  banner(language: ChannelLanguage): Promise<Uint8Array<ArrayBuffer>>;
  /** The look now on the channel, or the code of why it could not be put there. */
  branded(channel: Channel, brand: string | null, failed: string | null): Promise<void>;
  /** The home page's rows now on the channel (youtube.ts `homeOf`). */
  homed(channelId: string, home: string): Promise<void>;
  /** All views of the channel, which the order of `due` reads. */
  viewed(channelId: string, views: number): Promise<void>;
  /** How many comments the channel holds for review. */
  held(channel: Channel, count: number): Promise<void>;
  due(limit: number): Promise<Due[]>;
  /** Every video up, on every connected channel. */
  up(): Promise<Up[]>;
  /** The channel's refresh token from Vault; null when it was never connected. */
  refreshToken(channelId: string): Promise<string | null>;
  /** The MP4 as the Worker serves it from R2. */
  file(video: Due): Promise<{ body: ReadableStream<Uint8Array>; bytes: number }>;
  /** Up as `youtubeId`, or not, with a code. */
  published(video: Due, youtubeId: string | null, failed: string | null): Promise<void>;
  /** The run was asked to stop (SIGTERM): finish nothing new. */
  stopping(): boolean;
  /** Every upload of the last 24 hours, on every channel, with when it went up (ISO time), as `ops_youtube_uploads_recent` answers it. */
  recent(): Promise<Recent[]>;
  /** The time now, in ms; a test gives its own clock. */
  now?: () => number;
  /** Waits `ms`; a test moves its own clock. */
  wait?: (ms: number) => Promise<void>;
}

/** One upload of the last 24 hours: its channel and when it went up. */
export interface Recent {
  channelId: string;
  at: string;
}

export interface PublishReport {
  /** Channels brought up to date, and those that could not be. */
  branded: number;
  brandFailed: number;
  /** Comments held for review, on all channels. */
  held: number;
  due: number;
  published: number;
  replaced: number;
  failed: number;
  /** Up, but its playlist place or the old version's line did not work, or a channel's playlists could not be put in order: counted in the job run, with its code if it was the first. */
  incomplete: number;
  /** Put right on the channels: a video put in its playlist, an old version's entry taken out or the old version unlisted. */
  tidied: number;
  /** Out of the day's uploads or units: the rest wait for tomorrow. */
  outOfQuota: boolean;
  /** Channels that reached their own day's limit, each counted once a run: their videos wait, the others went on. */
  channelsFull: number;
  /**
   * Of `failed`, `incomplete` and `brandFailed`, the steps YouTube refused only
   * because the project's day was out (`quotaExceeded`): the run stops at the
   * first, so it is 0 or 1. Not a failure of the job's (`publishOutcome`).
   */
  dayEnded: number;
  /** Channels whose home page was laid out again, because its rows changed or were never put there. */
  homed: number;
  /** Why each home page row was put again, in a few words (youtube.ts `setHome`), for the job's log. */
  homeWhy: string[];
  /** The first failure's code, for the job run. */
  firstError: string | null;
}

/**
 * The job run's outcome. `partial` is work the job could have done and did
 * not: a failed upload, a step left undone, a channel whose look it could not
 * set, or a run stopped from outside. YouTube's day ending, for the project
 * or for one channel, is how the publish goes by design (decisions.md 180,
 * 192: a full set takes a week, and the rest go up the next day), so a run
 * that stopped only there is `ok`, with `out_of_quota` and `channels_full`
 * still counted. A video kept waiting too long shows on the dashboard as
 * stuck (apps/admin/src/sources/ops.ts `videos-stuck`). Until 2026-12-15 each
 * such run was `partial`: every run of the week before was, and the ops
 * dashboard said each day that the job did only part of its work (LAN-295).
 */
export function publishOutcome(report: PublishReport, failed: boolean, stopping: boolean): 'ok' | 'partial' | 'error' {
  if (failed) return report.published === 0 ? 'error' : 'partial';
  if (stopping) return 'partial';
  return report.failed + report.incomplete + report.brandFailed - report.dayEnded > 0 ? 'partial' : 'ok';
}

/** How many due versions are asked for at once: enough to reach every language past the channels that are full. */
const ASKED = 500;
/** A channel's own limit counts its uploads of the last 24 hours (youtube.ts `channelFull`). */
const DAY_MS = 24 * 3_600_000;
/** Past those 24 hours: the database's time of an upload comes a little after YouTube's. */
const ROOM_MARGIN_MS = 15_000;
/**
 * Most a run waits for room on full channels, in all. Each morning's run puts its
 * videos up within minutes of the same time, so the room yesterday's uploads
 * leave comes within minutes; room later than this waits for the next run.
 */
const ROOM_WAIT_MS = 15 * 60_000;

/** A code that fits the database's columns, from anything thrown. */
export const failureCode = (e: unknown) => (e instanceof YouTubeError ? e.code : e instanceof Error ? e.name.replace(/[^A-Za-z0-9_]/g, '').slice(0, 80) || 'Error' : 'unknown');

/**
 * Puts up what is due, then asks again, so videos chosen while it ran go up
 * in the same run; each version is tried once a run. The run has no most of
 * its own: it goes on until YouTube refuses, so a larger allowance from Google
 * is used in full the day it comes. As soon as a full channel's room comes
 * (`roomCame`), the run asks for the list again and tries that channel's
 * videos first, wherever the order put them (`hasRoom`). When only full
 * channels have videos left, the run waits for room on the one whose room
 * comes first, when it comes soon (`waitForRoom`): on 2026-12-15 the run
 * reached Spanish two seconds before the day-old uploads left Spanish's 24
 * hours, and no Spanish video went up that day (LAN-300).
 */
export async function publishTutorials(deps: PublisherDeps, report: PublishReport): Promise<PublishReport> {
  const run: Run = { tokens: new Map(), playlists: new Map(), tried: new Set(), full: new Map(), newPlaylists: new Map(), upOn: new Map(), freedAt: new Map(), noRoom: new Set(), waited: 0 };
  const now = deps.now ?? Date.now;
  await tendChannels(deps, run, report);
  while (!report.outOfQuota && !deps.stopping()) {
    const asked = (await deps.due(ASKED)).filter((v) => !run.tried.has(key(v)));
    for (const channelId of [...run.full.keys()]) hasRoom(run, channelId, now());
    const due = asked.filter((v) => !run.full.has(v.channelId));
    if (due.length) {
      await publishSome(deps, run, due, report);
      continue;
    }
    const full = new Set(asked.map((v) => v.channelId).filter((c) => !run.noRoom.has(c)));
    if (!full.size || !(await waitForRoom(deps, run, full))) break;
  }
  for (const [channelId, language] of run.newPlaylists) {
    if (report.outOfQuota) break;
    try {
      await layOutHome(deps, report, await tokenFor(deps, run, channelId), { channelId, language, home: null });
    } catch (e) {
      report.firstError ??= failureCode(e);
      report.outOfQuota ||= outOfQuota(e);
    }
  }
  return report;
}

const key = (v: Due) => `${v.tutorial}/${v.language}/${v.sha256}`;

/**
 * After a step that `failed`, `incomplete` or `brandFailed` counted: true when
 * YouTube refused it only because the project's day was out, which ends the run.
 */
function dayOut(report: PublishReport, e: unknown): boolean {
  if (!outOfQuota(e)) return false;
  report.outOfQuota = true;
  report.dayEnded += 1;
  return true;
}

interface Run {
  /** Per channel: its access token (an hour's, asked again past 45 minutes) or why there is none. */
  tokens: Map<string, { token: string; at: number } | { failed: string }>;
  /** Per channel and title: the playlist's id. */
  playlists: Map<string, string>;
  /** The versions tried this run, each once. */
  tried: Set<string>;
  /**
   * The channels at their own day's limit, with when each has room again: when
   * the oldest of its uploads of the last 24 hours leaves them (`roomAt`).
   */
  full: Map<string, number>;
  /** The channels that got a playlist this run, whose home pages want its row. */
  newPlaylists: Map<string, ChannelLanguage>;
  /** Per channel: how many videos this run put up on it. */
  upOn: Map<string, number>;
  /** Per channel the run waited for: how many it had put up on it when the wait ended. */
  freedAt: Map<string, number>;
  /** The channels YouTube still found full after a wait for their room, before one upload: they wait for the next run. */
  noRoom: Set<string>;
  /** How long the run waited for room, in ms: never more than ROOM_WAIT_MS in all. */
  waited: number;
}

/**
 * When a channel YouTube just found full has room again: 24 hours (and the
 * margin) after the oldest of its uploads the database has in the last 24
 * hours, as YouTube counts its limit. Never in this run when the database has
 * none: YouTube counts uploads it does not know.
 */
async function roomAt(deps: PublisherDeps, channelId: string): Promise<number> {
  const since = (deps.now ?? Date.now)() - DAY_MS;
  let oldest = Infinity;
  for (const upload of await deps.recent()) {
    const at = Date.parse(upload.at);
    if (upload.channelId === channelId && at > since) oldest = Math.min(oldest, at);
  }
  return oldest + DAY_MS + ROOM_MARGIN_MS;
}

/**
 * Whether the run may try a video on the channel now: it is not full, or its
 * room came (it is then tried again, once, before YouTube finds it full again
 * with no upload between, `noRoom`). On 2026-12-19 Arabic and Indonesian were
 * full at the start of the morning run; their rooms came from 08:08, a minute
 * in, but the run tried them again only after every other channel, and
 * YouTube's units for the day were spent at 08:13: neither got a video that
 * day.
 */
function hasRoom(run: Run, channelId: string, now: number): boolean {
  const at = run.full.get(channelId);
  if (at === undefined) return true;
  if (run.noRoom.has(channelId) || now < at) return false;
  run.full.delete(channelId);
  run.freedAt.set(channelId, run.upOn.get(channelId) ?? 0);
  return true;
}

/**
 * Whether a full channel's room came, so the run asks for the due list again
 * and frees the channel. On 2026-12-21 every Tagalog video came first in the
 * order, as none was up; Tagalog was full at the start of the morning run, and
 * its room came two minutes in, when the run had passed Tagalog's place in the
 * list: the other channels used YouTube's units for the day, and Tagalog got
 * no video that day.
 */
function roomCame(run: Run, now: number): boolean {
  for (const [channelId, at] of run.full) if (!run.noRoom.has(channelId) && now >= at) return true;
  return false;
}

/**
 * Waits for room on the full channel among `channels` whose room comes
 * first. True when it waited and the channel may be tried again; false when
 * the room comes later than the run's ROOM_WAIT_MS of waits allow, or the run
 * was asked to stop.
 */
async function waitForRoom(deps: PublisherDeps, run: Run, channels: Set<string>): Promise<boolean> {
  const now = deps.now ?? Date.now;
  const [channelId, until] = [...run.full].filter(([c]) => channels.has(c)).sort((a, b) => a[1] - b[1])[0] ?? [];
  if (channelId === undefined || until === undefined || until - now() > ROOM_WAIT_MS - run.waited) return false;
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  // In steps, so a SIGTERM during the wait ends it.
  while (now() < until) {
    if (deps.stopping()) return false;
    const step = Math.min(5_000, until - now());
    await wait(step);
    run.waited += step;
  }
  return hasRoom(run, channelId, now());
}

/**
 * A channel's home page, laid out again only when its rows are not the ones
 * last put there. On 2026-12-16 the publish run put every row of all 16 home
 * pages again: 6,116 of the day's 9,781 units, more than 60 uploads' worth.
 */
async function layOutHome(deps: PublisherDeps, report: PublishReport, token: string, channel: Pick<Channel, 'channelId' | 'language' | 'home'>): Promise<void> {
  const rows = await homeRows(deps.fetcher, token, channel.language);
  const home = await homeOf(rows);
  if (home === channel.home) return;
  await setHome(deps.fetcher, token, channel.language, rows, (why) => { if (report.homeWhy.length < 40) report.homeWhy.push(why); });
  await deps.homed(channel.channelId, home);
  report.homed += 1;
}

/** A channel's access token for this run: asked again past 45 minutes, and never again once Google refused it. */
async function tokenFor(deps: PublisherDeps, { tokens }: Run, channelId: string): Promise<string> {
  const kept = tokens.get(channelId);
  if (kept && 'failed' in kept) throw new YouTubeError(401, kept.failed);
  if (kept && Date.now() - kept.at < 45 * 60_000) return kept.token;
  const refresh = await deps.refreshToken(channelId);
  if (!refresh) {
    tokens.set(channelId, { failed: 'not_connected' });
    throw new YouTubeError(401, 'not_connected');
  }
  try {
    const fresh = await accessToken(deps.fetcher, deps.client, refresh);
    tokens.set(channelId, { token: fresh, at: Date.now() });
    return fresh;
  } catch (e) {
    // A token Google took back (invalid_grant) fails every video of that channel until it is connected again.
    if (e instanceof YouTubeError && e.status < 500) tokens.set(channelId, { failed: e.reason });
    throw e;
  }
}

/**
 * Each channel whose look is not the one it should have gets it, its home
 * page's rows are brought up to date (a playlist made by yesterday's uploads
 * gets its row), and its held comments are counted; what fails waits for the
 * next run.
 */
async function tendChannels(deps: PublisherDeps, run: Run, report: PublishReport): Promise<void> {
  let up: Up[] = [];
  try {
    up = await deps.up();
  } catch (e) {
    report.firstError ??= failureCode(e);
  }
  for (const channel of await deps.channels()) {
    if (deps.stopping() || report.outOfQuota) return;
    let token: string;
    try {
      token = await tokenFor(deps, run, channel.channelId);
      const banner = await deps.banner(channel.language);
      const brand = await brandOf(channel.language, banner, channel.trailer);
      if (brand !== channel.branded) {
        await brandChannel(deps.fetcher, token, channel.language, banner, channel.trailer ?? undefined);
        await deps.branded(channel, brand, null);
        report.branded += 1;
      }
    } catch (e) {
      const code = failureCode(e);
      report.brandFailed += 1;
      report.firstError ??= code;
      dayOut(report, e);
      // The channel keeps which field YouTube refused, when it says, so the dashboard shows it.
      await deps.branded(channel, null, e instanceof YouTubeError ? e.codeWhere : code);
      continue;
    }
    try {
      // Before the first `due`, whose order is a score of these views. Without them the last ones count.
      await deps.viewed(channel.channelId, await channelViews(deps.fetcher, token));
    } catch (e) {
      report.firstError ??= failureCode(e);
      report.outOfQuota ||= outOfQuota(e);
      if (report.outOfQuota) return;
    }
    try {
      await tidyChannel(deps, token, channel, up.filter((v) => v.channelId === channel.channelId), report);
    } catch (e) {
      report.incomplete += 1;
      report.firstError ??= failureCode(e);
      if (dayOut(report, e)) return;
    }
    try {
      await layOutHome(deps, report, token, channel);
    } catch (e) {
      report.firstError ??= failureCode(e);
      report.outOfQuota ||= outOfQuota(e);
      if (report.outOfQuota) return;
    }
    try {
      const held = await heldComments(deps.fetcher, token, channel.channelId);
      await deps.held(channel, held);
      report.held += held;
    } catch (e) {
      report.firstError ??= failureCode(e);
      report.outOfQuota ||= outOfQuota(e);
    }
  }
}

/**
 * A channel's playlists made to hold what is up on it: each video's newest
 * version in its playlist, in the plan's order (the trailer first), no older
 * version in any, and every older version unlisted (`retire`). An upload's
 * later steps that did not work (a playlist YouTube would not make, YouTube
 * busy for a moment) are done this way on the next run: on 2026-11-02 the
 * Hausa channel had no playlist and an old version still showing, and seven
 * other channels had a video outside its playlist. A channel already in
 * order costs a unit for its playlists, one for each playlist's entries and
 * one for each 50 older versions; each thing put right costs 50. The
 * playlist it makes gets its home page row from `setHome`, which comes next.
 */
async function tidyChannel(deps: PublisherDeps, token: string, channel: Channel, mine: Up[], report: PublishReport): Promise<void> {
  if (!mine.length) return;
  const lists = await playlistsOf(deps.fetcher, token);
  const older = new Set(mine.flatMap((v) => v.older));
  const place = new Map(mine.map((v) => [v.youtubeId, v.tutorial === TRAILER ? -1 : v.position]));
  for (const title of new Set(mine.map((v) => v.playlist))) {
    const known = lists.get(title);
    const playlistId = known ?? await playlistFor(deps.fetcher, token, title, channel.language);
    const entries = known ? await entriesOf(deps.fetcher, token, playlistId) : [];
    for (const entry of entries.filter((e) => older.has(e.videoId))) {
      await removeEntry(deps.fetcher, token, entry.id);
      entries.splice(entries.indexOf(entry), 1);
      report.tidied += 1;
    }
    for (const video of mine.filter((v) => v.playlist === title).sort((a, b) => place.get(a.youtubeId)! - place.get(b.youtubeId)!)) {
      if (entries.some((e) => e.videoId === video.youtubeId)) continue;
      // Before the first entry that comes after it in the plan's order; at the end when none does (or only videos put there by hand).
      const at = entries.findIndex((e) => (place.get(e.videoId) ?? Infinity) > place.get(video.youtubeId)!);
      await addToPlaylist(deps.fetcher, token, playlistId, video.youtubeId, at < 0 ? undefined : at);
      entries.splice(at < 0 ? entries.length : at, 0, { id: '', videoId: video.youtubeId, position: at });
      report.tidied += 1;
    }
  }
  const showing = await publicOf(deps.fetcher, token, [...older]);
  for (const video of mine) {
    for (const old of video.older) {
      if (!showing.has(old)) continue;
      await retire(deps.fetcher, token, old, video.youtubeId, channel.language);
      report.tidied += 1;
    }
  }
}

async function publishSome(deps: PublisherDeps, run: Run, due: Due[], report: PublishReport): Promise<void> {
  const { playlists } = run;
  const token = (channelId: string) => tokenFor(deps, run, channelId);
  const fail = async (video: Due, e: unknown) => {
    const code = failureCode(e);
    report.failed += 1;
    report.firstError ??= code;
    await deps.published(video, null, code);
  };

  for (const video of due) {
    if (deps.stopping()) break;
    // Back to the list, so the channel's videos are tried first wherever the order put them.
    if (roomCame(run, (deps.now ?? Date.now)())) return;
    if (run.full.has(video.channelId)) continue;
    run.tried.add(key(video));
    report.due += 1;
    const trailer = video.tutorial === TRAILER;
    let youtubeId: string;
    let access: string;
    try {
      access = await token(video.channelId);
      const file = await deps.file(video);
      youtubeId = await uploadVideo(deps.fetcher, access, {
        title: video.title, description: video.description, language: video.language, file, replacing: video.replaces !== null, synthetic: !trailer
      });
    } catch (e) {
      if (channelFull(e)) {
        // Not the video's failure: it goes up when the channel may upload again, in this run after a wait for room.
        run.tried.delete(key(video));
        if (!run.freedAt.has(video.channelId)) report.channelsFull += 1;
        else if (run.freedAt.get(video.channelId) === (run.upOn.get(video.channelId) ?? 0)) run.noRoom.add(video.channelId);
        run.full.set(video.channelId, await roomAt(deps, video.channelId));
        report.firstError ??= failureCode(e);
        continue;
      }
      await fail(video, e);
      if (dayOut(report, e)) break;
      continue;
    }
    await deps.published(video, youtubeId, null);
    report.published += 1;
    run.upOn.set(video.channelId, (run.upOn.get(video.channelId) ?? 0) + 1);
    try {
      const key = `${video.channelId}\n${video.playlist}`;
      let playlistId = playlists.get(key);
      if (!playlistId) {
        playlistId = await playlistFor(deps.fetcher, access, video.playlist, video.language, () => run.newPlaylists.set(video.channelId, video.language));
        playlists.set(key, playlistId);
      }
      await placeInPlaylist(deps.fetcher, access, playlistId, youtubeId, video.replaces ?? undefined, trailer);
      // The channel's trailer at once; when that fails, the next run's look of the channel includes it (tendChannels).
      if (trailer) {
        const banner = await deps.banner(video.language);
        await brandChannel(deps.fetcher, access, video.language, banner, youtubeId);
        await deps.branded({ channelId: video.channelId, language: video.language, branded: null }, await brandOf(video.language, banner, youtubeId), null);
      }
      if (video.replaces) {
        await retire(deps.fetcher, access, video.replaces, youtubeId, video.language);
        report.replaced += 1;
      }
    } catch (e) {
      report.incomplete += 1;
      report.firstError ??= failureCode(e);
      if (dayOut(report, e)) break;
    }
  }
}
