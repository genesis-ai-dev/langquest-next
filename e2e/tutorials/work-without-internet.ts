// "Work without internet", for everyone: Grace sees what her phone keeps, the
// phone loses the internet, she records a part anyway, and it is sent by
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
      say: 'LangQuest works without internet. This cloud shows whether you are connected. A green dot means your work is sent as you go.',
      help: 'help.sync.live',
      stay: 0
    },
    {
      screen: 'my_work',
      part: (page) => tab(page, 'Me'),
      say: 'Tap Me.',
      tap: true,
      until: (page) => button(page, /^Sync and offline/).waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'settings_home',
      part: (page) => button(page, /^Sync and offline/),
      say: 'Sync and offline shows whether your work is sent, and how many passages this phone keeps to work on anywhere.',
      stay: 0
    },
    {
      screen: 'settings_home',
      part: (page) => tab(page, 'Work'),
      say: 'Back to My Work.',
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
      say: 'Tap Record.',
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
      say: 'The number on the cloud says how much waits to upload.',
      stay: 0
    },
    {
      // Back online as the line starts, so the number goes while it is said; the cloud then says Live with no number.
      screen: 'workspace',
      first: (page) => page.context().setOffline(false),
      part: (page) => cloud(page, /^(Offline|Connected|Live)/),
      say: 'When the internet comes back, it uploads by itself. The number goes away. There is nothing to do.',
      // The cloud must say nothing waits, not only stop saying offline: in between the number is still there.
      until: (page) => cloud(page, /^Live$/).waitFor({ timeout: 60_000 }),
      stay: 2.5
    }
  ]
};
