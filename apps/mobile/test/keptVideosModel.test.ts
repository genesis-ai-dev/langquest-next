import { describe, expect, it } from 'vitest';
import type { DictionaryEntry } from '@langquest-next/core';
import { guideFilmsOf, sameFilmsOnce, shareOfRoom, videoCost, videoFilesOf, videosDownload } from '../src/study/keptVideosModel';

const h = (c: string) => c.repeat(64);
const film = (id: string, low: string, bytes: number, seconds: number, poster?: string): DictionaryEntry =>
  ({ id, headword: id, body: '', video: { url: `https://x/${id}.mp4`, lowHash: h(low), lowBytes: bytes, seconds, ...(poster ? { poster } : {}) } });

describe('a passage\'s videos', () => {
  it('takes the films its guides show that have a phone copy, each once, and never a film kept whole', () => {
    const guide = (media: { kind: string; file?: { hash: string; format: string }; noPhoneCopy?: boolean; poster?: string; seconds?: number; bytes?: number }[]) => ({ resources: [{ media }] });
    const files = guideFilmsOf([
      guide([
        { kind: 'photo', file: { hash: h('p'), format: 'jpg' } },
        { kind: 'video', file: { hash: h('a'), format: 'mp4' }, poster: h('d'), seconds: 67, bytes: 3_200_000 },
        { kind: 'video', file: { hash: h('w'), format: 'mov' }, noPhoneCopy: true },
        { kind: 'video' }
      ]),
      guide([{ kind: 'video', file: { hash: h('a'), format: 'mp4' } }])
    ]);
    expect(files).toEqual([{ hash: h('a'), format: 'mp4', bytes: 3_200_000, seconds: 67, poster: h('d') }]);
    // A film a dictionary and a guide both show is one file.
    const fromDict = videoFilesOf([film('a', 'a', 3_200_000, 67)]);
    expect(sameFilmsOnce(fromDict, files).map((f) => f.hash)).toEqual([h('a')]);
  });

  it('names each phone copy once, with its still picture when that is a hash', () => {
    const files = videoFilesOf([film('a', 'a', 100, 60, h('d')), film('a-fr', 'a', 100, 60), film('b', 'b', 50, 30, 'https://x/b.jpg'), null,
      { id: 'c', headword: 'c', body: 'no film' }]);
    expect(files).toEqual([
      { hash: h('a'), format: 'mp4', bytes: 100, seconds: 60, poster: h('d') },
      { hash: h('b'), format: 'mp4', bytes: 50, seconds: 30 }
    ]);
  });

  it('counts a book\'s videos once, and leaves out of the size those already here', () => {
    const a = { hash: h('a'), format: 'mp4' as const, bytes: 100, seconds: 60 };
    const b = { hash: h('b'), format: 'mp4' as const, bytes: 50, seconds: 30 };
    const cost = videoCost(new Map([['u1', [a, b]], ['u2', [a]]]), (x) => x === h('b'));
    expect(cost).toEqual({ count: 2, seconds: 90, bytes: 100 });
  });

  it('downloads as the admin chose, and where each person chooses, on until they turn it off', () => {
    expect(videosDownload('always', false)).toBe(true);
    expect(videosDownload('never', true)).toBe(false);
    expect(videosDownload('person', null)).toBe(true);
    expect(videosDownload(undefined, false)).toBe(false);
  });

  it('says the part of the room a download takes, at least 1% when it takes any', () => {
    expect(shareOfRoom(33e6, 1.2e9)).toBe(3);
    expect(shareOfRoom(1e3, 1.2e9)).toBe(1);
    expect(shareOfRoom(0, 1.2e9)).toBe(0);
    expect(shareOfRoom(5e9, 1e9)).toBe(100);
    expect(shareOfRoom(1, null)).toBeNull();
  });
});
