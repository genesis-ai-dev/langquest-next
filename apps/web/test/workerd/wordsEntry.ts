import type { UiLanguage } from '@langquest-next/core';
import { contentRequestEmail } from '../../../../server/contentRequestWords';
import { formatEmailDate, formatEmailNumber } from '../../../invite-email/src/text';
import { roadmapPage } from '../../worker/roadmapPage';
import { videosPage } from '../../worker/videosPage';

/**
 * A Worker for wordsWorkerd.test.ts: what the Worker's pages and emails write with a number or a date in it, in the
 * language asked for, run under workerd, whose Intl has no Burmese, Nepali or Hausa, as Node's does.
 */
export async function written(language: UiLanguage): Promise<Record<string, string | undefined>> {
  const videos = await videosPage(language, [{ tutorial: 'a', sha256: 'a'.repeat(64), title: 'x', playlist: 'x', seconds: 93, bytes: 12_900_000, youtube: false }]).text();
  const roadmap = await roadmapPage(language, [{ id: '00000000-0000-4000-8000-000000000000', state: 'done', title: 'x', body: '', picture: null, doneAt: '2026-12-27T10:00:00Z' }]).text();
  return {
    videoLength: /<h3>x <span class="muted">([^<]*)</.exec(videos)?.[1],
    videoSize: /download>⬇ [^<]* · ([^<]*)</.exec(videos)?.[1],
    roadmapDay: /<time>([^<]*)</.exec(roadmap)?.[1],
    contentDay: contentRequestEmail({ language, body: '', step: 'date', dueOn: '2026-12-27' }, 'https://app').text.split('\n')[0],
    inviteDay: formatEmailDate('2026-12-27T12:00:00Z', language),
    minutes: formatEmailNumber(30, language)
  };
}

export default {
  async fetch(request: Request): Promise<Response> {
    return Response.json(await written(new URL(request.url).searchParams.get('language') as UiLanguage));
  }
};
