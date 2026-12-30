// "Find your way around", for everyone: Grace's three tabs. My Work (what is
// next, what comes after, what waits on others), the cloud (with the internet
// gone for a moment) and the screen it opens, the bell and the updates it
// opens; the Map; Me, with the languages she knows; and the ? on every screen.
// Written again from Caleb's notes on each line (2026-12-30): say what a thing
// is for before its button is tapped, and show what the cloud and bell open.
import type { Page } from 'playwright';
import type { Tutorial } from './tutorial';
import { languageRow } from './choose-the-app-language';
import { recordAPassage } from './record-a-passage';
import { button, id } from './workspace';

const tab = (page: Page, name: string) => page.getByRole('tab', { name }).locator('visible=true').first();
/** Back to My Work from the screen the cloud or the bell opened. */
const backToWork = (page: Page) => id(page, 'primary-action').waitFor({ timeout: 30_000 });

export const findYourWayAround: Tutorial = {
  id: 'find-your-way-around',
  title: 'Find your way around',
  as: 'TRANS',
  names: recordAPassage.names,
  steps: [
    {
      screen: 'my_work',
      // The card for what to do next (with the heading, the ring would go round the buttons beside it too).
      part: (page) => id(page, 'primary-action').locator('xpath=..'),
      say: "Here's a quick look around. My Work shows what to do next, and who asked you."
    },
    {
      screen: 'my_work',
      part: (page) => [button(page, /^Luke 13:22–30/), button(page, /^Luke 13:10–17/)],
      say: 'Underneath is what you can do afterward, if you choose to do so.'
    },
    {
      screen: 'my_work',
      part: (page) => button(page, /^Waiting on others/),
      say: 'And here is work that waits on other people.'
    },
    {
      screen: 'my_work',
      part: (page) => button(page, /^Live/),
      say: 'A green dot on the cloud means you are connected, and your work is sent as you go.',
      help: 'help.sync.live'
    },
    {
      screen: 'my_work',
      first: (page) => page.context().setOffline(true),
      part: (page) => button(page, /^Offline/),
      say: 'If you are not online, you can still do your work. Everything is kept safe on your phone until you are back online.',
      help: 'help.sync.offline'
    },
    {
      screen: 'my_work',
      first: (page) => page.context().setOffline(false),
      part: (page) => button(page, /^Live/),
      say: 'Once you are back online, the app uploads everything, so that others on your team can see your work.'
    },
    {
      screen: 'my_work',
      part: (page) => button(page, /^Live/),
      say: 'To see the upload progress at any time, tap the cloud.',
      tap: true,
      until: (page) => id(page, 'sync-uploads').waitFor({ timeout: 30_000 }),
      stay: 0.8
    },
    {
      screen: 'sync_status',
      part: (page) => id(page, 'sync-uploads'),
      say: 'Uploads shows how much of your work is sent, and what still waits.'
    },
    {
      screen: 'sync_status',
      part: (page) => button(page, 'Back'),
      tap: true,
      until: backToWork,
      stay: 0.4
    },
    {
      screen: 'my_work',
      part: (page) => button(page, /^Updates/),
      say: 'The bell shows you if you have any updates. Tap it to see them.',
      tap: true,
      until: (page) => page.getByRole('heading', { name: 'Inbox' }).locator('visible=true').first().waitFor({ timeout: 30_000 }),
      stay: 0.8
    },
    {
      screen: 'inbox_home',
      say: 'If someone asks you to do something, gives you feedback, or there is news from your team, you see it here.'
    },
    {
      screen: 'inbox_home',
      part: (page) => button(page, 'Back'),
      tap: true,
      until: backToWork,
      stay: 0.4
    },
    {
      screen: 'my_work',
      part: (page) => tab(page, 'Map'),
      say: 'To see the progress of all the translations in your language, tap Map.',
      tap: true,
      until: (page) => page.getByRole('textbox', { name: 'Find “John 3”' }).locator('visible=true').first().waitFor({ timeout: 30_000 }),
      stay: 0.8
    },
    {
      screen: 'map_home',
      part: (page) => button(page, /^Luke\. /),
      say: 'The map shows every book, and how far each one has come. Tap a book to see its passages.'
    },
    {
      screen: 'map_home',
      part: (page) => page.getByRole('textbox', { name: 'Find “John 3”' }).locator('visible=true').first(),
      say: 'Or type a passage to find it.'
    },
    {
      screen: 'map_home',
      part: (page) => tab(page, 'Me'),
      say: 'To see information about your personal LangQuest account, tap Me.',
      tap: true,
      until: (page) => id(page, 'me-account').waitFor({ timeout: 30_000 }),
      stay: 0.8
    },
    {
      screen: 'settings_home',
      // The name card down to the last row of settings, Languages I know, lit as one box.
      part: (page) => [id(page, 'me-account'), button(page, /^Languages I know/)],
      say: 'Me has your name, what this phone keeps for when there is no internet, and your settings.'
    },
    {
      screen: 'settings_home',
      part: (page) => button(page, /^How LangQuest works/),
      say: 'To see a short tour of how the app works, tap How LangQuest works.'
    },
    {
      screen: 'settings_home',
      part: (page) => languageRow(page),
      say: 'To change the language of the app itself, tap Language.'
    },
    {
      screen: 'settings_home',
      part: (page) => button(page, /^Languages I know/),
      say: 'To change the list of languages that you know well, tap Languages I know.',
      tap: true,
      until: (page) => page.getByRole('dialog').getByRole('button', { name: 'Done' }).waitFor({ timeout: 15_000 }),
      stay: 0.8
    },
    {
      screen: 'settings_home',
      say: 'Your team may have study guides or Bibles in more than one language. This list changes which language you see first.'
    },
    {
      screen: 'settings_home',
      part: (page) => page.getByRole('dialog').getByRole('button', { name: 'Done' }),
      tap: true,
      until: (page) => id(page, 'me-account').waitFor({ timeout: 15_000 }),
      stay: 0.4
    },
    {
      screen: 'settings_home',
      part: (page) => button(page, 'Help: explain this screen'),
      say: 'And on every screen, tap the question mark to have it explained.',
      stay: 2
    }
  ]
};
