// "Do a check", for reviewers: Grace asked Ruth for the Peer check of Luke
// 15:11-32. Ruth listens, adds a note at a moment (it goes on the part
// playing), sees it wait in Feedback, decides it needs changes, and says what
// should change.
import type { Tutorial } from './tutorial';
import { recordAPassage } from './record-a-passage';
import { button, id } from './workspace';

export const doACheck: Tutorial = {
  id: 'do-a-check',
  title: 'Do a check',
  as: 'REV',
  names: recordAPassage.names,
  // Ruth's feedback, said into the microphone.
  speech: ['check-feedback.wav'],
  steps: [
    {
      screen: 'my_work',
      part: (page) => button(page, /^Check Luke 15:11–32/),
      say: "Here's how to do a check. When someone asks you to check their work, it shows on My Work. Tap it to start.",
      tap: true,
      until: (page) => button(page, 'Listen, step 1 of 2').waitFor({ timeout: 30_000 }),
      stay: 0.8
    },
    {
      screen: 'review_capture',
      say: 'Reviewers do not need the app. If someone sends you a link, you can listen and answer in your web browser.'
    },
    {
      screen: 'review_capture',
      part: (page) => [button(page, 'Listen, step 1 of 2'), button(page, 'Decide, step 2 of 2')],
      say: 'A check has two steps. First you listen, then you decide.'
    },
    {
      screen: 'review_capture',
      part: (page) => page.getByRole('button', { name: /^Play/ }).locator('visible=true').first(),
      say: 'Listen to the whole recording first. To start, tap play.',
      tap: true,
      stay: 6
    },
    {
      screen: 'review_capture',
      part: (page) => button(page, 'Add a note at this moment'),
      say: 'When you notice something, tap Note. Your note is kept on the part playing, at that moment, so Grace knows what to fix.',
      tap: true,
      until: (page) => page.getByLabel('Or type it', { exact: true }).locator('visible=true').first().waitFor({ timeout: 10_000 }),
      stay: 0.6
    },
    {
      screen: 'review_capture',
      part: (page) => [page.getByLabel('Or type it', { exact: true }).locator('visible=true').first(), button(page, 'Say it')],
      say: 'Say it, or type it.',
      type: 'Say "his share" more clearly',
      stay: 0.5
    },
    {
      screen: 'review_capture',
      part: (page) => button(page, 'Add a note'),
      say: 'Then tap Add a note.',
      tap: true,
      until: (page) => button(page, /^Feedback · 1$/).waitFor({ timeout: 10_000 }),
      stay: 0.6
    },
    {
      screen: 'review_capture',
      // The line with its hand: the words alone left the hand outside the light.
      part: (page) => page.getByText('Hold anything to add a note', { exact: true }).locator('visible=true').first().locator('xpath=..'),
      say: 'You can also hold a part, a key word or a study step, to add a note on that one thing.'
    },
    {
      screen: 'review_capture',
      part: (page) => button(page, /^Feedback · 1$/),
      say: 'Your notes wait in Feedback, at the bottom. Nobody hears them until you send your answer.',
      stay: 0.8
    },
    {
      screen: 'review_capture',
      part: (page) => id(page, 'primary-action'),
      say: "When you've heard it all, tap Next: decide.",
      tap: true,
      until: (page) => button(page, 'Needs changes').waitFor({ timeout: 10_000 }),
      stay: 0.8
    },
    {
      screen: 'review_capture',
      part: (page) => [button(page, 'Looks good'), button(page, 'Needs changes')],
      say: 'Now decide. Looks good sends it on to the next check. Needs changes asks Grace to fix something.'
    },
    {
      screen: 'review_capture',
      part: (page) => button(page, 'Needs changes'),
      say: 'This one needs a change. Tap Needs changes.',
      tap: true,
      until: (page) => page.getByText('What should change?', { exact: true }).locator('visible=true').first().waitFor({ timeout: 10_000 }),
      stay: 0.8
    },
    {
      screen: 'review_capture',
      part: (page) => button(page, 'Tap and speak'),
      say: 'Say what should change, in your own words. Grace will hear it.',
      tap: true,
      speak: 0
    },
    {
      screen: 'review_capture',
      atSpeech: 6.6,
      part: (page) => button(page, 'Stop recording'),
      say: "Tap stop when you've finished.",
      tap: true,
      until: (page) => button(page, 'Record again').waitFor({ timeout: 10_000 }),
      stay: 0.6
    },
    {
      screen: 'review_capture',
      part: (page) => id(page, 'primary-action'),
      say: 'Then tap Send feedback. Grace sees your answer and your notes, and can record that part again.',
      tap: true,
      until: (page) => id(page, 'toast').waitFor({ timeout: 30_000 }),
      stay: 2
    }
  ]
};
