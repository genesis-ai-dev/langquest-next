// "Keep your work safe with a backup", for everyone who works where there is no internet. Grace has recorded a passage that
// only her phone holds. She saves a backup on a stick she takes away, which helps when the phone is lost, and then keeps a
// copy on the memory card inside the phone, which updates by itself and helps when the phone breaks, but is lost with it
// (Carl, 2026-12-23: cover both). Filmed on the filming build: the phone's own folder page is drawn, and the voice says so.
import type { Page } from 'playwright';
import { grantFeatures } from '../ui/offline-phone';
import { plugIn, recordWithNoInternet, tab, takeOut, waiting, words } from './phone-stage';
import { recordAPassage } from './record-a-passage';
import type { Step, Tutorial } from './tutorial';
import { button, id, shows } from './workspace';

const password: Step['type'] = (world) => world.accounts.TRANS.password!;
const passwordField = (page: Page) => page.getByLabel('Password', { exact: true }).locator('visible=true').last();
const save = (page: Page) => button(page, 'Save a backup');
const keep = (page: Page) => button(page, "Keep a copy on this phone's memory card");

export const keepYourWorkSafe: Tutorial = {
  id: 'keep-your-work-safe',
  title: 'Keep your work safe with a backup',
  as: 'TRANS',
  names: recordAPassage.names,
  speech: ['passage.wav'],
  prepare: (world) => grantFeatures(world.orgId, 'backup'),
  before: (page, mic) => recordWithNoInternet(page, mic),
  steps: [
    {
      screen: 'my_work',
      part: (page) => waiting(page),
      say: "When there is no internet, your new work is only on your phone. If the phone is lost or breaks, that work is gone. Here's how to keep it safe with a backup.",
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
      say: 'Tap Sync and offline.',
      tap: true,
      until: (page) => button(page, /^Backup\./).waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'sync_status',
      part: (page) => button(page, /^Backup\./),
      say: 'Tap Backup.',
      help: 'backup.help',
      tap: true,
      until: (page) => save(page).waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'sync_status',
      part: (page) => words(page, /^Not on the server yet: /),
      say: 'This line says what the server does not have yet. That is what a backup keeps.',
      stay: 0
    },
    {
      screen: 'sync_status',
      part: (page) => [save(page), words(page, /^For a phone that is lost, stolen or broken\./)],
      say: 'There are two ways. The first is Save a backup. You put it on a memory card or USB stick, and keep that away from the phone. It helps even if the phone is lost or stolen.',
      help: 'backup.saveFor',
      stay: 0
    },
    {
      screen: 'sync_status',
      part: (page) => [keep(page), words(page, /^It updates by itself each time you do new work\./)],
      say: 'The second is for a small memory card that stays inside the phone. It helps if the phone breaks. But if the phone is lost, the card is lost with it.',
      help: 'backup.card.sub',
      stay: 0.3
    },
    // The card or stick that is taken away.
    {
      screen: 'sync_status',
      first: (page) => plugIn(page, 'stick'),
      part: save,
      say: 'Start with the one you take away. Plug the card or stick into the phone, and wait a moment. Then tap Save a backup.',
      tap: true,
      until: (page) => passwordField(page).waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'sync_status',
      part: passwordField,
      say: 'Type the password you sign in with. It locks the backup, so nobody who finds it can listen to your work. Remember it: you need it to open the backup.',
      help: 'backup.password.sub',
      type: password,
      stay: 0.4
    },
    {
      screen: 'sync_status',
      part: (page) => button(page, 'Continue'),
      say: 'Tap Continue. This works without internet.',
      tap: true,
      until: (page) => shows(page, 'film-folder'),
      stay: 0.4
    },
    {
      screen: 'sync_status',
      part: (page) => id(page, 'film-folder'),
      say: "Now your phone shows the folders on the card or stick. This page is a drawing: your phone's own page looks a little different. Tap a folder, or make a new one.",
      tap: true,
      stay: 0.5
    },
    {
      screen: 'sync_status',
      part: (page) => id(page, 'film-use'),
      say: 'Tap the wide button at the bottom to use this folder.',
      tap: true,
      until: (page) => shows(page, 'film-question'),
      stay: 0.4
    },
    {
      screen: 'sync_status',
      part: (page) => id(page, 'film-allow'),
      say: 'Your phone asks if LangQuest may use the folder. Allow it.',
      tap: true,
      until: (page) => words(page, 'Saved').waitFor({ timeout: 60_000 }),
      stay: 0.6
    },
    {
      screen: 'sync_status',
      part: (page) => words(page, /^It holds /),
      say: 'When it says Saved, the backup holds all of this work.',
      stay: 0
    },
    {
      screen: 'sync_status',
      part: (page) => words(page, /^Before you take the card or stick out/),
      say: "Before you take the card or stick out, open the phone's storage settings and tap Eject. Then keep it away from the phone, such as in another bag, or with someone you trust.",
      help: 'backup.saving.eject',
      stay: 0
    },
    {
      screen: 'sync_status',
      part: (page) => button(page, 'Done'),
      say: 'Tap Done.',
      tap: true,
      until: (page) => words(page, /^All of it is in your last backup\.$/).waitFor({ timeout: 30_000 }),
      stay: 0.4
    },
    {
      screen: 'sync_status',
      first: (page) => takeOut(page, 'stick'),
      part: (page) => words(page, /^All of it is in your last backup\.$/),
      say: 'Work you do after this is not in that backup. Save one again whenever you have done more work without internet.',
      stay: 0.3
    },
    // The card that stays in the phone.
    {
      screen: 'sync_status',
      first: (page) => plugIn(page, 'card'),
      part: keep,
      say: "Now the memory card that stays in the phone. It is a small card, often beside the SIM card. If your phone has one, tap Keep a copy on this phone's memory card.",
      tap: true,
      until: (page) => passwordField(page).waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'sync_status',
      part: passwordField,
      say: 'Type your password.',
      type: password,
      stay: 0.4
    },
    {
      screen: 'sync_status',
      part: (page) => button(page, 'Continue'),
      say: 'Tap Continue.',
      tap: true,
      until: (page) => shows(page, 'film-folder'),
      stay: 0.4
    },
    {
      screen: 'sync_status',
      part: (page) => id(page, 'film-folder'),
      say: 'Tap a folder on the memory card, or make a new one. If your phone does not show the card, tap the three lines at the top and choose SD card.',
      help: 'backup.card.where',
      tap: true,
      stay: 0.5
    },
    {
      screen: 'sync_status',
      part: (page) => id(page, 'film-use'),
      say: 'Use this folder, as before.',
      tap: true,
      until: (page) => shows(page, 'film-question'),
      stay: 0.4
    },
    {
      screen: 'sync_status',
      part: (page) => id(page, 'film-allow'),
      say: 'Allow it.',
      tap: true,
      until: (page) => words(page, 'Saved').waitFor({ timeout: 60_000 }),
      stay: 0.6
    },
    {
      screen: 'sync_status',
      part: (page) => button(page, 'Done'),
      say: 'Tap Done.',
      tap: true,
      until: (page) => page.getByRole('switch', { name: /^Keep a copy on this phone's memory card/ }).locator('visible=true').waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'sync_status',
      part: (page) => page.getByRole('switch', { name: /^Keep a copy on this phone's memory card/ }).locator('visible=true').first(),
      say: 'You do this only once. Now the copy updates by itself each time you do new work, while the card is in the phone.',
      help: 'backup.card.onSub',
      stay: 0
    },
    {
      screen: 'sync_status',
      part: (page) => words(page, /^If the phone is lost or taken, this copy goes with it\./),
      say: 'But remember: if the phone is lost or taken, this copy goes with it. So also save a backup on a card or stick that you keep somewhere else.',
      help: 'backup.card.goesNever',
      stay: 0.3
    },
    {
      screen: 'sync_status',
      part: (page) => button(page, /^Backup\./),
      say: 'An iPhone has no memory card inside. On an iPhone, plug in a USB stick, and use Keep one backup up to date.',
      stay: 0
    },
    {
      screen: 'sync_status',
      part: (page) => button(page, 'Restore from a backup'),
      say: "When the internet comes back, your work goes to the server by itself. If you lose the phone before that, the video 'Get your work back from a backup' shows what to do. That video is linked in the description below.",
      videos: ['get-your-work-back'],
      stay: 1
    }
  ]
};
