// "Follow progress as a viewer", for partners and churches that watch the
// work: Joseph's home is Progress (every language's bar), then Lumari's map,
// a finished passage, and its recording.
import type { Locator, Page } from 'playwright';
import type { Tutorial } from './tutorial';
import { recordAPassage } from './record-a-passage';
import { button, id } from './workspace';
import { findOnMap } from './passage-nav';

const words = (page: Page, s: string | RegExp) => page.getByText(s, { exact: true }).locator('visible=true').first();
const lumari = (page: Page) => button(page, /^Lumari: /);
/** Lumari's whole card, its bar and the steps under it: the voice names the language's bar, not the bar alone.
 * The card is the button itself; its parent holds every card and the summary, so lighting that lit the wrong part. */
const lumariCard = (page: Page): Locator => lumari(page);
const [find, open] = findOnMap('Luke 16:19–31', 'Luke 16:19');
/** The passage's whole row, its download button too: the row's own button stops before it. */
const wholeRow = (page: Page): Locator => page.getByText('Luke 16:19–31', { exact: true }).locator('visible=true').first()
  .locator('xpath=ancestor::*[.//*[starts-with(@data-testid,"download-")]][1]');

export const followProgressAsAViewer: Tutorial = {
  id: 'follow-progress-as-a-viewer',
  title: 'Follow progress as a viewer',
  as: 'VIEW',
  names: recordAPassage.names,
  steps: [
    {
      screen: 'status_home',
      part: (page) => [words(page, 'recorded'), words(page, 'done'), words(page, 'with reviewers')],
      say: "Here's how to follow a team's work when you can view it. Progress is your home. It shows how much is recorded and done, in every language."
    },
    {
      screen: 'status_home',
      part: (page) => page.getByRole('tab', { name: 'Map' }).locator('visible=true').first(),
      say: 'To come back here, tap Map at the bottom.'
    },
    {
      screen: 'status_home',
      part: lumariCard,
      say: 'Under each language, you see how many of its passages are recorded, how many have passed each check, and how many are done.'
    },
    {
      screen: 'status_home',
      part: lumari,
      say: 'Tap a language to open its map.',
      tap: true,
      until: (page) => button(page, /^Luke\. /).waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'map_home',
      part: (page) => button(page, /^Luke\. /),
      say: 'Each book shows how many of its passages are recorded.'
    },
    { ...find!, say: 'To find a passage, type its book and chapter.' },
    // The row's name first, where the finger taps.
    { ...open!, part: (page) => [open!.part!(page) as Locator, wholeRow(page)], say: 'Tap it.' },
    {
      screen: 'passage_record',
      // The rows with their ticks: the buttons alone cut through the player's handle and left the ticks out.
      part: (page) => id(page, 'path-row-record'),
      say: 'A passage shows how far it has come,'
    },
    {
      screen: 'passage_record',
      part: (page) => [button(page, /^\d+\. Peer check(, |$)/), button(page, /^\d+\. Final approval(, |$)/)],
      say: 'and each check it has passed.'
    },
    {
      screen: 'passage_record',
      part: (page) => button(page, /^1\. Record\./),
      say: 'Tap the recording to hear it.',
      tap: true,
      until: (page) => button(page, 'Play Version 1').waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'version_detail',
      part: (page) => button(page, 'Play Version 1'),
      say: 'Tap play to listen. You can look and listen, but not change anything.',
      stay: 1.5
    }
  ]
};
