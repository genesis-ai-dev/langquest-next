// "Bring in your own material", for publishers: LangQuest turned on the FIA
// importer for the organization; its admin chooses a language, the server
// builds the guides (left out of the video), and the admin publishes them.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Page } from 'playwright';
import type { Tutorial } from './tutorial';
import { recordAPassage } from './record-a-passage';
import { button, id } from './workspace';
import { serviceClient } from '../ui/people-helpers';
import { localServer } from '../ui/fixture';

const words = (page: Page, s: string | RegExp) => page.getByText(s, { exact: true }).locator('visible=true').first();
const publish = (page: Page) => button(page, /^Publish \d+ items?$/);
// The import sheet's own status: the importer's row, behind the sheet, says the same words.
const building = (page: Page) =>
  page.getByRole('dialog').locator('visible=true').last().getByText(/^(Waiting to start|Importing)$/).locator('visible=true').first();

// The languages to choose, by their place in the sheet: English is first, and the rest are in the order of their names
// in the film's language, so a row found by its name is next to English in one language and far below it in another.
const choices = (page: Page) => page.getByRole('dialog').locator('visible=true').last().getByRole('checkbox');

/** Build the import that is waiting to its end, as the app Worker's schedules do a minute at a time (`publisher-import step`). */
async function buildImports(): Promise<void> {
  const s = localServer();
  await promisify(execFile)('npx', ['tsx', 'scripts/publisher-import.ts', 'step'], {
    env: { ...process.env, SUPABASE_URL: s.url, SUPABASE_SERVICE_ROLE_KEY: s.service }, maxBuffer: 64 * 1024 * 1024, timeout: 15 * 60_000
  });
}

export const bringInYourOwnMaterial: Tutorial = {
  id: 'bring-in-your-own-material',
  title: 'Bring in your own material',
  as: 'ADMIN',
  names: recordAPassage.names,
  prepare: async (world) => {
    const { data, error } = await serviceClient().rpc('org_importer_grant', { p_org: world.orgId, p_importer: 'fia', p_source: 'BibleAquifer', p_by: 'Tutorial' });
    if (error || data !== 'granted') throw new Error(`turning on the FIA importer: ${error?.message ?? String(data)}`);
  },
  steps: [
    {
      screen: 'my_work',
      part: (page) => page.getByRole('tab', { name: 'Manage' }).locator('visible=true').first(),
      say: "Here's how a publisher brings its own material into LangQuest, once LangQuest has turned on an importer for it. To see the languages, people and settings of your organization, tap Manage.",
      tap: true,
      until: (page) => button(page, /^Setup\. /).waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'org_home',
      part: (page) => button(page, /^Setup\. /),
      say: 'To see how your organization is set up, tap Setup.',
      tap: true,
      until: (page) => button(page, /^Reference material /).waitFor({ timeout: 10_000 }),
      stay: 0.4
    },
    {
      screen: 'org_home',
      part: (page) => button(page, /^Reference material /),
      say: 'Then tap Reference material.',
      tap: true,
      until: (page) => id(page, 'import-fia').waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'reference_home',
      part: (page) => id(page, 'import-fia'),
      say: 'Your importer is here. Tap it.',
      tap: true,
      until: (page) => button(page, /^Import \d+ language/).waitFor({ timeout: 10_000 }),
      stay: 0.8
    },
    {
      screen: 'reference_home',
      part: (page) => [choices(page).nth(0), choices(page).nth(3)],
      say: 'Choose the languages to bring in.'
    },
    {
      screen: 'reference_home',
      part: (page) => button(page, /^Import \d+ language/),
      say: 'To start, tap Import.',
      tap: true,
      until: (page) => building(page).waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'reference_home',
      part: building,
      say: 'LangQuest builds the guides on its server. It takes a few minutes. You can close this and come back.',
      stay: 0.6,
      // The sheet asks again every 15 seconds.
      offCamera: async (page) => { await buildImports(); await publish(page).waitFor({ timeout: 120_000 }); }
    },
    {
      screen: 'reference_home',
      part: (page) => page.getByText(/^[\d,]+ study guides?$/).locator('visible=true').first(),
      say: "When it's ready, it lists what was made. Nothing is in your library yet."
    },
    {
      screen: 'reference_home',
      part: (page) => page.getByRole('switch', { name: /^Share with other organizations/ }).locator('visible=true').first(),
      say: 'Leave this on, and other organizations can follow it. Each new import reaches them as an update.'
    },
    {
      screen: 'reference_home',
      part: publish,
      say: 'To put the guides in your library, tap Publish.',
      tap: true,
      until: (page) => words(page, /^Published \d+ items?$/).waitFor({ timeout: 60_000 }),
      stay: 0.6
    },
    {
      screen: 'reference_home',
      part: (page) => words(page, /^Published \d+ items?$/),
      say: "It's in your library now. To bring in what the publisher added later, use the importer again.",
      stay: 1.5
    }
  ]
};
