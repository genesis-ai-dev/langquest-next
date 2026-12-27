// "Share work with teammates without internet", for everyone: Grace turns on Share nearby once, Peter's phone comes near,
// and the two bring each other up to date. Filmed on the filming build, where the radios and Peter's phone are acted and
// the page is the app's own (apps/mobile/film/README.md). The phone's own question is not drawn, and the voice says it comes.
import type { Page } from 'playwright';
import { grantFeatures } from '../ui/offline-phone';
import type { UiWorld } from '../ui/fixture';
import { tab, teammateComesNear, words } from './phone-stage';
import { recordAPassage } from './record-a-passage';
import type { Tutorial } from './tutorial';
import { button, id, shows } from './workspace';

let world: UiWorld;
/** Peter's row, from his name to the last of what came across. */
const teammate = (last: string | RegExp) => (page: Page) => [words(page, 'Peter'), words(page, last)];

export const shareWorkNearby: Tutorial = {
  id: 'share-work-nearby',
  title: 'Share work with teammates without internet',
  as: 'TRANS',
  names: recordAPassage.names,
  prepare: async (w) => { world = w; await grantFeatures(w.orgId, 'nearby'); },
  before: async (page) => {
    await page.getByText('Luke 13:31–35').locator('visible=true').first().waitFor({ timeout: 60_000 });
    await shows(page, 'header-nearby');
    await page.context().setOffline(true);
    await button(page, /^Offline/).waitFor({ timeout: 30_000 });
  },
  steps: [
    {
      screen: 'my_work',
      part: (page) => button(page, /^Offline/),
      say: "Your team can work together where there is no internet. Phones that are near each other can share your team's work. Here's how.",
      stay: 0
    },
    {
      screen: 'my_work',
      part: (page) => id(page, 'header-nearby'),
      say: 'Tap these arrows. They open Share nearby.',
      tap: true,
      until: (page) => shows(page, 'nearby-switch'),
      stay: 0.6
    },
    {
      screen: 'share_nearby',
      part: (page) => id(page, 'nearby-switch'),
      say: 'Turn on Share nearby. You do this only once.',
      help: 'nearby.switch.sub',
      tap: true,
      until: (page) => button(page, 'Continue').waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'share_nearby',
      part: (page) => button(page, 'Continue'),
      say: 'Tap Continue. Your phone then asks if LangQuest may find and connect to nearby devices. Choose Allow. An iPhone asks about Bluetooth and about your local network. Allow both.',
      help: 'nearby.permission.nearbyDevices',
      tap: true,
      until: (page) => words(page, /^Shares by itself when a teammate comes close\./).waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'share_nearby',
      part: (page) => words(page, /^Shares by itself when a teammate comes close\./),
      say: 'It is ready. Your teammates turn on Share nearby on their phones too. Then come close together, with LangQuest open on each phone.',
      help: 'nearby.looking',
      stay: 0.3
    },
    {
      screen: 'share_nearby',
      first: (page) => teammateComesNear(page, world.accounts.TREV.id, { changesIn: 14, changesOut: 9, recordingsIn: 6, recordingsOut: 4 }),
      part: teammate('Sharing now'),
      say: "Here comes Peter's phone. The two phones find each other, and start to share by themselves.",
      until: (page) => words(page, 'Up to date').waitFor({ timeout: 60_000 }),
      stay: 0.6
    },
    {
      screen: 'share_nearby',
      part: teammate(/^Changes received: /),
      say: 'Up to date means that each phone now has the work the other had. These lines say what came across.',
      stay: 0.3
    },
    {
      screen: 'share_nearby',
      part: teammate('Up to date'),
      say: "On an iPhone there is one thing to tap. It may ask to join a teammate's Wi-Fi. Tap Join. It asks each time the phones connect.",
      help: 'nearby.share.joinLine',
      stay: 0
    },
    {
      screen: 'share_nearby',
      part: (page) => id(page, 'nearby-switch'),
      say: 'You do not need to stay on this page. While there is no internet, it goes on by itself on any screen, as long as LangQuest is open.',
      help: 'nearby.switch.help',
      stay: 0
    },
    {
      screen: 'share_nearby',
      part: (page) => id(page, 'nearby-switch'),
      say: 'If nothing comes across, check that Bluetooth and Wi-Fi are turned on, on both phones. Wi-Fi must be on even with no network. If something needs you, a card on this page says what to do.',
      stay: 0
    },
    {
      screen: 'share_nearby',
      part: (page) => button(page, 'Back'),
      say: 'Go back to your work.',
      tap: true,
      until: (page) => tab(page, 'Work').waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'my_work',
      part: (page) => id(page, 'header-nearby'),
      say: "While the arrows are filled in like this, Share nearby is on. When you have internet again, your work goes to the server as always.",
      stay: 1.5
    }
  ]
};
