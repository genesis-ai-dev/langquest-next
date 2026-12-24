// "Upload a teammate's backup", for admins, on a computer: Grace's phone was lost with work on it that never reached the
// server. Samuel has the backup she saved, and brings that work in without her password. The backup is a real one
// (e2e/ui/offline-phone.ts), and the server opens it as in production.
import type { Page } from 'playwright';
import { grantFeatures, offlinePhone, type SavedBackup } from '../ui/offline-phone';
import { tab, words } from './phone-stage';
import { recordAPassage } from './record-a-passage';
import type { Tutorial } from './tutorial';
import { asIs, escape, uiCounted, uiText } from './ui';
import { button, id } from './workspace';

let backup: SavedBackup;
/** The web's name for Sync and offline, by its catalog line: "Sync" alone starts other lines too. */
const sync = (page: Page) => page.getByRole('button', { name: asIs(new RegExp(`^${escape(uiText('account.sync.titleWeb'))} `)) }).locator('visible=true').first();
/** What came in: how many changes, then how many recordings. */
const delivered = (page: Page) => words(page, uiCounted('backup.upload.delivered'));
const choose = (page: Page) => page.once('filechooser', (c) => { void c.setFiles(backup); });

export const uploadATeammatesBackup: Tutorial = {
  id: 'upload-a-teammates-backup',
  title: "Upload a teammate's backup",
  as: 'ADMIN',
  names: recordAPassage.names,
  viewport: { width: 1280, height: 800 },
  prepare: async (world) => {
    await grantFeatures(world.orgId, 'nearby', 'backup');
    const phone = await offlinePhone(world, 'TRANS');
    await phone.publish('P-NEW', [14, 11, 9]);
    backup = await phone.backup();
  },
  steps: [
    {
      screen: 'my_work',
      part: (page) => tab(page, 'Me'),
      say: "A teammate's phone is lost or broken, and some of their work never reached the server. If they saved a backup, here's how to bring that work in.",
      stay: 0
    },
    {
      screen: 'my_work',
      part: (page) => tab(page, 'Me'),
      say: 'Plug the card or stick with their backup into a computer, and open LangQuest in a web browser. Choose Me.',
      tap: true,
      until: (page) => sync(page).waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'settings_home',
      part: sync,
      say: 'Choose Sync.',
      tap: true,
      until: (page) => id(page, 'sync-backup-upload').waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'sync_status',
      part: (page) => button(page, /^Upload a backup\./),
      say: 'Choose Upload a backup.',
      tap: true,
      until: (page) => button(page, 'Choose backup files').waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'sync_status',
      part: (page) => words(page, /^When a teammate's phone is lost or taken/),
      say: "You don't need their password. The server can open the backup by itself.",
      help: 'backup.upload.help',
      stay: 0
    },
    {
      screen: 'sync_status',
      part: (page) => button(page, 'Choose a backup folder'),
      say: 'If the backup is a folder, from the memory card inside a phone, use Choose a backup folder.',
      help: 'backup.upload.pickFolderHelp',
      stay: 0
    },
    {
      screen: 'sync_status',
      first: async (page) => choose(page),
      part: (page) => button(page, 'Choose backup files'),
      say: 'If it is one or more files, use Choose backup files, and choose all of them.',
      help: 'backup.upload.pickHelp',
      tap: true,
      until: (page) => words(page, /^(Uploaded\. The server will open it soon\.|The server is opening it…)$/).or(delivered(page)).first().waitFor({ timeout: 60_000 }),
      stay: 1
    },
    {
      screen: 'sync_status',
      part: (page) => id(page, 'sync-backup-upload'),
      say: 'The server opens the backup. This usually takes less than a minute. If the internet drops, choose the same files again, and it goes on where it stopped.',
      stay: 0,
      offCamera: (page) => delivered(page).waitFor({ timeout: 180_000 })
    },
    {
      screen: 'sync_status',
      part: delivered,
      say: "This line says how much came in. The work is in your teammate's own name, and the team can go on with it.",
      stay: 0.5
    },
    {
      screen: 'sync_status',
      part: (page) => id(page, 'sync-backup-upload'),
      say: "The server deletes the backup file within 7 days. The work stays. A teammate who has a new phone can do this without you: the video 'Get your work back from a backup' shows how. That video is linked in the description below.",
      videos: ['get-your-work-back'],
      stay: 1
    }
  ]
};
