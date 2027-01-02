import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { unstable_startWorker } from 'wrangler';
import { pathBeside } from '../../../scripts/testFiles';
import { written } from './workerd/wordsEntry';

/**
 * The numbers and dates of the Worker's pages and emails under the real runtime (LAN-771): workerd has no Burmese,
 * Nepali or Hausa and wrote "Dec 27, 2026" in them, which Node, with every language, does not show.
 */
let worker: Awaited<ReturnType<typeof unstable_startWorker>>;

beforeAll(async () => {
  // nearbyWorkerd.test.ts's config, which it holds to the app Worker's date and flags, with this entry.
  worker = await unstable_startWorker({
    config: pathBeside('./workerd/wrangler.jsonc', import.meta.url), entrypoint: pathBeside('./workerd/wordsEntry.ts', import.meta.url),
    dev: { server: { port: 0 }, inspector: false, logLevel: 'error' }
  });
}, 60_000);

afterAll(async () => {
  await worker?.dispose();
});

describe('the Worker’s pages and emails under workerd', () => {
  for (const language of ['bn', 'my', 'ne', 'ha'] as const) {
    it(`write numbers and dates in ${language} as an engine that has the language does`, async () => {
      const said = await (await worker.fetch(`http://words.test/?language=${language}`)).json() as Awaited<ReturnType<typeof written>>;
      expect(said).toEqual(await written(language));
      expect(Object.values(said).filter((w) => !w || /Dec|Sunday/.test(w) || (language !== 'ha' && /[0-9]/.test(w)))).toEqual([]);
    });
  }

  it('write a Burmese and a Nepali day whole', async () => {
    expect((await written('my')).roadmapDay).toBe('၂၀၂၆ ဒီ ၂၇');
    expect((await written('ne')).inviteDay).toBe('२०२६ डिसेम्बर २७');
  });
});
