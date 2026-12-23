// "Get your work back from a backup", for everyone: Grace's phone is gone. On her new one she signs in, plugs in the stick
// that has her backup, and brings her work back. The backup is a real one (e2e/ui/offline-phone.ts), opened with her
// password, and its work goes on to the server. Filmed on the filming build, whose page of the phone's files is drawn.
import type { Page } from 'playwright';
import { grantFeatures, offlinePhone, revokeFeature, type SavedBackup } from '../ui/offline-phone';
import { plugIn, putBackup, tab, words } from './phone-stage';
import { recordAPassage } from './record-a-passage';
import type { Tutorial } from './tutorial';
import { uiCounted } from './ui';
import { button, id, shows } from './workspace';

let backup: SavedBackup;
const passwordField = (page: Page) => page.getByLabel('Password', { exact: true }).locator('visible=true').last();

export const getYourWorkBack: Tutorial = {
  id: 'get-your-work-back',
  title: 'Get your work back from a backup',
  as: 'TRANS',
  names: recordAPassage.names,
  prepare: async (world) => {
    await grantFeatures(world.orgId, 'nearby', 'backup');
    const phone = await offlinePhone(world, 'TRANS');
    await phone.publish('P-NEW', [14, 11, 9]);
    backup = await phone.backup();
    // This video is about the backup alone: no Share nearby in the header.
    await revokeFeature(world.orgId, 'nearby');
  },
  steps: [
    {
      screen: 'my_work',
      part: (page) => tab(page, 'Me'),
      say: "Your phone was lost or broke, and you had saved a backup. Here's how to get your work back on another phone.",
      stay: 0
    },
    {
      screen: 'my_work',
      part: (page) => tab(page, 'Me'),
      say: 'On that phone, sign in to LangQuest with the same account you had. Then tap Me.',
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
      tap: true,
      until: (page) => button(page, 'Restore from a backup').waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'sync_status',
      first: async (page) => { await plugIn(page, 'stick'); await putBackup(page, backup); },
      part: (page) => button(page, 'Restore from a backup'),
      say: 'Plug in the card or stick that has your backup, and wait a moment. Then tap Restore from a backup.',
      help: 'backup.restoreHelp',
      tap: true,
      until: (page) => button(page, 'Choose the backup files').waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'sync_status',
      part: (page) => button(page, 'Choose the backup folder'),
      say: "If your backup is the copy from the old phone's memory card, it is a folder. Then use Choose the backup folder.",
      help: 'backup.restoring.pickFolderHelp',
      stay: 0
    },
    {
      screen: 'sync_status',
      part: (page) => button(page, 'Choose the backup files'),
      say: 'If you saved it yourself, tap Choose the backup files.',
      help: 'backup.restoring.pickFilesHelp',
      tap: true,
      until: (page) => shows(page, 'film-folder'),
      stay: 0.4
    },
    {
      screen: 'sync_status',
      part: (page) => id(page, 'film-folder'),
      say: "Your phone shows the folders on the card or stick. This page is a drawing: your phone's own page looks a little different. Tap the folder you saved the backup in.",
      tap: true,
      until: (page) => shows(page, 'film-file'),
      stay: 0.4
    },
    {
      screen: 'sync_status',
      part: (page) => id(page, 'film-file'),
      say: 'Tap the backup. If it is more than one file, choose all of them.',
      tap: true,
      until: (page) => passwordField(page).waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'sync_status',
      part: passwordField,
      say: 'Type the password you had when you saved it, even if you have a new one now.',
      help: 'backup.restoring.which',
      type: (world) => world.accounts.TRANS.password!,
      stay: 0.4
    },
    {
      screen: 'sync_status',
      part: (page) => button(page, "I don't know its password"),
      say: "If you don't remember it, tap I don't know its password. The server can open the backup for you, and that needs internet.",
      help: 'backup.send.what',
      stay: 0
    },
    {
      screen: 'sync_status',
      part: (page) => button(page, 'Continue'),
      say: 'Tap Continue.',
      tap: true,
      until: (page) => words(page, /^This backup holds /).waitFor({ timeout: 60_000 }),
      stay: 0.6
    },
    {
      screen: 'sync_status',
      part: (page) => words(page, /^This backup holds /),
      say: 'It says what the backup holds, and when you saved it.',
      stay: 0
    },
    {
      screen: 'sync_status',
      part: (page) => button(page, 'Restore'),
      say: 'Tap Restore.',
      help: 'backup.restoring.goHelp',
      tap: true,
      until: (page) => words(page, 'Restored').waitFor({ timeout: 60_000 }),
      stay: 0.6
    },
    {
      screen: 'sync_status',
      part: (page) => words(page, uiCounted('backup.restored.own')),
      say: 'Your work is back on this phone. It goes to the server by itself when you have internet.',
      stay: 0.3
    },
    {
      screen: 'sync_status',
      part: (page) => button(page, 'Done'),
      say: 'Tap Done.',
      tap: true,
      until: (page) => words(page, /^The server has all your work\./).waitFor({ timeout: 60_000 }),
      stay: 0.6
    },
    {
      screen: 'sync_status',
      part: (page) => words(page, /^The server has all your work\./),
      say: 'When it says that the server has all your work, everything is safe again, and you can carry on where you stopped. Until then, keep the backup.',
      stay: 1.5
    }
  ]
};
