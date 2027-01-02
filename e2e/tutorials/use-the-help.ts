// "Get help and send feedback", for everyone: on My Work, Grace turns help on,
// taps two parts to see what they do, and turns help off. Then she sends the
// people who make LangQuest an idea: she moves the Send feedback button out of
// the way, and goes through what a report can have in it.
import type { Page } from 'playwright';
import type { Tutorial } from './tutorial';
import { recordAPassage } from './record-a-passage';
import { button, id } from './workspace';

/** A kind of feedback on the sheet: it is the only place with these words. */
const kind = (page: Page, name: string) => page.getByRole('dialog').getByText(name, { exact: true }).locator('visible=true').first();
const helpOn = (page: Page) => button(page, 'Turn help off').waitFor({ timeout: 10_000 });

export const useTheHelp: Tutorial = {
  id: 'use-the-help',
  title: 'Get help and send feedback',
  as: 'TRANS',
  names: recordAPassage.names,
  steps: [
    {
      screen: 'my_work',
      part: (page) => id(page, 'header-help'),
      say: "Here's how to get help on any screen, and how to send feedback to the people who make LangQuest. Every screen has a question mark. Tap it to have the screen explained.",
      tap: true,
      until: helpOn,
      stay: 0.8
    },
    {
      // The whole screen, where every number shows (two numbers lit made a thin ring through the cards).
      screen: 'my_work',
      say: 'Each part of the screen gets a number.'
    },
    {
      screen: 'my_work',
      part: (page) => id(page, 'primary-action'),
      say: 'Tap a part to see what it does. A tap only explains it now, so you cannot change anything by mistake.',
      tap: true,
      until: (page) => button(page, /^Start\. /).waitFor({ timeout: 10_000 }),
      stay: 0.8
    },
    {
      // Only where there is a voice for the words: a recording for the app's language, or the browser's own (helpMode.tsx).
      screen: 'my_work',
      part: (page) => button(page, 'Listen'),
      say: 'If there is a play button beside the words, tap it to hear them.'
    },
    {
      screen: 'my_work',
      part: (page) => button(page, /^Updates/),
      say: 'Tap another part to learn about that one.',
      tap: true,
      until: (page) => page.getByRole('button', { name: /^Updates.*\. / }).locator('visible=true').first().waitFor({ timeout: 10_000 }),
      stay: 2
    },
    {
      // Only on a screen that a video in the app's language shows (decision 2026-11-17-help-page-tutorial-video-links).
      screen: 'my_work',
      part: (page) => id(page, 'help-video'),
      say: 'If there is a round play button at the bottom, tap it to watch how this screen is used.'
    },
    {
      screen: 'my_work',
      part: (page) => button(page, 'Turn help off'),
      say: "When you've finished, tap the question mark again.",
      tap: true,
      until: (page) => button(page, 'Help: explain this screen').waitFor({ timeout: 10_000 }),
      stay: 1
    },
    {
      screen: 'my_work',
      part: (page) => id(page, 'header-help'),
      say: 'If something goes wrong, or you have an idea, you can tell the people who make LangQuest. Go to the screen it is about, and tap the question mark.',
      tap: true,
      until: helpOn,
      stay: 0.8
    },
    {
      screen: 'my_work',
      part: (page) => id(page, 'help-feedback'),
      say: 'The Send feedback button shows. If it is in the way of something, drag it to another place.',
      // Into the space under the list, where it covers nothing.
      drag: { by: { x: 75, y: -82 } },
      stay: 1
    },
    {
      screen: 'my_work',
      part: (page) => id(page, 'help-feedback'),
      say: 'Tap Send feedback.',
      tap: true,
      until: (page) => id(page, 'feedback-body').waitFor({ timeout: 15_000 }),
      stay: 0.8
    },
    {
      screen: 'my_work',
      part: (page) => kind(page, 'Something is wrong'),
      say: 'To report a problem, choose Something is wrong.'
    },
    {
      screen: 'my_work',
      part: (page) => kind(page, 'An idea'),
      say: 'To suggest something that would make LangQuest better for you, choose An idea.',
      tap: true,
      stay: 0.6
    },
    {
      screen: 'my_work',
      part: (page) => id(page, 'feedback-body'),
      say: 'Write it in your own words, in any language.',
      type: 'Let me sort my work by book.',
      stay: 0.6
    },
    {
      screen: 'my_work',
      part: (page) => button(page, 'Say it'),
      say: 'Or tap Say it, and record it with your voice. You can talk for up to two minutes.'
    },
    {
      screen: 'my_work',
      part: (page) => id(page, 'feedback-screenshot'),
      say: 'To show the screen you were on, turn on Add this screenshot.',
      tap: true,
      stay: 0.8
    },
    {
      // Not on an iPhone (feedback/pictureFile.ts).
      screen: 'my_work',
      part: (page) => id(page, 'feedback-picture'),
      say: 'On Android and on the web, you can also add a picture of your own.'
    },
    {
      screen: 'my_work',
      part: (page) => id(page, 'feedback-profile'),
      say: 'To let them know who wrote, turn on Add my name and email. It stays off until you turn it on.'
    },
    {
      screen: 'my_work',
      part: (page) => id(page, 'primary-action'),
      say: 'Then tap Send.',
      tap: true,
      until: (page) => id(page, 'feedback-ai').waitFor({ timeout: 10_000 }),
      stay: 0.8
    },
    {
      // Asked once for each account (feedback/aiAgreed.ts): a film's browser is new, so it is always the first time.
      screen: 'my_work',
      part: (page) => id(page, 'feedback-ai'),
      say: 'The first time, the app tells you which AI service reads your words. Read it before you agree.'
    },
    {
      screen: 'my_work',
      part: (page) => id(page, 'primary-action'),
      say: 'To agree, tap Agree and send.',
      tap: true,
      until: (page) => id(page, 'toast').waitFor({ timeout: 30_000 }),
      stay: 1.5
    },
    {
      screen: 'my_work',
      say: 'If you have no internet, the app keeps your feedback, and sends it when you are connected again.',
      stay: 1
    }
  ]
};
