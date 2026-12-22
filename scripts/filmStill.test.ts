import { describe, expect, it } from 'vitest';
import { filmStillOf, filmUrl, stillArgs } from './film-still.mjs';
import { cardOf } from './user-issues-fix.mjs';

// The picture before on the card of an issue about a video that shows an old screen (Caleb Koster, 2026-12-21, LAN-295).
describe('the still of a published film', () => {
  it('takes a language, a video and a second', () => {
    expect(filmStillOf({ language: 'en', tutorial: 'record-a-passage', seconds: 16 })).toEqual({ language: 'en', tutorial: 'record-a-passage', seconds: 16 });
    expect(filmStillOf({ language: 'zh-Hans', tutorial: 'how-langquest-works', seconds: '12.34' })).toEqual({ language: 'zh-Hans', tutorial: 'how-langquest-works', seconds: 12.3 });
    expect(filmUrl({ language: 'en', tutorial: 'record-a-passage' })).toBe('https://next.langquest.org/v/en/record-a-passage.mp4');
  });
  it('refuses anything else, so nothing else reaches the address or ffmpeg', () => {
    for (const bad of [null, [], 'en', { language: 'en/../x', tutorial: 'a', seconds: 1 }, { language: 'en', tutorial: '../a', seconds: 1 },
      { language: 'en', tutorial: 'A b', seconds: 1 }, { language: 'en', tutorial: 'a', seconds: -1 }, { language: 'en', tutorial: 'a', seconds: 99999 },
      { language: 'en', tutorial: 'a', seconds: 'soon' }, { language: 'en', tutorial: 'a' }]) expect(filmStillOf(bad)).toBeNull();
  });
  it('saves one frame', () => {
    expect(stillArgs('/t/film.mp4', 16, '/p/before.jpg')).toEqual(['-v', 'error', '-y', '-ss', '16', '-i', '/t/film.mp4', '-frames:v', '1', '-vf', "scale='min(1280,iw)':-2", '-q:v', '3', '/p/before.jpg']);
  });
});

describe('the words under the pictures on the card', () => {
  it('keeps them, one line each', () => {
    const card = cardOf({ problem: 'Translators see an old page in the video.', solution: 'Film the video again.', beforeSays: 'What translators see in the video now.', afterSays: 'What the app shows since Dec 18.' });
    expect(card).toMatchObject({ beforeSays: 'What translators see in the video now.', afterSays: 'What the app shows since Dec 18.' });
    expect(cardOf({ problem: 'A.', solution: 'B.' })).not.toHaveProperty('beforeSays');
  });
});
