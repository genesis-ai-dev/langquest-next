import { describe, expect, it } from 'vitest';
import { publishOutcome, publishTutorials, type Channel, type Due, type PublishReport, type Recent, type Up } from '../../../server/tutorialPublisher';
import { brandOf, channelAbout, CHANNELS } from '../../../server/youtube';

/** The publish job (server/tutorialPublisher.ts, decisions.md 180) against a YouTube that answers by address. */

const fresh = (): PublishReport => ({ branded: 0, brandFailed: 0, held: 0, due: 0, published: 0, replaced: 0, failed: 0, incomplete: 0, tidied: 0, outOfQuota: false, channelsFull: 0, dayEnded: 0, homed: 0, homeWhy: [], firstError: null });
const video = (tutorial: string, over: Partial<Due> = {}): Due => ({
  tutorial, language: 'es', sha256: 'a'.repeat(64), title: tutorial, description: 'd', playlist: 'Traductores', bytes: 5,
  channelId: CHANNELS.es, replaces: null, ...over
});

type Section = { id: string; snippet: { type: string; position: number; title?: string }; contentDetails: { channels?: string[]; playlists?: string[] } };

/**
 * `uploads`: how many the project may put up before YouTube's day is out; `perChannel`: how many each
 * channel may (its access token is its refresh token's); `rateLimited`: how many uploads YouTube first
 * refuses with a short rate limit; `brandRefused`: a language YouTube will not
 * take for a channel; `fieldRefused`: a setting of the channel's it will not take back, by its name;
 * `sections`: the rows on the channel's home page, kept from one run to the next; `entries`: the videos in
 * each playlist, in order, by its id; `shown`: the videos anyone can find (public), the rest unlisted;
 * `playlistLanguageRefused`: YouTube makes a playlist only without a language; `channelFull`: whether the
 * channel of an upload's authorization is at its own limit now; `unitsOutAt`: the call (method and path)
 * from which YouTube says the project's units for the day are spent.
 */
function youtube(options: {
  uploads?: number; perChannel?: number; rateLimited?: number; tokenRefused?: string; channel?: string; brandRefused?: string; fieldRefused?: string; sections?: Section[];
  entries?: Record<string, string[]>; shown?: string[]; playlistLanguageRefused?: boolean; channelFull?: (authorization: string) => boolean;
  unitsOutAt?: string;
  lists?: { id: string; snippet: { title: string } }[];
} = {}) {
  const sections = options.sections ?? [];
  const lists = options.lists ?? [{ id: 'PLtrad', snippet: { title: 'Traductores' } }];
  const calls: string[] = [];
  const sent: Record<string, unknown>[] = [];
  /** Every JSON body sent, by call. */
  const bodies: { call: string; body: unknown }[] = [];
  let uploaded = 0;
  let unitsOut = false;
  let rateLimited = options.rateLimited ?? 0;
  const byChannel = new Map<string, number>();
  const fetcher = async (input: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const path = input.split('?')[0]!.replace('https://www.googleapis.com', '');
    calls.push(`${method} ${path}`);
    unitsOut ||= options.unitsOutAt === `${method} ${path}`;
    if (unitsOut && path.includes('/youtube/v3/')) return Response.json({ error: { errors: [{ reason: 'quotaExceeded' }] } }, { status: 403 });
    if (typeof init?.body === 'string' && init.body.startsWith('{')) bodies.push({ call: `${method} ${path}`, body: JSON.parse(init.body) });
    if (input === 'https://oauth2.googleapis.com/token') {
      const refresh = new URLSearchParams(String(init?.body)).get('refresh_token');
      return options.tokenRefused ? Response.json({ error: options.tokenRefused }, { status: 400 }) : Response.json({ access_token: `ya29 ${refresh}` });
    }
    if (path === '/upload/youtube/v3/videos') {
      const channel = new Headers(init?.headers).get('authorization') ?? '';
      if (rateLimited > 0 && rateLimited--) return Response.json({ error: { errors: [{ reason: 'rateLimitExceeded' }] } }, { status: 403 });
      if (uploaded >= (options.uploads ?? 100)) return Response.json({ error: { errors: [{ reason: 'quotaExceeded' }] } }, { status: 403 });
      if (options.channelFull?.(channel) || (byChannel.get(channel) ?? 0) >= (options.perChannel ?? 100)) return Response.json({ error: { errors: [{ reason: 'uploadLimitExceeded' }] } }, { status: 400 });
      byChannel.set(channel, (byChannel.get(channel) ?? 0) + 1);
      return new Response(null, { headers: { location: 'https://upload.example/session' } });
    }
    if (input === 'https://upload.example/session') return Response.json({ id: `video${String(++uploaded).padStart(6, '0')}` });
    if (path === '/youtube/v3/channels' && method === 'GET' && input.includes('part=statistics')) return Response.json({ items: [{ statistics: { viewCount: '447' } }] });
    if (path === '/youtube/v3/channels' && method === 'GET') {
      return Response.json({ items: [{ id: options.channel ?? CHANNELS.es, brandingSettings: { channel: { title: 'LangQuest Español', keywords: 'LangQuest', country: 'MX' } } }] });
    }
    if (path === '/upload/youtube/v3/channelBanners/insert') return Response.json({ url: 'https://yt3.example/banner' });
    if (path === '/youtube/v3/channels') {
      const body = JSON.parse(String(init?.body)) as { brandingSettings: { channel: Record<string, unknown> & { defaultLanguage?: string } } };
      sent.push(body);
      if (options.brandRefused && body.brandingSettings.channel.defaultLanguage === options.brandRefused) {
        return Response.json({ error: { errors: [{ reason: 'brandingValidationError' }] } }, { status: 400 });
      }
      if (options.fieldRefused && options.fieldRefused in body.brandingSettings.channel) {
        return Response.json({ error: { errors: [{ reason: 'brandingValidationError', location: `brandingSettings.channel.${options.fieldRefused}` }] } }, { status: 400 });
      }
      return Response.json({});
    }
    if (path === '/youtube/v3/channelSections') {
      if (method === 'GET') return Response.json({ items: sections });
      const body = JSON.parse(String(init?.body)) as Section;
      if (method === 'POST') sections.push({ ...body, id: `row${sections.length}` });
      else sections.splice(sections.findIndex((s) => s.id === body.id), 1, body);
      return Response.json(body);
    }
    if (path === '/youtube/v3/commentThreads') {
      const q = new URL(input).searchParams;
      if (q.get('moderationStatus') !== 'heldForReview') return Response.json({ items: [] });
      return Response.json(q.get('pageToken') ? { items: [{ id: 'c3' }] } : { items: [{ id: 'c1' }, { id: 'c2' }], nextPageToken: 'p2' });
    }
    if (path === '/youtube/v3/playlists' && method === 'GET') return Response.json({ items: lists });
    if (path === '/youtube/v3/playlists') {
      if (options.playlistLanguageRefused && (JSON.parse(String(init?.body)) as { snippet: { defaultLanguage?: string } }).snippet.defaultLanguage) {
        return Response.json({ error: { errors: [{ reason: 'localizationValidationError' }] } }, { status: 400 });
      }
      lists.push({ id: 'PLnew', snippet: { title: (JSON.parse(String(init?.body)) as { snippet: { title: string } }).snippet.title } });
      return Response.json({ id: 'PLnew' });
    }
    const query = new URL(input).searchParams;
    const entries = options.entries;
    if (entries && path === '/youtube/v3/playlistItems' && !query.get('videoId')) {
      if (method === 'GET') {
        const id = query.get('playlistId')!;
        return Response.json({ items: (entries[id] ?? []).map((videoId, position) => ({ id: `${id}:${videoId}`, snippet: { position, resourceId: { videoId } } })) });
      }
      if (method === 'POST') {
        const { snippet } = JSON.parse(String(init?.body)) as { snippet: { playlistId: string; resourceId: { videoId: string }; position?: number } };
        const list = (entries[snippet.playlistId] ??= []);
        list.splice(snippet.position ?? list.length, 0, snippet.resourceId.videoId);
        return Response.json({ id: 'item' });
      }
      const [id, videoId] = query.get('id')!.split(':');
      entries[id!]!.splice(entries[id!]!.indexOf(videoId!), 1);
      return new Response(null, { status: 204 });
    }
    if (path === '/youtube/v3/playlistItems' && method === 'GET') return Response.json({ items: [{ id: 'old-item', snippet: { position: 3 } }] });
    if (path === '/youtube/v3/playlistItems') return method === 'DELETE' ? new Response(null, { status: 204 }) : Response.json({ id: 'item' });
    if (path === '/youtube/v3/videos' && method === 'GET' && query.get('part') === 'status') {
      return Response.json({ items: query.get('id')!.split(',').map((id) => ({ id, status: { privacyStatus: options.shown?.includes(id) ? 'public' : 'unlisted' } })) });
    }
    if (path === '/youtube/v3/videos' && method === 'GET') return Response.json({ items: [{ id: 'oldvideo001', snippet: { title: 't', description: 'old' }, status: {} }] });
    if (path === '/youtube/v3/videos') return Response.json({ id: 'oldvideo001' });
    return new Response('{}', { status: 404 });
  };
  return { calls, sent, bodies, fetcher, lists };
}

const BANNER = new Uint8Array([137, 80, 78, 71]);

function deps(due: Due[], yt: ReturnType<typeof youtube>, refresh: Record<string, string | null> = { [CHANNELS.es]: '1//es' }, channels: Channel[] = [], up: Up[] = []) {
  const marks: string[] = [];
  const views: [channelId: string, views: number][] = [];
  return {
    marks, views,
    deps: {
      fetcher: yt.fetcher,
      client: { clientId: 'id', clientSecret: 'secret' },
      channels: async () => channels,
      banner: async () => BANNER,
      branded: async (c: Channel, brand: string | null, failed: string | null) => { marks.push(`${c.language} ${brand ? 'branded' : `failed ${failed}`}`); c.branded = brand ?? c.branded; },
      homed: async (channelId: string, home: string) => { const c = channels.find((x) => x.channelId === channelId); if (c) c.home = home; },
      viewed: async (channelId: string, count: number) => { views.push([channelId, count]); },
      held: async (c: Channel, count: number) => { marks.push(`${c.language} held ${count}`); },
      due: async () => due,
      up: async () => up,
      refreshToken: async (channelId: string) => refresh[channelId] ?? null,
      file: async () => ({ body: new Response('video').body!, bytes: 5 }),
      published: async (v: Due, id: string | null, failed: string | null) => { marks.push(`${v.tutorial} ${id ?? `failed ${failed}`}`); },
      stopping: () => false,
      recent: async (): Promise<Recent[]> => []
    }
  };
}

describe('the publish job', () => {
  it('puts each video up and in its playlist, and says which YouTube video it became', async () => {
    const yt = youtube();
    const d = deps([video('record-a-passage'), video('check-a-passage')], yt);
    expect(await publishTutorials(d.deps, fresh())).toMatchObject({ due: 2, published: 2, failed: 0, incomplete: 0, outOfQuota: false });
    expect(d.marks).toEqual(['record-a-passage video000001', 'check-a-passage video000002']);
    // One token and one look for the playlist, kept for the second video.
    expect(yt.calls.filter((c) => c.includes('oauth2'))).toHaveLength(1);
    expect(yt.calls.filter((c) => c === 'GET /youtube/v3/playlists')).toHaveLength(1);
  });

  it('reads each channel\'s views before it asks what is due, as the order is a score of them', async () => {
    // docs/decisions/2026-12-28-the-upload-order-is-a-score.md
    const yt = youtube();
    const d = deps([video('record-a-passage')], yt, undefined, [{ channelId: CHANNELS.es, language: 'es', branded: null }]);
    let readFirst: boolean | null = null;
    const due = d.deps.due;
    d.deps.due = async () => { readFirst ??= d.views.length === 1; return due(); };
    expect(await publishTutorials(d.deps, fresh())).toMatchObject({ published: 1 });
    expect(d.views).toEqual([[CHANNELS.es, 447]]);
    expect(readFirst).toBe(true);
  });

  it('puts the trailer first in its playlist and makes it the channel\'s trailer, without a computer\'s voice', async () => {
    const yt = youtube();
    const d = deps([video('record-a-passage'), video('trailer', { playlist: 'Todos' })], yt);
    expect(await publishTutorials(d.deps, fresh())).toMatchObject({ published: 2, incomplete: 0 });
    const body = (call: string, n: number) => yt.bodies.filter((b) => b.call === call)[n]?.body;
    expect(body('POST /upload/youtube/v3/videos', 0)).toMatchObject({ status: { containsSyntheticMedia: true } });
    expect(body('POST /upload/youtube/v3/videos', 1)).toMatchObject({ status: { containsSyntheticMedia: false } });
    expect(body('POST /youtube/v3/playlistItems', 0)).toEqual({ snippet: { playlistId: 'PLtrad', resourceId: { kind: 'youtube#video', videoId: 'video000001' } } });
    expect(body('POST /youtube/v3/playlistItems', 1)).toEqual({ snippet: { playlistId: 'PLnew', resourceId: { kind: 'youtube#video', videoId: 'video000002' }, position: 0 } });
    // The channel's other settings and look stay as they were, with the trailer named.
    expect(yt.sent).toEqual([{
      id: CHANNELS.es,
      brandingSettings: {
        channel: { keywords: 'LangQuest', country: 'MX', description: channelAbout('es'), unsubscribedTrailer: 'video000002', defaultLanguage: 'es' },
        image: { bannerExternalUrl: 'https://yt3.example/banner' }
      }
    }]);
    // And the look put on the channel is the one with its trailer, so the next run leaves it.
    expect(d.marks).toEqual(['record-a-passage video000001', 'trailer video000002', 'es branded']);
  });

  it('makes a trailer that is up the channel\'s on the next run when that failed, and then leaves it', async () => {
    const yt = youtube();
    const es: Channel = { channelId: CHANNELS.es, language: 'es', branded: await brandOf('es', BANNER), trailer: 'video000009' };
    expect(await publishTutorials(deps([], yt, undefined, [es]).deps, fresh())).toMatchObject({ branded: 1, brandFailed: 0 });
    expect(yt.sent[0]).toMatchObject({ brandingSettings: { channel: { unsubscribedTrailer: 'video000009' } } });
    expect(es.branded).toBe(await brandOf('es', BANNER, 'video000009'));
    const again = youtube();
    await publishTutorials(deps([], again, undefined, [es]).deps, fresh());
    expect(again.sent).toEqual([]);
  });

  it('puts a new version in the old one\'s place and unlists the old one', async () => {
    const yt = youtube();
    const d = deps([video('record-a-passage', { replaces: 'oldvideo001' })], yt);
    expect(await publishTutorials(d.deps, fresh())).toMatchObject({ published: 1, replaced: 1 });
    expect(yt.calls.slice(-5)).toEqual([
      'GET /youtube/v3/playlistItems', 'POST /youtube/v3/playlistItems', 'DELETE /youtube/v3/playlistItems', 'GET /youtube/v3/videos', 'PUT /youtube/v3/videos'
    ]);
  });

  it('stops at YouTube\'s day for the project, keeping why, and leaves the rest for tomorrow', async () => {
    const yt = youtube({ uploads: 1 });
    const d = deps([video('a'), video('b'), video('c')], yt);
    expect(await publishTutorials(d.deps, fresh())).toMatchObject({ published: 1, failed: 1, outOfQuota: true, firstError: 'youtube_quotaExceeded' });
    expect(d.marks).toEqual(['a video000001', 'b failed youtube_quotaExceeded']);
  });

  it('goes on past 100 videos when YouTube allows more, until YouTube refuses or none is left', async () => {
    // The run has no most of its own, so a larger allowance from Google is used in full with no change here (decision 180, amended).
    const many = Array.from({ length: 130 }, (_, i) => video(`v${i}`));
    const more = youtube({ uploads: 120, perChannel: 1_000 });
    expect(await publishTutorials(deps(many, more).deps, fresh())).toMatchObject({ due: 121, published: 120, failed: 1, outOfQuota: true });
    const all = youtube({ uploads: 1_000, perChannel: 1_000 });
    expect(await publishTutorials(deps(many, all).deps, fresh())).toMatchObject({ due: 130, published: 130, failed: 0, outOfQuota: false });
  });

  it('fails only the one video on a rate limit that passes in moments, and goes on with the rest', async () => {
    // A short rate limit is not the project's day: the videos after it, on every channel, still go up.
    const yt = youtube({ rateLimited: 1 });
    const d = deps([video('a'), video('b'), video('c', { language: 'en', channelId: CHANNELS.en })], yt, { [CHANNELS.es]: '1//es', [CHANNELS.en]: '1//en' });
    expect(await publishTutorials(d.deps, fresh())).toMatchObject({ due: 3, published: 2, failed: 1, outOfQuota: false, firstError: 'youtube_rateLimitExceeded' });
    expect(d.marks).toEqual(['a failed youtube_rateLimitExceeded', 'b video000001', 'c video000002']);
  });

  it('leaves a channel at its own day\'s limit to wait, with its videos not failed, and goes on with the others', async () => {
    // Arabic's first morning: ten up, then YouTube took no more on that channel, and the run stopped for every language.
    const yt = youtube({ perChannel: 1 });
    const ar = (tutorial: string) => video(tutorial, { language: 'ar', channelId: CHANNELS.ar });
    const en = (tutorial: string) => video(tutorial, { language: 'en', channelId: CHANNELS.en });
    const d = deps([ar('a'), ar('b'), ar('c'), en('a'), en('b')], yt, { [CHANNELS.ar]: '1//ar', [CHANNELS.en]: '1//en' });
    expect(await publishTutorials(d.deps, fresh())).toMatchObject({
      due: 4, published: 2, failed: 0, channelsFull: 2, outOfQuota: false, firstError: 'youtube_uploadLimitExceeded'
    });
    // Each channel is tried until it is full, and its other videos are left for the next run.
    expect(d.marks).toEqual(['a video000001', 'a video000002']);
    expect(yt.calls.filter((c) => c === 'POST /upload/youtube/v3/videos')).toHaveLength(4);
  });

  describe('a channel full from the day before (LAN-300)', () => {
    // YouTube counts a channel's own limit over the last 24 hours, and each morning's run comes at the same time: on
    // 2026-12-15 the run reached Spanish two seconds before the day-old uploads left Spanish's 24 hours.
    const DAY = 24 * 3_600_000;
    const start = Date.parse('2026-12-15T08:08:00Z');
    const es = (tutorial: string) => video(tutorial, { sha256: tutorial.padEnd(64, '0').replace(/[^0-9a-f]/g, '0') });
    const en = (tutorial: string) => video(tutorial, { language: 'en', channelId: CHANNELS.en });

    /**
     * Spanish's uploads of the day before, `first` ms after this run's start less a day and `apart` ms apart, and a limit
     * of `limit` in any 24 hours; `due` in the order the database gives it.
     */
    function setUp(first: number, count: number, limit: number, apart = 5_000, due = [en('a'), en('b'), es('c1'), es('c2'), es('c3'), es('c4'), es('c5')]) {
      let clock = start;
      const spanish = Array.from({ length: count }, (_, i) => start - DAY + first + i * apart);
      const yt = youtube({ channelFull: (auth) => auth.endsWith('1//es') && spanish.filter((at) => at > clock - DAY).length >= limit });
      const d = deps(due, yt, { [CHANNELS.es]: '1//es', [CHANNELS.en]: '1//en' });
      const waits: number[] = [];
      const published = d.deps.published;
      Object.assign(d.deps, {
        now: () => clock,
        wait: async (ms: number) => { waits.push(ms); clock += ms; },
        // Each upload takes five seconds, and the database keeps when it went up.
        file: async () => {
          clock += 5_000;
          return { body: new Response('video').body!, bytes: 5 };
        },
        published: async (v: Due, id: string | null, failed: string | null) => {
          if (id && v.language === 'es') spanish.push(clock);
          await published(v, id, failed);
        },
        recent: async (): Promise<Recent[]> => spanish.filter((at) => at > clock - DAY).map((at) => ({ channelId: CHANNELS.es, at: new Date(at).toISOString() }))
      });
      return { yt, d, waits, clock: () => clock };
    }

    it('waits for the day-old uploads to leave the channel\'s 24 hours, and then puts its videos up', async () => {
      // Eleven Spanish uploads the day before, from 47 s after this run's start less a day; Spanish is reached after 10 s.
      const { d, waits, clock } = setUp(47_000, 11, 11);
      expect(await publishTutorials(d.deps, fresh())).toMatchObject({ published: 7, failed: 0, channelsFull: 1, outOfQuota: false });
      expect(d.marks).toEqual(['a video000001', 'b video000002', 'c1 video000003', 'c2 video000004', 'c3 video000005', 'c4 video000006', 'c5 video000007']);
      // It waited until 15 s past the oldest one's 24 hours, about a minute, not for the whole day.
      expect(waits.reduce((a, b) => a + b, 0)).toBeLessThan(2 * 60_000);
      expect(clock() - start).toBeLessThan(3 * 60_000);
    });

    it('tries the channel again when its day-old uploads all left its 24 hours while the other languages went up', async () => {
      // 2026-12-17: Spanish came first in the order, a few seconds before the ten uploads of the day before were a day old.
      // Twelve English uploads later, none of them was left in Spanish's 24 hours.
      const english = Array.from({ length: 12 }, (_, i) => en(`e${i}`));
      const { d, yt, clock } = setUp(10_000, 10, 10, 1_000, [es('c1'), es('c2'), es('c3'), ...english]);
      expect(await publishTutorials(d.deps, fresh())).toMatchObject({ published: 15, failed: 0, channelsFull: 1, outOfQuota: false });
      // Spanish's three went up as soon as its room came, between the English uploads.
      const spanish = d.marks.filter((m) => /^c\d video\d+$/.test(m)).map((m) => d.marks.indexOf(m));
      expect(spanish).toHaveLength(3);
      expect(Math.max(...spanish)).toBeLessThan(d.marks.indexOf('e11 video000015'));
      // One refused Spanish upload, then the three, with no wait.
      expect(yt.calls.filter((c) => c === 'POST /upload/youtube/v3/videos')).toHaveLength(16);
      expect(clock() - start).toBeLessThan(2 * 60_000);
    });

    it('tries a full channel again as soon as its room comes, before YouTube\'s day ends on the other channels\' uploads', async () => {
      // 2026-12-19: Arabic put up ten videos in the last minutes of the morning run the day before, so this morning it
      // was full at the start, and its room came one video at a time from a minute in. The other channels kept the run
      // busy until YouTube's units for the day were spent, five minutes in, and Arabic got no video that day.
      const DAY_LIMIT = 10;
      let clock = start;
      const arabic = Array.from({ length: DAY_LIMIT }, (_, i) => start - DAY + 60_000 + i * 25_000);
      const yt = youtube({ uploads: 60, channelFull: (auth) => auth.endsWith('1//ar') && arabic.filter((at) => at > clock - DAY).length >= DAY_LIMIT });
      const others = ['am', 'bn', 'hi', 'ne', 'th', 'tl'] as const;
      // The database's order: each place in the plan, in every language.
      const due = Array.from({ length: 12 }, (_, place) => [
        video(`ar${place}`, { language: 'ar', channelId: CHANNELS.ar }),
        ...others.map((language) => video(`${language}${place}`, { language, channelId: CHANNELS[language] }))
      ]).flat();
      const refresh = Object.fromEntries(['ar', ...others].map((language) => [CHANNELS[language as 'ar'], `1//${language}`]));
      const d = deps(due, yt, refresh);
      const published = d.deps.published;
      Object.assign(d.deps, {
        now: () => clock,
        wait: async (ms: number) => { clock += ms; },
        // Each upload takes five seconds, and the database keeps when it went up.
        file: async () => {
          clock += 5_000;
          return { body: new Response('video').body!, bytes: 5 };
        },
        published: async (v: Due, id: string | null, failed: string | null) => {
          if (id && v.language === 'ar') arabic.push(clock);
          await published(v, id, failed);
        },
        recent: async (): Promise<Recent[]> => arabic.filter((at) => at > clock - DAY).map((at) => ({ channelId: CHANNELS.ar, at: new Date(at).toISOString() }))
      });
      expect(await publishTutorials(d.deps, fresh())).toMatchObject({ published: 60, outOfQuota: true });
      const up = d.marks.filter((m) => / video\d+$/.test(m));
      // From the minute its room came, Arabic caught up the places it missed, and got as many videos as the others.
      expect(up.filter((m) => m.startsWith('ar')).length).toBe(9);
      for (const language of others) expect(up.filter((m) => m.startsWith(language)).length).toBeGreaterThanOrEqual(8);
    });

    it('goes back to a full channel whose videos all came first in the order, as soon as its room comes', async () => {
      // 2026-12-21: Tagalog's videos had none up, so all of them came first in the order. Tagalog put up ten videos
      // two minutes into the morning run the day before, so it was full at the start, and its room came two minutes
      // in. The run had passed Tagalog's place in the list by then, went on with the other channels until YouTube's
      // units for the day were spent, five minutes in, and Tagalog got no video that day.
      const DAY_LIMIT = 10;
      let clock = start;
      const tagalog = Array.from({ length: DAY_LIMIT }, (_, i) => start - DAY + 100_000 + i * 3_000);
      const yt = youtube({ uploads: 60, channelFull: (auth) => auth.endsWith('1//tl') && tagalog.filter((at) => at > clock - DAY).length >= DAY_LIMIT });
      const others = ['am', 'ar', 'bn', 'hi', 'ne', 'th'] as const;
      // The database's order: the videos with nothing up first, then each place in the plan, in every language.
      const due = [
        ...Array.from({ length: 12 }, (_, place) => video(`tl${place}`, { language: 'tl', channelId: CHANNELS.tl })),
        ...Array.from({ length: 12 }, (_, place) => others.map((language) => video(`${language}${place}`, { language, channelId: CHANNELS[language] }))).flat()
      ];
      const refresh = Object.fromEntries(['tl', ...others].map((language) => [CHANNELS[language as 'tl'], `1//${language}`]));
      const d = deps(due, yt, refresh);
      const published = d.deps.published;
      Object.assign(d.deps, {
        now: () => clock,
        wait: async (ms: number) => { clock += ms; },
        // Each upload takes five seconds, and the database keeps when it went up.
        file: async () => {
          clock += 5_000;
          return { body: new Response('video').body!, bytes: 5 };
        },
        published: async (v: Due, id: string | null, failed: string | null) => {
          if (id && v.language === 'tl') tagalog.push(clock);
          await published(v, id, failed);
        },
        recent: async (): Promise<Recent[]> => tagalog.filter((at) => at > clock - DAY).map((at) => ({ channelId: CHANNELS.tl, at: new Date(at).toISOString() }))
      });
      expect(await publishTutorials(d.deps, fresh())).toMatchObject({ published: 60, outOfQuota: true });
      const up = d.marks.filter((m) => / video\d+$/.test(m));
      // From the minute its room came, Tagalog got its videos before the other channels went on.
      expect(up.filter((m) => m.startsWith('tl')).length).toBe(DAY_LIMIT);
      expect(up.length).toBe(60);
    });

    it('leaves the channel for the next run when its room comes later than the wait allows', async () => {
      // The uploads that fill it went up an hour after this time the day before.
      const { d, waits } = setUp(3_600_000, 11, 11);
      expect(await publishTutorials(d.deps, fresh())).toMatchObject({ published: 2, channelsFull: 1 });
      expect(d.marks).toEqual(['a video000001', 'b video000002']);
      expect(waits).toEqual([]);
    });

    it('waits 15 minutes at most in all, however the room comes', async () => {
      // The day before's Spanish uploads went up ten minutes apart: one room after about a minute, the next ten minutes later.
      const { d, waits } = setUp(47_000, 11, 11, 10 * 60_000);
      expect(await publishTutorials(d.deps, fresh())).toMatchObject({ published: 4, channelsFull: 1 });
      expect(d.marks).toEqual(['a video000001', 'b video000002', 'c1 video000003', 'c2 video000004']);
      expect(waits.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(15 * 60_000);
    });

    it('waits once only when YouTube still finds the channel full after its room came', async () => {
      // YouTube counts uploads the database does not know (by hand in YouTube Studio): room never comes.
      const { yt, d, waits } = setUp(47_000, 11, 1);
      expect(await publishTutorials(d.deps, fresh())).toMatchObject({ published: 2, channelsFull: 1 });
      expect(d.marks).toEqual(['a video000001', 'b video000002']);
      expect(waits.length).toBeGreaterThan(0);
      expect(yt.calls.filter((c) => c === 'POST /upload/youtube/v3/videos')).toHaveLength(4);
    });
  });

  describe('says the run did all it could when it stopped only at YouTube\'s day (LAN-295)', () => {
    const es = async (): Promise<Channel> => ({ channelId: CHANNELS.es, language: 'es', branded: await brandOf('es', BANNER) });
    const upOn = (youtubeId: string): Up => ({ tutorial: 'record-a-passage', language: 'es', channelId: CHANNELS.es, playlist: 'Traductores', position: 1, youtubeId, older: [] });

    it('a morning run: up to the units, then a playlist place YouTube refused', async () => {
      const yt = youtube({ unitsOutAt: 'POST /youtube/v3/playlistItems' });
      const report = await publishTutorials(deps([video('a'), video('b')], yt).deps, fresh());
      expect(report).toMatchObject({ published: 1, incomplete: 1, failed: 0, outOfQuota: true, dayEnded: 1, firstError: 'youtube_quotaExceeded' });
      expect(publishOutcome(report, false, false)).toBe('ok');
    });

    it('a run after the day was spent: the channel\'s playlists could not even be read', async () => {
      const yt = youtube({ unitsOutAt: 'GET /youtube/v3/playlists' });
      const report = await publishTutorials(deps([video('a')], yt, undefined, [await es()], [upOn('video000009')]).deps, fresh());
      expect(report).toMatchObject({ published: 0, incomplete: 1, outOfQuota: true, dayEnded: 1 });
      expect(publishOutcome(report, false, false)).toBe('ok');
    });

    it('an upload YouTube refused for the day, and a channel at its own limit', async () => {
      const spent = await publishTutorials(deps([video('a'), video('b')], youtube({ uploads: 1 })).deps, fresh());
      expect(spent).toMatchObject({ published: 1, failed: 1, dayEnded: 1 });
      expect(publishOutcome(spent, false, false)).toBe('ok');
      const full = await publishTutorials(deps([video('a'), video('b')], youtube({ perChannel: 1 })).deps, fresh());
      expect(full).toMatchObject({ published: 1, channelsFull: 1, dayEnded: 0 });
      expect(publishOutcome(full, false, false)).toBe('ok');
    });

    it('but not when something failed before the day ran out, or the run was cut off or threw', async () => {
      const yt = youtube({ tokenRefused: 'invalid_grant', uploads: 0 });
      const refused = await publishTutorials(deps([video('a')], yt).deps, fresh());
      expect(refused).toMatchObject({ failed: 1, dayEnded: 0 });
      expect(publishOutcome(refused, false, false)).toBe('partial');
      const both = { ...fresh(), published: 3, failed: 2, outOfQuota: true, dayEnded: 1 };
      expect(publishOutcome(both, false, false)).toBe('partial');
      expect(publishOutcome({ ...fresh(), published: 2 }, false, true)).toBe('partial');
      expect(publishOutcome({ ...fresh(), published: 2 }, true, false)).toBe('partial');
      expect(publishOutcome(fresh(), true, false)).toBe('error');
      expect(publishOutcome({ ...fresh(), published: 2 }, false, false)).toBe('ok');
    });
  });

  it('fails a channel whose token Google took back, and goes on with the others', async () => {
    const yt = youtube({ tokenRefused: 'invalid_grant' });
    const d = deps([video('a'), video('b', { language: 'en', channelId: CHANNELS.en })], yt, { [CHANNELS.es]: '1//es' });
    expect(await publishTutorials(d.deps, fresh())).toMatchObject({ published: 0, failed: 2, outOfQuota: false });
    expect(d.marks).toEqual(['a failed youtube_invalid_grant', 'b failed youtube_not_connected']);
  });

  it('puts up videos chosen while it runs, and tries each version once a run', async () => {
    const yt = youtube();
    const answers = [[video('a')], [video('a'), video('b', { sha256: 'b'.repeat(64) })]];
    const d = deps([], yt);
    let asked = 0;
    d.deps.due = async () => answers[Math.min(asked++, answers.length - 1)]!;
    expect(await publishTutorials(d.deps, fresh())).toMatchObject({ due: 2, published: 2 });
    expect(d.marks).toEqual(['a video000001', 'b video000002']);
    expect(asked).toBe(3);
  });

  it('first puts each channel\'s description, language, banner and home page on, once, and counts its held comments', async () => {
    const rows: Section[] = [];
    const yt = youtube({ sections: rows });
    const es: Channel = { channelId: CHANNELS.es, language: 'es', branded: null };
    const d = deps([video('record-a-passage')], yt, undefined, [es]);
    expect(await publishTutorials(d.deps, fresh())).toMatchObject({ branded: 1, brandFailed: 0, held: 3, published: 1, homed: 1, homeWhy: ['es row 0: missing', 'es row 1: missing', 'es row 2: missing'] });
    // The second read of the channel is its views, for the upload order.
    expect(yt.calls.slice(1, 10)).toEqual([
      'GET /youtube/v3/channels', 'POST /upload/youtube/v3/channelBanners/insert', 'PUT /youtube/v3/channels', 'GET /youtube/v3/channels',
      'GET /youtube/v3/playlists', 'GET /youtube/v3/channelSections', 'POST /youtube/v3/channelSections', 'POST /youtube/v3/channelSections', 'POST /youtube/v3/channelSections'
    ]);
    // The other 15 channels in two rows of 8 and 7, then its one playlist so far (decisions.md 191).
    expect(rows.map((r) => [r.snippet.type, r.snippet.position, r.contentDetails.playlists ?? r.contentDetails.channels!.length])).toEqual([
      ['multipleChannels', 0, 8], ['multipleChannels', 1, 7], ['singlePlaylist', 2, ['PLtrad']]
    ]);
    // Its other settings kept; its name, which only Google's account pages change, left out.
    expect(yt.sent[0]).toEqual({
      id: CHANNELS.es,
      brandingSettings: { channel: { keywords: 'LangQuest', country: 'MX', description: channelAbout('es'), defaultLanguage: 'es' }, image: { bannerExternalUrl: 'https://yt3.example/banner' } }
    });
    expect(d.marks).toEqual(['es branded', 'es held 3', 'record-a-passage video000001']);
    expect(es.branded).toBe(await brandOf('es', BANNER));

    expect(es.home).toMatch(/^[0-9a-f]{64}$/);

    // The next run changes nothing on the channel and does not read its home page: its rows are the ones last put
    // there (on 2026-12-16 putting every row of 16 home pages again took 6,116 of the day's 9,781 units). It counts again.
    const again = youtube({ sections: rows });
    expect(await publishTutorials(deps([], again, undefined, [es]).deps, fresh())).toMatchObject({ homed: 0, homeWhy: [] });
    expect(again.calls).toEqual([
      'POST https://oauth2.googleapis.com/token', 'GET /youtube/v3/channels', 'GET /youtube/v3/playlists', 'GET /youtube/v3/commentThreads', 'GET /youtube/v3/commentThreads'
    ]);

    // Even when YouTube answers the rows otherwise than they were put (here: in another order), a run puts them only once.
    rows.reverse();
    const third = youtube({ sections: rows });
    expect(await publishTutorials(deps([], third, undefined, [es]).deps, fresh())).toMatchObject({ homed: 0 });
    expect(third.calls.filter((c) => c.includes('channelSections'))).toEqual([]);
  });

  it('gives a playlist the run made its row on the home page before the run ends (decision 192)', async () => {
    const rows: Section[] = [];
    const yt = youtube({ sections: rows });
    const es: Channel = { channelId: CHANNELS.es, language: 'es', branded: await brandOf('es', BANNER) };
    const d = deps([video('do-a-check', { playlist: 'Revisores y consultores' })], yt, undefined, [es]);
    expect(await publishTutorials(d.deps, fresh())).toMatchObject({ published: 1, incomplete: 0, firstError: null });
    expect(rows.map((r) => r.contentDetails.playlists ?? 'channels')).toEqual(['channels', 'channels', ['PLtrad'], ['PLnew']]);
    // A run that made none does not read the home page: its rows are the ones last put there.
    expect(es.home).toMatch(/^[0-9a-f]{64}$/);
    const again = youtube({ sections: rows, lists: yt.lists });
    await publishTutorials(deps([video('record-a-passage')], again, undefined, [es]).deps, fresh());
    expect(again.calls.filter((c) => c.includes('channelSections'))).toEqual([]);
  });

  it('puts a channel\'s description and banner on without its language when YouTube refuses the language', async () => {
    const yt = youtube({ brandRefused: 'es' });
    const es: Channel = { channelId: CHANNELS.es, language: 'es', branded: null };
    const d = deps([], yt, undefined, [es]);
    expect(await publishTutorials(d.deps, fresh())).toMatchObject({ branded: 1, brandFailed: 0 });
    expect(yt.sent).toEqual([
      { id: CHANNELS.es, brandingSettings: { channel: { keywords: 'LangQuest', country: 'MX', description: channelAbout('es'), defaultLanguage: 'es' }, image: { bannerExternalUrl: 'https://yt3.example/banner' } } },
      { id: CHANNELS.es, brandingSettings: { channel: { keywords: 'LangQuest', country: 'MX', description: channelAbout('es') }, image: { bannerExternalUrl: 'https://yt3.example/banner' } } }
    ]);
  });

  it('puts them on without the channel\'s own settings when YouTube refuses one of those too, and says which field it refused', async () => {
    // Why: YouTube refused Hausa's channel with its language and without it (2026-10-29).
    const yt = youtube({ brandRefused: 'es', fieldRefused: 'keywords' });
    const es: Channel = { channelId: CHANNELS.es, language: 'es', branded: null };
    expect(await publishTutorials(deps([], yt, undefined, [es]).deps, fresh())).toMatchObject({ branded: 1, brandFailed: 0 });
    expect(yt.sent.map((b) => (b as { brandingSettings: { channel: object } }).brandingSettings.channel)).toEqual([
      { keywords: 'LangQuest', country: 'MX', description: channelAbout('es'), defaultLanguage: 'es' },
      { keywords: 'LangQuest', country: 'MX', description: channelAbout('es') },
      { description: channelAbout('es') }
    ]);
    const refused = youtube({ fieldRefused: 'description' });
    const d = deps([], refused, undefined, [{ ...es, branded: null }]);
    expect(await publishTutorials(d.deps, fresh())).toMatchObject({ branded: 0, brandFailed: 1, firstError: 'youtube_brandingValidationError' });
    expect(refused.sent).toHaveLength(3);
    expect(d.marks).toEqual(['es failed youtube_brandingValidationError:brandingSettings.channel.description']);
  });

  it('leaves a channel alone when its token is for another, and still puts the videos up', async () => {
    const yt = youtube({ channel: CHANNELS.pt });
    const d = deps([video('record-a-passage')], yt, undefined, [{ channelId: CHANNELS.es, language: 'es', branded: null }]);
    expect(await publishTutorials(d.deps, fresh())).toMatchObject({ branded: 0, brandFailed: 1, published: 1, firstError: 'youtube_wrong_channel' });
    expect(yt.sent).toEqual([]);
    expect(d.marks).toEqual(['es failed youtube_wrong_channel', 'record-a-passage video000001']);
  });

  it('makes a playlist without its language when YouTube refuses the language for one', async () => {
    // Why: the Hausa channel never got a playlist, and the run of 2026-11-02 first failed with localizationValidationError.
    const yt = youtube({ playlistLanguageRefused: true });
    const d = deps([video('do-a-check', { playlist: 'Revisores y consultores' })], yt);
    expect(await publishTutorials(d.deps, fresh())).toMatchObject({ published: 1, incomplete: 0, firstError: null });
    expect(yt.bodies.filter((b) => b.call === 'POST /youtube/v3/playlists').map((b) => b.body)).toEqual([
      { snippet: { title: 'Revisores y consultores', defaultLanguage: 'es' }, status: { privacyStatus: 'public' } },
      { snippet: { title: 'Revisores y consultores' }, status: { privacyStatus: 'public' } }
    ]);
    expect(yt.bodies.find((b) => b.call === 'POST /youtube/v3/playlistItems')?.body).toMatchObject({ snippet: { playlistId: 'PLnew' } });
  });

  describe('puts each channel\'s playlists in order before its uploads', () => {
    const es = async (): Promise<Channel> => ({ channelId: CHANNELS.es, language: 'es', branded: await brandOf('es', BANNER) });
    const up = (tutorial: string, position: number, youtubeId: string, older: string[] = [], playlist = 'Traductores'): Up =>
      ({ tutorial, language: 'es', channelId: CHANNELS.es, playlist, position, youtubeId, older });
    const all = [up('trailer', 0, 'Tr41l3r_es0'), up('a', 1, 'aaaaaaaaaa1', ['aaaaaaaaaa0']), up('b', 2, 'bbbbbbbbbb1'), up('c', 3, 'cccccccccc1')];

    it('puts a video an upload left out in its place, takes an old version\'s entry out and unlists an old version still showing', async () => {
      const entries = { PLtrad: ['Tr41l3r_es0', 'aaaaaaaaaa0', 'cccccccccc1'] };
      const yt = youtube({ entries, shown: ['aaaaaaaaaa0'] });
      expect(await publishTutorials(deps([], yt, undefined, [await es()], all).deps, fresh())).toMatchObject({ tidied: 4, incomplete: 0, firstError: null });
      expect(entries.PLtrad).toEqual(['Tr41l3r_es0', 'aaaaaaaaaa1', 'bbbbbbbbbb1', 'cccccccccc1']);
      expect(yt.bodies.filter((b) => b.call === 'POST /youtube/v3/playlistItems').map((b) => b.body)).toEqual([
        { snippet: { playlistId: 'PLtrad', resourceId: { kind: 'youtube#video', videoId: 'aaaaaaaaaa1' }, position: 1 } },
        { snippet: { playlistId: 'PLtrad', resourceId: { kind: 'youtube#video', videoId: 'bbbbbbbbbb1' }, position: 2 } }
      ]);
      // The old version unlisted, with its line to the new one.
      expect(yt.bodies.find((b) => b.call === 'PUT /youtube/v3/videos')?.body).toMatchObject({
        status: { privacyStatus: 'unlisted' }, snippet: { description: expect.stringContaining('https://youtu.be/aaaaaaaaaa1') as unknown }
      });
    });

    it('only looks at a channel already in order', async () => {
      const yt = youtube({ entries: { PLtrad: ['Tr41l3r_es0', 'aaaaaaaaaa1', 'bbbbbbbbbb1', 'cccccccccc1'] } });
      expect(await publishTutorials(deps([], yt, undefined, [await es()], all).deps, fresh())).toMatchObject({ tidied: 0, incomplete: 0, firstError: null });
      expect(yt.calls.filter((c) => !c.startsWith('GET') && /playlist|videos/.test(c))).toEqual([]);
      expect(yt.calls.filter((c) => c === 'GET /youtube/v3/playlistItems' || c === 'GET /youtube/v3/videos')).toHaveLength(2);
    });

    it('makes the playlist a channel never got, puts its videos in, and gives it its row on the home page', async () => {
      const rows: Section[] = [];
      const entries: Record<string, string[]> = {};
      const yt = youtube({ entries, sections: rows, playlistLanguageRefused: true });
      const check = [up('do-a-check', 5, 'dddddddddd1', [], 'Revisores y consultores'), up('answer-feedback', 6, 'eeeeeeeeee1', [], 'Revisores y consultores')];
      expect(await publishTutorials(deps([], yt, undefined, [await es()], check).deps, fresh())).toMatchObject({ tidied: 2, incomplete: 0, firstError: null });
      expect(entries['PLnew']).toEqual(['dddddddddd1', 'eeeeeeeeee1']);
      expect(rows.map((r) => r.contentDetails.playlists ?? 'channels')).toEqual(['channels', 'channels', ['PLtrad'], ['PLnew']]);
    });

    it('counts a channel it could not put in order, and goes on', async () => {
      const yt = youtube({ entries: { PLtrad: [] }, shown: ['aaaaaaaaaa0'] });
      const d = deps([video('record-a-passage')], yt, undefined, [await es()], all);
      const failing = d.deps.fetcher;
      d.deps.fetcher = async (input: string, init?: RequestInit) =>
        input.includes('/videos?part=status') ? Response.json({ error: { errors: [{ reason: 'backendError' }] } }, { status: 503 }) : failing(input, init);
      expect(await publishTutorials(d.deps, fresh())).toMatchObject({ incomplete: 1, published: 1, firstError: 'youtube_backendError' });
    });
  });

  it('leaves a channel Google no longer lets in, and says why', async () => {
    const d = deps([], youtube({ tokenRefused: 'invalid_grant' }), undefined, [{ channelId: CHANNELS.es, language: 'es', branded: 'f'.repeat(64) }]);
    expect(await publishTutorials(d.deps, fresh())).toMatchObject({ branded: 0, brandFailed: 1, held: 0, firstError: 'youtube_invalid_grant' });
    expect(d.marks).toEqual(['es failed youtube_invalid_grant']);
  });
});
