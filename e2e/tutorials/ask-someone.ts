// "Ask someone to record or check", for coordinators: nobody has been asked
// to record Luke 12:35-48. Daniel asks Grace, with a word of direction. Then
// he asks for the Peer check of another passage: its team, one person, or
// someone without the app, who gets a link that can be closed again.
import type { Page } from 'playwright';
import type { Tutorial } from './tutorial';
import { recordAPassage } from './record-a-passage';
import { button, id } from './workspace';
import { findOnMap, openFromProgress } from './passage-nav';
import { linksAsTeamsSeeThem } from './review-link';
import { uiText } from './ui';

const radio = (page: Page, name: RegExp) => page.getByRole('radio', { name }).locator('visible=true').first();

const find = (page: Page) => page.getByRole('textbox', { name: 'Find “John 3”' }).locator('visible=true').first();
const [findIt, openIt] = findOnMap('Luke 16:1–15', 'Luke 16:1');
/** The Peer check's own way to ask another person, the first in the sheet. */
const toOther = (page: Page) => page.getByTestId('sheet').locator('visible=true').last().getByRole('button', { name: 'Ask someone', exact: true }).first();

export const askSomeone: Tutorial = {
  id: 'ask-someone',
  title: 'Ask someone to record or check',
  as: 'COORD',
  names: recordAPassage.names,
  before: linksAsTeamsSeeThem,
  steps: [
    ...openFromProgress('Lumari', 'Luke 12:35–48', 'Luke 12:35', "Here's how to ask someone to record a passage, or to check it. Open the passage."),
    {
      screen: 'passage_record',
      part: (page) => button(page, 'Something else?'),
      say: 'Nobody has been asked to record it yet. To ask someone, tap Something else?',
      tap: true,
      until: (page) => button(page, /^Someone else should do this/).waitFor({ timeout: 10_000 }),
      stay: 0.6
    },
    {
      screen: 'passage_record',
      part: (page) => button(page, /^Someone else should do this/),
      // Only a check can go to someone without the app: a recording is asked of the team (screens/askSomeone.tsx `mayLink`).
      say: 'Then tap Someone else should do this.',
      tap: true,
      until: (page) => radio(page, /^Grace/).waitFor({ timeout: 10_000 }),
      stay: 0.8
    },
    {
      screen: 'ask_someone',
      part: (page) => radio(page, /^Grace/),
      say: 'Choose the person who will record it.',
      tap: true,
      stay: 0.6
    },
    {
      screen: 'ask_someone',
      // Typed into the box (the first part); the microphone row above it is lit with it.
      part: (page) => [page.getByLabel('Or type them', { exact: true }).locator('visible=true').first(), page.getByText('Say what to keep in mind', { exact: true }).locator('visible=true').first()],
      say: 'If you want to, add directions. You can say them or type them.',
      type: 'Please record this one next.',
      stay: 0.5
    },
    {
      screen: 'ask_someone',
      part: (page) => id(page, 'primary-action'),
      say: 'To send it, tap Ask Grace. Grace sees it on My Work.',
      tap: true,
      until: (page) => id(page, 'toast').waitFor({ timeout: 30_000 }),
      stay: 1.5
    },
    // A passage that is recorded, so that its checks can be asked for.
    {
      screen: 'passage_record',
      part: (page) => button(page, 'Back'),
      say: 'You can ask for a check in the same way.',
      tap: true,
      until: (page) => find(page).waitFor({ timeout: 30_000 }),
      stay: 0.4
    },
    { ...findIt!, type: 'Luke 16:1', replace: true },
    openIt!,
    {
      screen: 'passage_record',
      part: (page) => id(page, 'team-row-peer'),
      say: 'Tap the check.',
      tap: true,
      until: (page) => toOther(page).waitFor({ timeout: 10_000 }),
      stay: 0.6
    },
    {
      screen: 'passage_record',
      part: toOther,
      say: 'Then tap Ask someone.',
      tap: true,
      until: (page) => button(page, 'Someone without the app').waitFor({ timeout: 10_000 }),
      stay: 0.6
    },
    {
      screen: 'ask_someone',
      part: (page) => [id(page, 'ask-team'), radio(page, /^Ruth/), button(page, 'Someone on the team'), button(page, 'Someone without the app')],
      say: 'Choose its team, one person, or someone without the app.'
    },
    {
      screen: 'ask_someone',
      part: (page) => button(page, 'Someone without the app'),
      say: 'If the person does not have the app, tap Someone without the app.',
      tap: true,
      until: (page) => page.getByTestId('primary-action').filter({ hasText: uiText('passage.ask.makeLink') }).locator('visible=true').waitFor({ timeout: 10_000 }),
      stay: 0.6
    },
    {
      screen: 'ask_someone',
      part: (page) => id(page, 'primary-action'),
      say: 'LangQuest makes a link. Send it by WhatsApp, or any other messaging app. They need no app and no account.',
      tap: true,
      until: (page) => id(page, 'ask-link').waitFor({ timeout: 30_000 }),
      stay: 2.5
    },
    // The open links come from the server once the link is made, under it on the same screen (passage/OpenLinks.tsx).
    {
      screen: 'ask_someone',
      part: (page) => page.getByTestId(/^open-link-/).locator('visible=true').first().getByRole('button', { name: 'Close link', exact: true }),
      say: 'If you sent the link to the wrong person, tap Close link. Then it no longer plays the recording.',
      stay: 1.5
    }
  ]
};
