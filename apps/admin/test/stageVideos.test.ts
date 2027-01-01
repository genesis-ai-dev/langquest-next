import { describe, expect, it, vi } from 'vitest';
import { MORE_LOGIC } from '../src/pageMore';
import { SV_CSS, SV_SCRIPT } from '../src/pageStageVideos';
import { VS_LOGIC } from '../src/pageVideoStages';
import { videoStages, type VideoStages } from '../src/sources/videoStages';
import type { StatusFile, VideoRow } from '../src/sources/videos';

// The limits of a flow that stays as it is: the approved one changes with no code (testFlow.ts).
vi.mock('../../../scripts/flow.json', () => import('../../../scripts/testFlow.json'));

// The buttons of the video stages on the Videos and issues map
// (docs/decisions/2026-12-26-one-map-for-the-videos-and-the-issues.md), as they run in the dashboard's page.

const NOW = Date.now(), AT = new Date(NOW - 7_200_000).toISOString();
const row = (tutorial: string, keys: [string, 'bad' | 'info'][], title = tutorial): VideoRow => ({ tutorial, language: 'en', title, marks: [], youtube: null,
  film: { madeAt: AT, why: null, causes: [], up: false }, states: keys.map(([key, level]) => ({ key, text: key, level })) as VideoRow['states'] });

interface Board { videos: VideoRow[]; admin: Record<string, unknown>[]; changes: unknown[]; stages: VideoStages }
interface Button { dataset: { video: string } }
interface SvHost { css: string; run(s: string): string; now(s: string): string; past(s: string): string; problem(s: string, id: string): { words: string; picture: string } | null; press(b: Button): Promise<boolean> }

const board = (admin: Record<string, unknown>[] = []): Board => {
  const videos = [row('held', [['held', 'bad'], ['slotted', 'info']], 'Held <b>'), row('ask', [['approve', 'info']])];
  const stages = videoStages({ videos, films: [], suggestions: [], status: { en: { language: 'en', at: AT, videos: [] } as unknown as StatusFile }, read: null, review: null, filming: null, found: {} }, NOW);
  return { videos, admin, changes: [], stages };
};

/** The page's part with the few functions of the page that it uses, and what it sent and said. */
function run(data: Board | null, answer: () => Promise<unknown> = async () => ({ result: 'started' })) {
  const sent: unknown[] = [], said: string[] = [], opened: string[] = [];
  const page = { sent, said, opened,
    perform: async (action: unknown, _button: unknown, opts: { tell(text: string): void }) => { sent.push(action); const body = await answer(); opts.tell(body ? 'Started.' : 'Refused.'); return body; } };
  const host = new Function('VIDEOS', 'page', `
    ${MORE_LOGIC}
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => '&#' + c.charCodeAt(0) + ';'), num = String, results = {}, withSends = (d) => d, claudeLimit = () => null, limitWhen = () => '';
    const vsClock = () => '1:00 PM', vsFilms = () => '', vsLooks = () => false, ytDate = String, languageName = String, when = String, SV_CSS = '', setTimeout = () => 0;
    const outLink = (href, words) => '<a href="' + esc(href) + '">' + words + '</a>', videoTabs = (d) => ({ you: d.admin.filter((a) => a.who === 'you') }), onSquare = (a, v) => a.tutorial === v.tutorial;
    const detailParts = (t) => [String(t)], firstSaid = String, filmStill = (h) => '<video data-still="' + esc(h) + '">', vsSeen = null;
    const lnOpen = (kind, id) => page.opened.push(kind + ' ' + id), perform = page.perform, reread = () => {}, smOn = { editor: { say: (t) => page.said.push(t) } };
    ${VS_LOGIC}; ${SV_SCRIPT}; return svHost;`)(data, page) as SvHost;
  return { host, ...page };
}
const press = (host: SvHost, video: string) => host.press({ dataset: { video } });

describe('the buttons of the video stages on the map', () => {
  it('has Run now where work waits, no words where nothing waits, and nothing for a stage of the issues', () => {
    const { host } = run(board([{ who: 'you', tutorial: 'ask', title: 'Q', detail: 'Which word?' }]));
    expect(host.run('look')).toContain('data-video="run look"');
    expect(host.run('vperson')).toContain('data-video="tab you"');
    expect(host.run('change')).toBe('');
    expect(host.now('change')).toContain('No video waits');
    for (const f of [host.run, host.now, host.past]) expect(f('fix')).toBe('');
    // Before the page has read the videos.
    expect(run(null).host.run('look')).toBe('');
  });

  it('starts a stage one time, and answers in the map', async () => {
    const { host, sent, said } = run(board());
    expect(await press(host, 'run look')).toBe(false);
    expect(sent).toEqual([{ kind: 'tutorial-start', what: 'look' }]);
    expect(said).toEqual(['Started.']);
    expect(host.run('look')).toContain('Starts soon');
    expect(host.run('look')).not.toContain('<button');
    await press(host, 'run tube');
    expect(sent[1]).toEqual({ kind: 'run', key: 'tutorial-publish' });
  });

  it('gives the button back when the start is refused', async () => {
    const { host, said } = run(board(), async () => undefined);
    await press(host, 'run look');
    expect(said).toEqual(['Refused.']);
    expect(host.run('look')).toContain('<button');
  });

  it('sets a number by its steps, says that the map changed, and stops at the limit', async () => {
    const data = board(), { host, sent } = run(data);
    const from = data.stages.settings.lookFilms;
    expect(await press(host, 'set lookFilms 1')).toBe(true);
    expect(sent).toHaveLength(1);
    expect((sent[0] as { value: number }).value).toBeGreaterThan(from);
    data.stages.settings.filmLanguages = 1;
    expect(host.now('film')).toContain('data-video="set filmLanguages -1" disabled');
    expect(await press(host, 'set filmLanguages -1')).toBe(false);
    expect(sent).toHaveLength(1);
  });

  it('shows the problem of a video that waits: what stopped its film, or the card a person must answer', () => {
    const data = board([{ who: 'you', tutorial: 'ask', title: 'Q', detail: 'Which word?', pictures: [{ picture: 'x"y.jpg', ring: [0.1, 0.2, 0.3, 0.4] }] }]);
    data.stages.found[0] = { picture: null, said: 'The button is not there', film: '/api/tutorials/en/a/f.mp4' };
    const { host, opened } = run(data);
    expect(host.problem('look', 'held/en')).toMatchObject({ words: 'The button is not there', picture: expect.stringContaining('data-still="/api/tutorials/en/a/f.mp4#t=3"') });
    const card = host.problem('vperson', 'ask/en')!;
    expect(card.words).toBe('Which word?');
    expect(card.picture).toContain('/api/tutorial-pictures/x%22y.jpg');
    expect(card.picture).toContain('data-ring="0.1000,0.2000,0.3000,0.4000"');
    // The filming and YouTube have no problem to show.
    expect(host.problem('film', 'held/en')).toBeNull();
    expect(host.problem('look', 'gone/en')).toBeNull();
    void press(host, 'open held/en');
    expect(opened).toEqual(['vsvideo held/en']);
  });

  it('lists the videos on YouTube by language, escaped, and has no inline style', () => {
    const html = run(board()).host.past('youtube');
    expect(html).toContain('Not on YouTube yet (2)');
    expect(html).toContain('Held &#60;b&#62;');
    expect(html + SV_SCRIPT + SV_CSS).not.toMatch(/ style="/);
  });
});
