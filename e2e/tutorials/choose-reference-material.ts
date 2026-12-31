// "Choose reference material", for coordinators: what Lumari's translators
// see beside each passage. Daniel looks over its Bible and guides, offers
// the example guides and FIA's key words too, and finds where to add more.
import type { Page } from 'playwright';
import type { Tutorial } from './tutorial';
import { recordAPassage } from './record-a-passage';
import { asIs, escape } from './ui';
import { button, id, toastGone } from './workspace';

// A library item's name as written; in another language the app adds the item's language after it ("(English)").
const toggle = (page: Page, name: string) =>
  page.getByRole('switch', { name: asIs(new RegExp(`^${escape(name)}( \\(.+\\))?$`)) }).locator('visible=true').first();
// The languages a set comes in, on the sheet that asks which one.
const languages = (page: Page) => page.getByRole('radio').locator('visible=true');

/** Opens one kind's list: each starts closed (reference/KindFold.tsx). */
const openKind = (kind: 'source' | 'guide' | 'words', first: string): Tutorial['steps'][number] => ({
  screen: 'reference_home',
  part: (page) => id(page, `material-${kind}`),
  tap: true,
  until: (page) => toggle(page, first).waitFor({ timeout: 10_000 }),
  stay: 0.6
});

export const chooseReferenceMaterial: Tutorial = {
  id: 'choose-reference-material',
  title: 'Choose reference material',
  as: 'COORD',
  names: recordAPassage.names,
  steps: [
    {
      screen: 'my_work',
      part: (page) => page.getByRole('tab', { name: 'Manage' }).locator('visible=true').first(),
      say: "Here's how to choose the Bibles and guides your translators see beside each passage. To see the languages, people and settings of your organization, tap Manage.",
      tap: true,
      until: (page) => button(page, /^Lumari /).waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'org_home',
      part: (page) => button(page, /^Lumari /),
      say: 'To see the settings of this language, tap the language.',
      tap: true,
      until: (page) => button(page, /^Reference material/).waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'language_home',
      part: (page) => button(page, /^Reference material/),
      say: 'Then tap Reference material.',
      tap: true,
      until: (page) => button(page, 'Add more').waitFor({ timeout: 30_000 }),
      stay: 0.8
    },
    {
      screen: 'reference_home',
      part: (page) => id(page, 'resource-languages'),
      say: 'First, the languages they read. Lumari reads English.'
    },
    openKind('source', 'Berean Standard Bible, read by Frederick Surrey'),
    {
      screen: 'reference_home',
      part: (page) => toggle(page, 'Berean Standard Bible, read by Frederick Surrey'),
      say: 'The translators see each item that has its switch on. This Bible has audio and text.'
    },
    openKind('guide', 'Example study guides'),
    {
      screen: 'reference_home',
      part: (page) => toggle(page, 'Example study guides'),
      say: 'Study guides help the team to understand a passage before they record it. To show more of them, turn on their switches.',
      tap: true,
      stay: 0.8,
      // The note that it is recommended covers the next switch: the wait for it to go is left out.
      offCamera: toastGone
    },
    openKind('words', 'FIA key words'),
    {
      screen: 'reference_home',
      part: (page) => toggle(page, 'FIA key words'),
      say: 'You can also turn on key words, with what each one means.',
      tap: true,
      until: (page) => button(page, 'Use English').waitFor({ timeout: 10_000 }),
      stay: 0.8,
      offCamera: toastGone
    },
    {
      screen: 'reference_home',
      // The voice speaks of the languages, so they are lit with the button; the finger taps the button.
      part: (page) => [button(page, 'Use English'), languages(page).first(), languages(page).last()],
      say: 'They come in several languages. Pick the one the team reads best.',
      tap: true,
      until: (page) => button(page, 'Use English').waitFor({ state: 'hidden', timeout: 10_000 }),
      stay: 1,
      offCamera: async (page) => {
        await toastGone(page);
        // By now the Bibles list has scrolled away above, so its open heading says "Hide" over no Bible:
        // it is closed before the last step.
        await id(page, 'material-source').click();
        await toggle(page, 'Berean Standard Bible, read by Frederick Surrey').waitFor({ state: 'hidden', timeout: 10_000 });
      }
    },
    {
      screen: 'reference_home',
      part: (page) => button(page, 'Add more'),
      say: 'Do you want to add another Bible, a guide, or a note of your own? Tap Add more, and choose.',
      tap: true,
      until: (page) => page.getByText('A Bible', { exact: true }).locator('visible=true').first().waitFor({ timeout: 10_000 }),
      stay: 3
    }
  ]
};
