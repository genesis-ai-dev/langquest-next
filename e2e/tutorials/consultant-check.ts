// "Consultant check", for consultants: Luke 15:1-10 waits at the Consultant
// check, which must pass. Ruth listens, answers its questions (one of them
// required), and decides.
import type { Page } from 'playwright';
import type { Tutorial } from './tutorial';
import { recordAPassage } from './record-a-passage';
import { button, id } from './workspace';
import { openOnMap } from './passage-nav';

const radio = (page: Page, name: string) => page.getByRole('radio', { name, exact: true }).locator('visible=true').first();
const words = (page: Page, s: string | RegExp) => page.getByText(s, { exact: true }).locator('visible=true').first();

export const consultantCheck: Tutorial = {
  id: 'consultant-check',
  title: 'Consultant check',
  as: 'REV',
  names: recordAPassage.names,
  steps: [
    ...openOnMap('Luke 15:1–10', 'Luke 15:1', "Here's how to do a consultant check. Open the passage."),
    {
      screen: 'passage_record',
      part: (page) => button(page, /^Do the consultant (check|review)$/i),
      say: 'To start, tap Do the consultant check.',
      tap: true,
      until: (page) => button(page, 'Listen, step 1 of 3').waitFor({ timeout: 30_000 }),
      stay: 0.8
    },
    {
      screen: 'review_capture',
      part: (page) => [button(page, 'Listen, step 1 of 3'), button(page, 'Decide, step 3 of 3')],
      say: 'It has three steps: listen, answer its questions, and decide.'
    },
    {
      screen: 'review_capture',
      part: (page) => page.getByRole('button', { name: /^Play/ }).locator('visible=true').first(),
      say: 'Listen to the whole recording first. To start, tap play.',
      tap: true,
      stay: 6,
      // Paused, so the recording does not go on under the voice while it speaks of the back translation.
      offCamera: (page) => page.getByRole('button', { name: /^Pause/ }).locator('visible=true').first().click()
    },
    {
      screen: 'review_capture',
      // The whole card, not only its heading: its foot is below the list's edge, so the film scrolls it up, and the
      // app's down arrow, which floats over the foot of the list, fades once the list is scrolled.
      part: (page) => page.getByText(/^Back translation to compare$/i).locator('visible=true').first().locator('xpath=../..'),
      say: 'You can also hear the back translation here. It tells you what the recording says, in a language that you understand.'
    },
    {
      screen: 'review_capture',
      part: (page) => id(page, 'primary-action'),
      say: 'Then tap Next.',
      tap: true,
      until: (page) => page.getByLabel('Question 1 of 4', { exact: true }).locator('visible=true').first().waitFor({ timeout: 10_000 }),
      stay: 0.8
    },
    {
      screen: 'review_capture',
      // The whole scale is lit, its words under it too; the finger taps 4 (the first part named).
      part: (page) => [radio(page, '4'), radio(page, '1'), radio(page, '5'), words(page, '1 · not at all'), words(page, '5 · very well')],
      say: 'Answer each question. This one goes from one to five.',
      tap: true,
      stay: 0.4
    },
    {
      screen: 'review_capture',
      part: (page) => id(page, 'primary-action'),
      say: 'Next question.',
      tap: true,
      stay: 0.6
    },
    {
      screen: 'review_capture',
      part: (page) => [radio(page, 'Yes'), radio(page, 'No')],
      say: 'This one is yes or no.',
      tap: true,
      stay: 0.4
    },
    {
      screen: 'review_capture',
      part: (page) => id(page, 'primary-action'),
      tap: true,
      stay: 0.6
    },
    {
      screen: 'review_capture',
      part: (page) => button(page, 'Skip this question'),
      say: 'You can skip a question that is not required.',
      tap: true,
      until: (page) => words(page, 'Required').waitFor({ timeout: 10_000 }),
      stay: 0.6
    },
    {
      screen: 'review_capture',
      part: (page) => words(page, 'Required'),
      say: 'A required question needs an answer before you decide.'
    },
    {
      screen: 'review_capture',
      part: (page) => radio(page, 'Yes'),
      tap: true,
      stay: 0.4
    },
    {
      screen: 'review_capture',
      part: (page) => id(page, 'primary-action'),
      say: 'Then tap Next.',
      tap: true,
      until: (page) => button(page, 'Looks good').waitFor({ timeout: 10_000 }),
      stay: 0.6
    },
    {
      screen: 'review_capture',
      part: (page) => button(page, 'Looks good'),
      say: 'This check has a lock, so the next checks wait for your answer. In this example the recording is good, so tap Looks good.',
      tap: true,
      until: (page) => id(page, 'toast').waitFor({ timeout: 30_000 }),
      stay: 2
    }
  ]
};
