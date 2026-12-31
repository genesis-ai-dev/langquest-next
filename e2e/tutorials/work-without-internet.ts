// "Work without internet", for everyone: Grace sees which passages her phone
// keeps, and keeps one more, the phone loses the internet, she records a part anyway, and it is sent by
// itself when the internet comes back.
// A YouTube viewer (2026-11-12) asked what "the internet goes" means, and
// heard overlong pauses: a line that only explains moves on as soon as it is
// said (stay 0), and each tap while recording is said, so no tap goes by in
// four seconds of quiet.
import type { Page } from 'playwright';
import type { Tutorial } from './tutorial';
import { recordAPassage } from './record-a-passage';
import { button, id, shows } from './workspace';

const tab = (page: Page, name: string) => page.getByRole('tab', { name }).locator('visible=true').first();
/** The passages that this phone keeps, in Ready for offline. */
const kept = (page: Page) => page.locator('[data-testid^="kept-"]:not([data-testid^="kept-button-"])').locator('visible=true');
const find = (page: Page) => page.getByRole('textbox', { name: 'Find “John 3”' }).locator('visible=true').first();
/** The download button of Luke 12:35–48, beside its name in the list. */
const download = (page: Page) => page.getByText('Luke 12:35–48', { exact: true }).locator('visible=true').first()
  .locator('xpath=following::*[starts-with(@data-testid, "download-")][1]');
const cloud = (page: Page, name: RegExp) => page.getByRole('button', { name }).locator('visible=true').first();

export const workWithoutInternet: Tutorial = {
  id: 'work-without-internet',
  title: 'Work without internet',
  as: 'TRANS',
  names: recordAPassage.names,
  // A part of Luke 13:31-35, said into the microphone.
  speech: ['again.wav'],
  steps: [
    {
      screen: 'my_work',
      part: (page) => cloud(page, /^Live/),
      say: 'LangQuest is made to work without internet, even for a long time. To see if you are connected, look at this cloud. A green dot means you are connected, and your work is sent as you go.',
      help: 'help.sync.live',
      stay: 0
    },
    {
      screen: 'my_work',
      part: (page) => tab(page, 'Me'),
      say: 'Before you go to a place without internet, look at what your phone keeps. Tap Me.',
      tap: true,
      until: (page) => button(page, /^Sync and offline/).waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'settings_home',
      part: (page) => button(page, /^Sync and offline/),
      say: 'Tap Sync and offline, to see your passages that are on this phone.',
      tap: true,
      until: (page) => shows(page, 'sync-ready'),
      stay: 0.6
    },
    {
      screen: 'sync_status',
      part: (page) => id(page, 'sync-ready'),
      tap: true,
      until: (page) => kept(page).first().waitFor({ timeout: 30_000 }),
      stay: 0.8
    },
    {
      screen: 'sync_status',
      // The first three passages of the list, each with its green button.
      part: (page) => [kept(page).nth(0), kept(page).nth(1), kept(page).nth(2)],
      say: 'Passages that someone asked you to work on, and passages that you worked on, download to this phone by themselves. Stay connected until they are ready.'
    },
    {
      screen: 'sync_status',
      part: (page) => button(page, 'Back'),
      say: 'You can keep other passages too.',
      tap: true,
      until: (page) => tab(page, 'Map').waitFor({ timeout: 30_000 }),
      stay: 0.4
    },
    {
      screen: 'settings_home',
      part: (page) => tab(page, 'Map'),
      tap: true,
      until: (page) => find(page).waitFor({ timeout: 30_000 }),
      stay: 0.4
    },
    {
      screen: 'map_home',
      part: find,
      type: 'Luke 12:35',
      stay: 0.6
    },
    {
      screen: 'map_home',
      part: download,
      say: 'Tap the download button of a passage. It turns green when the passage is ready to use without internet.',
      tap: true,
      // Green once it is all here.
      until: (page) => download(page).and(page.getByRole('button', { name: 'On this device' })).waitFor({ timeout: 30_000 }),
      stay: 2
    },
    {
      screen: 'map_home',
      part: (page) => tab(page, 'Work'),
      say: 'To go back to your work, tap Work.',
      tap: true,
      until: (page) => id(page, 'primary-action').waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'my_work',
      first: (page) => page.context().setOffline(true),
      part: (page) => cloud(page, /^Offline/),
      say: 'When there is no internet, the dot turns amber. Keep working. Everything you do is kept on this phone.',
      help: 'help.sync.offline',
      stay: 0
    },
    {
      screen: 'my_work',
      part: (page) => id(page, 'primary-action'),
      say: 'Tap Start, and record as usual.',
      tap: true,
      until: (page) => shows(page, 'path-step-record'),
      stay: 0.6
    },
    {
      screen: 'passage_record',
      part: (page) => id(page, 'primary-action'),
      say: 'To start your recording, tap Record.',
      tap: true,
      until: (page) => shows(page, 'record-button'),
      stay: 0.6
    },
    {
      screen: 'workspace',
      part: (page) => id(page, 'record-button'),
      say: 'Tap the red button and speak.',
      tap: true,
      speak: 0
    },
    {
      screen: 'workspace',
      atSpeech: 8.9,
      part: (page) => id(page, 'record-button'),
      say: "Tap stop when you've finished.",
      tap: true,
      until: (page) => shows(page, 'live-part-1'),
      stay: 0.6
    },
    {
      screen: 'workspace',
      part: (page) => button(page, 'Done'),
      say: 'Tap the tick to keep it.',
      tap: true,
      until: (page) => shows(page, 'publish-button'),
      stay: 0.8
    },
    {
      screen: 'workspace',
      part: (page) => id(page, 'saved-mark'),
      say: 'This tick means your recording is kept on this phone.',
      help: 'saved.draftHelp',
      stay: 0
    },
    {
      screen: 'workspace',
      // By its first word only: in some languages the number follows the noun, and Arabic says one passage in words.
      part: (page) => cloud(page, /^Offline/),
      say: 'The number on the cloud shows how much of your work waits to be uploaded.',
      stay: 0,
      // The internet comes back, and the video leaves out the wait, so the next line starts on a green dot. The dot is
      // grey until the phone's live channel is up, and the cloud says Live alone only once nothing waits to upload.
      offCamera: async (page) => {
        await page.context().setOffline(false);
        await cloud(page, /^Live$/).waitFor({ timeout: 60_000 });
      }
    },
    {
      screen: 'workspace',
      part: (page) => cloud(page, /^(Offline|Connected|Live)/),
      say: 'When you are back online, the app uploads everything by itself, so that others on your team can see your work. You do not need to do anything.',
      stay: 2.5
    }
  ]
};
