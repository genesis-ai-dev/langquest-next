// "Set up the review checks", for admins: Samuel opens Lumari's review flow,
// its checks in order, and one check's people, questions and what is on the
// checker's screen, and adds a question to the Peer check.
import type { Page } from 'playwright';
import type { Tutorial } from './tutorial';
import { recordAPassage } from './record-a-passage';
import { button } from './workspace';

const words = (page: Page, s: string | RegExp) => page.getByText(s, { exact: true }).locator('visible=true').first();
const until = (s: string | RegExp, timeout = 10_000) => (page: Page) => words(page, s).waitFor({ timeout });

export const setUpTheReviewChecks: Tutorial = {
  id: 'set-up-the-review-checks',
  title: 'Set up the review checks',
  as: 'ADMIN',
  names: recordAPassage.names,
  steps: [
    {
      screen: 'my_work',
      part: (page) => page.getByRole('tab', { name: 'Manage' }).locator('visible=true').first(),
      say: "Here's how to choose the checks that a recording goes through before it is done. This is called a review flow, and it is optional. To start, tap Manage.",
      tap: true,
      until: until(recordAPassage.names.org!, 30_000),
      stay: 0.8
    },
    {
      screen: 'org_home',
      part: (page) => words(page, 'Lumari'),
      say: 'To see the settings of this language, tap the language.',
      tap: true,
      until: until('Review flow', 30_000),
      stay: 0.8
    },
    {
      screen: 'language_home',
      part: (page) => words(page, 'Review flow'),
      say: 'Then tap Review flow.',
      tap: true,
      until: until('All review flows', 30_000),
      stay: 0.8
    },
    {
      screen: 'flows_home',
      // Lumari's own flow: the card with Edit in it (the ready-made ones under it are the radios).
      part: (page) => button(page, 'Edit').locator('..'),
      say: 'These are the checks of Lumari now. Below them are other ready-made review flows. To change the checks of Lumari, tap Edit.',
    },
    {
      screen: 'flows_home',
      part: (page) => words(page, 'Edit'),
      tap: true,
      until: (page) => button(page, 'Add a check').waitFor({ timeout: 30_000 }),
      stay: 0.8
    },
    {
      screen: 'flow_editor',
      // Where the last check is below the screen (Burmese, whose rows are tall), the list scrolls up first, only as far
      // as shows that check. Left to the film, it scrolled to its end, and the first check was out of sight.
      first: async (page) => {
        const last = (await button(page, '4. Final approval').boundingBox())!;
        const over = last.y + last.height + 32 - page.viewportSize()!.height;
        if (over <= 0) return;
        await button(page, '1. Peer check').hover();
        // A little at a time, as a finger scrolls; 32 at least, which puts away the app's round down arrow.
        for (let i = 0; i < 8; i++) {
          await page.mouse.wheel(0, Math.max(over, 32) / 8);
          await page.waitForTimeout(40);
        }
        await page.waitForTimeout(600);
      },
      part: (page) => [button(page, '1. Peer check'), button(page, '4. Final approval')],
      say: 'A recording goes through these checks, in order. Drag a check by its handle to move it.'
    },
    {
      screen: 'flow_editor',
      part: (page) => page.getByRole('switch', { name: 'Consultant check must pass before the next steps' }).locator('visible=true').first(),
      say: 'A lock means that a recording must pass this check before the next checks can start. You decide which checks have a lock.'
    },
    {
      screen: 'flow_editor',
      part: (page) => button(page, '1. Peer check'),
      say: 'Tap a check to set it up.',
      tap: true,
      until: (page) => page.getByRole('button', { name: /^Questions / }).locator('visible=true').first().waitFor({ timeout: 10_000 }),
      stay: 0.8
    },
    {
      screen: 'flow_editor',
      part: (page) => [page.getByRole('button', { name: /^People / }).locator('visible=true').first(), page.getByRole('button', { name: /^Questions / }).locator('visible=true').first()],
      say: 'Choose who does it, and questions for them to answer.'
    },
    {
      screen: 'flow_editor',
      part: (page) => [words(page, 'On their screen'), words(page, 'Earlier versions')],
      say: 'And what they see while they check: the Bible, guides, key words, notes, and earlier versions.'
    },
    {
      screen: 'flow_editor',
      part: (page) => page.getByRole('button', { name: /^Questions / }).locator('visible=true').first(),
      say: 'To add a question, tap Questions.',
      tap: true,
      until: until('Add a question'),
      stay: 0.6
    },
    {
      screen: 'flow_editor',
      part: (page) => words(page, 'Add a question'),
      say: 'Then tap Add a question.',
      tap: true,
      until: (page) => page.getByPlaceholder('The question').locator('visible=true').first().waitFor({ timeout: 10_000 }),
      stay: 0.6
    },
    {
      screen: 'flow_editor',
      part: (page) => page.getByPlaceholder('The question').locator('visible=true').first(),
      say: 'Type your question.',
      type: 'Is it clear to a child?',
      stay: 0.5
    },
    {
      screen: 'flow_editor',
      part: (page) => [button(page, 'Text'), button(page, '1–5')],
      say: 'Choose how they answer: in their own words, yes or no, or one to five.'
    },
    {
      screen: 'flow_editor',
      part: (page) => words(page, 'Required'),
      say: 'Turn on Required if they must answer it.'
    },
    {
      screen: 'flow_editor',
      part: (page) => button(page, 'Save'),
      say: 'To keep your question, tap Save.',
      tap: true,
      until: (page) => words(page, 'Is it clear to a child?').waitFor({ timeout: 10_000 }),
      stay: 0.8
    },
    {
      screen: 'flow_editor',
      part: (page) => words(page, 'Is it clear to a child?'),
      say: 'From now on, each person who does the Peer check answers this question.',
      stay: 2
    }
  ]
};
