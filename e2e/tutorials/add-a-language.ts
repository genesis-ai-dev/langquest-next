// "Add a language", for admins: Samuel adds Selani to Riverside Translation
// Team. Its name and the languages its translators use, the Bible it
// translates from and how it is split, reference material and checks as
// suggested; inviting its people is its own video.
import type { Page } from 'playwright';
import type { Tutorial } from './tutorial';
import { recordAPassage } from './record-a-passage';
import { id } from './workspace';

const NAME = 'Selani';
const words = (page: Page, s: string | RegExp) => page.getByText(s, { exact: true }).locator('visible=true').first();
const until = (s: string | RegExp, timeout = 10_000) => (page: Page) => words(page, s).waitFor({ timeout });
const role = (page: Page, name: string) => page.getByTestId(`invite-role-${name}`).locator('visible=true').first();

export const addALanguage: Tutorial = {
  id: 'add-a-language',
  title: 'Add a language',
  as: 'ADMIN',
  names: recordAPassage.names,
  steps: [
    {
      screen: 'my_work',
      part: (page) => page.getByRole('tab', { name: 'Manage' }).locator('visible=true').first(),
      say: "Here's how to add a language to your organization. To see the languages, people and settings of your organization, tap Manage.",
      tap: true,
      until: until(recordAPassage.names.org!, 30_000),
      stay: 0.8
    },
    {
      screen: 'org_home',
      part: (page) => words(page, 'New language'),
      say: "Your organization's languages are here. To add one, tap New language.",
      tap: true,
      until: until('6 steps'),
      stay: 0.8
    },
    {
      screen: 'new_language',
      // The six steps, from the first to the last with what is under it: the box the two are in.
      part: (page) => page.locator('div').filter({ has: page.getByText('Language', { exact: true }) }).filter({ has: page.getByText('People', { exact: true }) }).filter({ visible: true }).last(),
      say: 'There are six steps: its name, what it translates, how that is split into passages, reference material, how recordings get checked, and its people.'
    },
    {
      screen: 'new_language',
      part: (page) => id(page, 'primary-action'),
      say: 'To begin, tap Start.',
      tap: true,
      until: (page) => page.getByLabel('Its name', { exact: true }).locator('visible=true').first().waitFor({ timeout: 10_000 }),
      stay: 0.6
    },
    {
      screen: 'new_language',
      part: (page) => page.getByLabel('Its name', { exact: true }).locator('visible=true').first(),
      say: 'Type the name of the language. If you see it in the list, tap it. If you do not see it, continue. You can link it to the list later.',
      type: NAME,
      stay: 1.5
    },
    {
      screen: 'new_language',
      part: (page) => id(page, 'primary-action'),
      say: 'To go to the next step, tap Continue.',
      tap: true,
      until: until(/translators use\?$/),
      stay: 0.6
    },
    {
      screen: 'new_language',
      part: (page) => words(page, /translators use\?$/),
      say: 'Next, the languages your translators use. The ones you need are already chosen.'
    },
    {
      screen: 'new_language',
      part: (page) => id(page, 'primary-action'),
      say: 'Tap Continue.',
      tap: true,
      until: until(/What will .* translate\?/),
      stay: 0.6
    },
    {
      screen: 'new_language',
      part: (page) => words(page, 'The Bible'),
      say: `What will ${NAME} translate? Tap The Bible.`,
      tap: true,
      stay: 0.4
    },
    {
      screen: 'new_language',
      part: (page) => id(page, 'primary-action'),
      say: 'Then tap Continue.',
      tap: true,
      until: until('Bibles number verses differently'),
      stay: 0.6
    },
    {
      screen: 'new_language',
      part: (page) => words(page, 'Bibles number verses differently'),
      say: 'Bibles number some verses differently, so LangQuest needs to know which Bible your team uses.'
    },
    {
      screen: 'new_language',
      part: (page) => id(page, 'primary-action'),
      say: 'Tap Continue.',
      tap: true,
      until: until("Find your Bible's numbering"),
      stay: 0.6
    },
    {
      screen: 'new_language',
      part: (page) => words(page, 'Pick your Bible'),
      say: 'There are different ways to find it. The easiest is to pick the Bible that your team uses. Tap Pick your Bible.',
      tap: true,
      until: until('Which Bible do you translate from?'),
      stay: 0.6
    },
    {
      screen: 'new_language',
      part: (page) => page.getByPlaceholder('NIV, Reina-Valera, Luther…').locator('visible=true').first(),
      say: 'Which Bible does your team translate from? Type its name.',
      type: 'World English',
      stay: 0.8
    },
    {
      screen: 'new_language',
      part: (page) => words(page, 'World English Bible'),
      say: 'And tap it.',
      tap: true,
      stay: 0.4
    },
    {
      screen: 'new_language',
      part: (page) => id(page, 'primary-action'),
      say: 'Tap Continue.',
      tap: true,
      until: until('How should the Bible be divided?'),
      stay: 0.6
    },
    {
      screen: 'new_language',
      // The list is scrolled up first: the app's round down arrow floats over the foot of the list, on this card,
      // until the list is scrolled.
      first: async (page) => {
        await words(page, 'FIA passages').hover();
        await page.mouse.wheel(0, 200);
      },
      part: (page) => words(page, 'FIA passages'),
      say: "Then choose how the Bible is split into passages. FIA passages go with FIA's study guides.",
      tap: true,
      stay: 0.4
    },
    {
      screen: 'new_language',
      part: (page) => id(page, 'primary-action'),
      say: 'Tap Continue.',
      tap: true,
      until: until(/What will help .*’s team\?/),
      stay: 0.8
    },
    {
      // Nothing lit, no kind of material named and no suggestion promised: what is offered depends on the languages
      // the team reads, and in some languages nothing is suggested, or there is nothing at all.
      screen: 'new_language',
      say: 'Here you choose material that helps your translators. What LangQuest has depends on their languages. You can change it later.'
    },
    {
      screen: 'new_language',
      part: (page) => id(page, 'primary-action'),
      say: 'To go to the next step, tap Continue.',
      tap: true,
      until: until('How will recordings get checked?'),
      stay: 0.6
    },
    {
      screen: 'new_language',
      part: (page) => words(page, 'Standard Bible Flow'),
      say: 'Next, how recordings get checked. A review flow is optional, and you decide. If you want one, Standard Bible Flow is a good start.'
    },
    {
      screen: 'new_language',
      part: (page) => id(page, 'primary-action'),
      say: 'Tap Continue.',
      tap: true,
      until: until(/’s checks$/),
      stay: 0.8
    },
    {
      screen: 'new_language',
      // The first check scrolled up to where the heading was, and nothing lit: the whole screen is what the words name.
      // A light round the whole list made the film scroll to its end where the list is taller than the screen (Burmese),
      // and only the last check was lit.
      first: async (page) => {
        const heading = (await words(page, /’s checks$/).boundingBox())!;
        const top = (await words(page, 'Peer check').boundingBox())!;
        await page.mouse.move(heading.x, heading.y);
        await page.mouse.wheel(0, top.y - heading.y);
        await page.waitForTimeout(600);
      },
      say: `These are ${NAME}'s checks, in order. You can change them now, or later.`
    },
    {
      screen: 'new_language',
      part: (page) => id(page, 'primary-action'),
      say: `To add the language, tap Add ${NAME}.`,
      tap: true,
      // And the invite code made: the French film reached the last line while it still said "Making the code…" (2026-12-09).
      until: async (page) => {
        await until('Time to invite people', 60_000)(page);
        await words(page, 'Making the code…').waitFor({ state: 'hidden', timeout: 60_000 });
      },
      stay: 1
    },
    {
      screen: 'new_language',
      // The heading and the roles to invite, not down to Done: that box took in the foot of the list, where the app's
      // round down arrow floats over the invite code.
      part: (page) => [words(page, 'Time to invite people'), role(page, 'Translators'), role(page, 'Team leads')],
      say: `${NAME} is added, and ready for its team. Last, invite its people. You can do this now, or later.`,
      stay: 2
    }
  ]
};
