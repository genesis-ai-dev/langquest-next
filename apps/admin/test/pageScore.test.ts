import { describe, expect, it } from 'vitest';
import { SCORE_SCRIPT } from '../src/pageScore';
import type { UploadScore, VideoRow } from '../src/sources/videos';

// The upload score on the dashboard (docs/decisions/2026-12-28-the-upload-order-is-a-score.md), as it runs in the page.
type Row = Pick<VideoRow, 'tutorial' | 'language' | 'title' | 'score'>;
const score = (over: Partial<UploadScore>): UploadScore => ({ place: 1, first: false, wrong: 3, why: null, rated: true, views: 58, score: 177, ...over });
const row = (tutorial: string, s?: UploadScore): Row => ({ tutorial, language: 'sw', title: tutorial, ...(s ? { score: s } : {}) });

function page(videos: Row[]) {
  return new Function('VIDEOS', `
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => '&#' + c.charCodeAt(0) + ';'), num = String, languageName = String, videoName = (t) => esc(t);
    const table = (cols, rows) => rows.map((r) => cols.map((c) => c.v(r)).join(' | ')).join('\\n');
    ${SCORE_SCRIPT}; return { scoreTag, scoreLine, scoreList, scoreExplain, scoreOf };`)({ videos }) as {
    scoreTag(v: Row | null): string; scoreLine(v: Row): string; scoreList(d: { videos: Row[] }): string; scoreExplain(): string; scoreOf(t: string, l: string): Row | null;
  };
}

describe('the upload score on the dashboard', () => {
  it('says a video\'s place, its score, what the score is made of and why', () => {
    const v = row('a', score({ place: 4, why: 'The light is on the <wrong> button.' })), p = page([v]);
    expect(p.scoreTag(v)).toContain('Upload place 4, score 177');
    expect(p.scoreTag(v)).toContain('3 × (58 views + 1) = 177');
    expect(p.scoreLine(v)).toContain('Not true. The light is on the &#60;wrong&#62; button.');
    expect(p.scoreTag(row('b'))).toBe('');
    expect(p.scoreTag(null)).toBe('');
    expect(p.scoreOf('a', 'sw')).toBe(v);
    expect(p.scoreOf('a', 'en')).toBeNull();
  });

  it('says when Claude has not compared yet, when YouTube has nothing, and when no upload comes', () => {
    const p = page([]);
    expect(p.scoreLine(row('a', score({ rated: false })))).toContain('Claude has not compared it yet');
    expect(p.scoreLine(row('a', score({ wrong: 1, rated: false, score: 59 })))).toContain('so 1 counts until then');
    const first = p.scoreLine(row('a', score({ first: true, wrong: null, score: null })));
    expect(first).toContain('goes before every other film');
    expect(first).not.toContain('null');
    expect(p.scoreTag(row('a', score({ place: null, wrong: 0, score: 0, why: 'Both films show the same.' })))).toContain('Score 0: no upload');
  });

  it('lists the films in the upload order under the formula, its reason and its decision', () => {
    const videos = [row('later', score({ place: 2 })), row('same', score({ place: null, wrong: 0, score: 0 })), row('next', score({ place: 1, first: true, wrong: null, score: null })), row('up')];
    const html = page(videos).scoreList({ videos });
    expect(html).toContain('Score = W × (V + 1)');
    expect(html).toContain('Cost of Delay');
    expect(html).toContain('/docs/decisions/2026-12-28-the-upload-order-is-a-score.md');
    expect(html.indexOf('<b>next</b>')).toBeGreaterThan(0);
    expect(html.indexOf('<b>next</b>')).toBeLessThan(html.indexOf('<b>later</b>'));
    expect(html).not.toContain('<b>same</b>');
    expect(html).toContain('1 more film has W = 0');
    expect(page([]).scoreList({ videos: [] })).toBe('');
  });
});
