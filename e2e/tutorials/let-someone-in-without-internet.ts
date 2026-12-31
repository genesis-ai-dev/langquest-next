// "Let someone in, and join, without internet", for the people who bring others in, on Android phones: Samuel gives Naomi's
// phone the app and lets her in, and then the same is shown on Naomi's phone. Filmed on the filming build, where the other
// phone and the Wi-Fi between them are acted and the pages are the app's own (apps/mobile/film/README.md).
import type { Page } from 'playwright';
import { CODE } from '../../apps/mobile/film/joinCode';
import { grantFeatures } from '../ui/offline-phone';
import { letIn, newPhone, words } from './phone-stage';
import { recordAPassage } from './record-a-passage';
import type { Tutorial } from './tutorial';
import { button, id, shows } from './workspace';

const NAME = 'Naomi';
const radio = (page: Page, name: RegExp) => page.getByRole('radio', { name }).locator('visible=true').first();
const row = (page: Page, name: RegExp) => button(page, name);

/** Nobody on this phone, as on a new one. The film signs Samuel in only where a key is missing, so each is left empty. */
async function toTheNewPhone(page: Page): Promise<void> {
  await page.context().setOffline(false);
  await page.evaluate(() => { for (const key of Object.keys(localStorage)) if (key.startsWith('sb-')) localStorage.setItem(key, 'null'); });
  await page.reload();
  await button(page, 'Scan a code').waitFor({ timeout: 60_000 });
}

/** The camera reads the code: the scanner's box takes it, as a browser has no code to point at. */
async function scanTheCode(page: Page): Promise<void> {
  await button(page, 'Scan a code').click();
  await page.getByRole('textbox').locator('visible=true').last().fill(CODE);
  await page.getByLabel('Your name', { exact: true }).locator('visible=true').last().waitFor({ timeout: 30_000 });
}

export const letSomeoneInWithoutInternet: Tutorial = {
  id: 'let-someone-in-without-internet',
  title: 'Let someone in, and join, without internet',
  as: 'ADMIN',
  names: recordAPassage.names,
  prepare: (world) => grantFeatures(world.orgId, 'nearby', 'nearby_join'),
  before: async (page) => {
    await shows(page, 'header-nearby');
    await page.waitForTimeout(3000);
  },
  steps: [
    {
      screen: 'my_work',
      part: (page) => id(page, 'header-nearby'),
      say: "A new person can join your team where there is no internet. Your phone gives them LangQuest and lets them in. Both phones must be Android phones. Here's how.",
      stay: 0
    },
    {
      screen: 'my_work',
      part: (page) => id(page, 'header-nearby'),
      say: 'Start before you travel, while you have internet. Tap these arrows.',
      tap: true,
      until: (page) => shows(page, 'nearby-switch'),
      stay: 0.6
    },
    {
      screen: 'share_nearby',
      part: (page) => row(page, /^1\. Download the install file/),
      say: 'Under A new person, tap Download the install file, and follow the steps. The new person needs that file, and you can only download it with internet.',
      help: 'nearby.installFile.rowHelp',
      stay: 0.3
    },
    {
      screen: 'share_nearby',
      first: (page) => page.context().setOffline(true),
      part: (page) => row(page, /^1\. Give the app/),
      say: 'Now you are with the new person, and there is no internet. Tap Give the app. If they already have LangQuest, go straight to Let someone in.',
      help: 'nearby.give.rowHelp',
      tap: true,
      until: (page) => button(page, 'Show the first code').waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'give_app',
      part: (page) => button(page, 'Show the first code'),
      say: 'Tap Show the first code. Your phone makes its own Wi-Fi for the new phone.',
      help: 'nearby.give.startHelp',
      tap: true,
      until: (page) => words(page, "1. Join this phone's Wi-Fi network").waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'give_app',
      part: (page) => page.getByLabel("Code for joining this phone's Wi-Fi network", { exact: true }).locator('visible=true').first(),
      say: 'On the new phone, open the camera, point it at this code, and tap Join.',
      help: 'nearby.give.join.line',
      stay: 0.3
    },
    {
      screen: 'give_app',
      first: (page) => newPhone(page, 'joins'),
      part: (page) => page.getByLabel('Code for the download page', { exact: true }).locator('visible=true').first(),
      say: 'When it has joined, a second code shows. Point the new phone at it, and open the page. LangQuest starts to download.',
      help: 'nearby.give.download.line',
      stay: 0
    },
    {
      screen: 'give_app',
      part: (page) => words(page, /^If the new phone's browser says the file can't be downloaded securely/),
      say: "The new phone may warn about the file. Choose to keep it. It is LangQuest's own install file.",
      help: 'nearby.give.download.warnings',
      stay: 0.3
    },
    {
      screen: 'give_app',
      first: (page) => newPhone(page, 'downloads'),
      part: (page) => words(page, /^Sending: /),
      say: 'Keep this page open until the file is sent.',
      help: 'nearby.give.stayOpen',
      until: (page) => button(page, 'Let them in').waitFor({ timeout: 60_000 }),
      stay: 0.6
    },
    {
      screen: 'give_app',
      part: (page) => words(page, /^The file is sent\./),
      say: 'On the new phone, open the downloaded file and tap Install. It may ask once to allow installs from this source. Then open LangQuest there.',
      help: 'nearby.give.sentLineFinds',
      stay: 0
    },
    {
      screen: 'give_app',
      part: (page) => button(page, 'Let them in'),
      say: 'On your phone, tap Let them in.',
      tap: true,
      until: (page) => radio(page, /^Translator/).waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'let_someone_in',
      part: (page) => radio(page, /^Translator/),
      say: 'Choose their role. An admin can change it later.',
      help: 'nearby.letIn.roleHelp',
      tap: true,
      stay: 0.6
    },
    {
      screen: 'let_someone_in',
      part: (page) => row(page, /^Choose…/),
      say: "Tap here, and choose the book they will work on. Your phone sends them that book's recordings and guides.",
      help: 'nearby.letIn.workHelp',
      tap: true,
      until: (page) => radio(page, /^Luke/).waitFor({ timeout: 30_000 }),
      stay: 0.5
    },
    {
      screen: 'let_someone_in',
      part: (page) => radio(page, /^Luke/),
      say: 'They will work on Luke.',
      tap: true,
      until: (page) => radio(page, /^Luke/).waitFor({ state: 'hidden', timeout: 30_000 }),
      stay: 0.5
    },
    {
      screen: 'let_someone_in',
      part: (page) => button(page, 'Show the code'),
      say: 'Tap Show the code.',
      help: 'nearby.letIn.showHelp',
      tap: true,
      until: (page) => page.getByLabel('The code for the new phone to scan', { exact: true }).locator('visible=true').first().waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'let_someone_in',
      part: (page) => page.getByLabel('The code for the new phone to scan', { exact: true }).locator('visible=true').first(),
      say: 'After Give the app, LangQuest on the new phone finds yours by itself. If it does not, tap Scan a code there, and point it at this code.',
      help: 'nearby.letIn.scanLineGive',
      stay: 0
    },
    {
      screen: 'let_someone_in',
      first: (page) => newPhone(page, 'asks', NAME),
      part: (page) => page.getByLabel(/^Two pictures\./).locator('visible=true').first(),
      say: 'The new person types their name and asks to join. Look at the two pictures. The new phone must show the same two.',
      help: 'nearby.letIn.compare',
      stay: 0
    },
    {
      screen: 'let_someone_in',
      part: (page) => button(page, 'No'),
      say: 'If they are different, tap No. It is another phone.',
      help: 'nearby.letIn.noHelp',
      stay: 0
    },
    {
      screen: 'let_someone_in',
      part: (page) => button(page, `Let ${NAME} in`),
      say: "If they are the same, let them in. Your phone sends the team's work. Keep this page open until it says that they are in.",
      help: 'nearby.letIn.letInHelp',
      tap: true,
      until: (page) => words(page, `${NAME} is in`).waitFor({ timeout: 60_000 }),
      stay: 1
    },
    // The same, on the new person's phone.
    {
      screen: 'sign_in',
      first: toTheNewPhone,
      part: (page) => button(page, 'Scan a code'),
      say: "Now the new person's phone. If you are the new person, open LangQuest and wait on this first page. It finds your teammate's phone by itself. If it does not, tap Scan a code, and point the phone at your teammate's code.",
      stay: 0,
      offCamera: scanTheCode
    },
    {
      screen: 'join_offline',
      part: (page) => page.getByLabel('Your name', { exact: true }).locator('visible=true').last(),
      say: 'Type your name, as your team knows you.',
      help: 'nearby.join.nameHelp',
      type: NAME,
      stay: 0.4
    },
    {
      screen: 'join_offline',
      part: (page) => button(page, 'Join'),
      say: 'Tap Join. If your phone asks to use nearby devices, choose Allow.',
      help: 'nearby.join.nameLine',
      tap: true,
      until: (page) => words(page, 'Waiting for your teammate').waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'join_offline',
      part: (page) => page.getByLabel(/^Two pictures\./).locator('visible=true').first(),
      say: "Show your teammate these two pictures. If their phone shows the same ones, they let you in.",
      help: 'nearby.join.compare',
      stay: 0
    },
    {
      screen: 'join_offline',
      first: letIn,
      part: (page) => words(page, /^You are in\. Getting a starting copy/),
      say: "You are in, and the team's work comes to your phone. Keep the phones close together.",
      until: (page) => words(page, 'You are in').waitFor({ timeout: 60_000 }),
      stay: 0.6
    },
    {
      screen: 'join_offline',
      part: (page) => words(page, 'You are in'),
      say: 'You can start to work now. Your account is made the first time your phone reaches the internet.',
      help: 'nearby.join.intro',
      stay: 1.5
    }
  ]
};
