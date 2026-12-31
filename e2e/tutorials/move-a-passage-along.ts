// "Move a passage along", for coordinators: Luke 15:11-32 does not need its
// back translation, so Daniel sets it aside with a reason. Luke 15:1-10 waits
// at the Consultant check, a checkpoint, and the church needs it before the
// consultant can come: Daniel moves past it, with a reason, on the record.
import type { Page } from 'playwright';
import type { Tutorial } from './tutorial';
import { recordAPassage } from './record-a-passage';
import { button, id } from './workspace';
import { openFromProgress } from './passage-nav';

const sheet = (page: Page) => page.getByTestId('sheet').locator('visible=true').last();
const find = (page: Page) => page.getByRole('textbox', { name: 'Find “John 3”' }).locator('visible=true').first();

export const moveAPassageAlong: Tutorial = {
  id: 'move-a-passage-along',
  title: 'Move a passage along',
  as: 'COORD',
  names: recordAPassage.names,
  steps: [
    ...openFromProgress('Lumari', 'Luke 15:11–32', 'Luke 15:11', "Here's how to move a passage along when a check isn't needed, or can't happen yet. Open the passage."),
    {
      screen: 'passage_record',
      part: (page) => id(page, 'team-row-bt'),
      say: 'This one does not need a back translation. Tap the check.',
      tap: true,
      until: (page) => sheet(page).waitFor({ timeout: 10_000 }),
      stay: 0.8
    },
    {
      screen: 'passage_record',
      part: (page) => sheet(page).getByRole('button', { name: 'Already happened' }).last(),
      say: 'If the check happened outside the app, for example in person or on a call, tap Already happened.'
    },
    {
      screen: 'passage_record',
      part: (page) => sheet(page).getByRole('button', { name: 'Set aside' }).last(),
      say: 'If the check is not needed, tap Set aside.',
      tap: true,
      until: (page) => sheet(page).getByRole('button', { name: 'Not needed for this passage' }).waitFor({ timeout: 10_000 }),
      stay: 0.8
    },
    {
      screen: 'passage_record',
      part: (page) => sheet(page).getByRole('button', { name: 'Not needed for this passage' }),
      say: 'Say why, so the next person understands.',
      tap: true,
      stay: 0.5
    },
    {
      screen: 'passage_record',
      part: (page) => sheet(page).getByRole('button', { name: 'Set aside', exact: true }).last(),
      tap: true,
      until: (page) => id(page, 'toast').waitFor({ timeout: 30_000 }),
      stay: 1.5
    },
    {
      screen: 'passage_record',
      // Both rows with a lock, lit as one box.
      part: (page) => [id(page, 'team-row-consultant'), id(page, 'team-row-final')],
      say: 'Some checks are checkpoints. A passage must pass a checkpoint before the next checks can start. The lock shows you which ones they are.'
    },
    {
      screen: 'passage_record',
      part: (page) => button(page, 'Back'),
      tap: true,
      until: (page) => find(page).waitFor({ timeout: 30_000 }),
      stay: 0.5
    },
    {
      screen: 'map_home',
      part: find,
      type: 'Luke 15:1',
      replace: true,
      stay: 0.6
    },
    {
      screen: 'map_home',
      part: (page) => page.getByText('Luke 15:1–10', { exact: true }).locator('visible=true').first(),
      tap: true,
      until: (page) => id(page, 'team-row-consultant').waitFor({ timeout: 30_000 }),
      stay: 0.8
    },
    {
      screen: 'passage_record',
      part: (page) => id(page, 'team-row-consultant'),
      say: 'In this example, the consultant cannot come for months, and the team does not want to wait. Tap the consultant check.',
      tap: true,
      until: (page) => sheet(page).waitFor({ timeout: 10_000 }),
      stay: 0.8
    },
    {
      screen: 'passage_record',
      part: (page) => sheet(page).getByRole('button', { name: 'Move past this checkpoint…' }),
      say: 'To let the passage go on without this check, tap Move past this checkpoint.',
      tap: true,
      until: (page) => sheet(page).getByRole('button', { name: 'Consultant visit is months away; church needs it now' }).waitFor({ timeout: 10_000 }),
      stay: 0.8
    },
    {
      screen: 'passage_record',
      part: (page) => sheet(page).getByRole('button', { name: 'Consultant visit is months away; church needs it now' }),
      say: 'Pick the reason. It goes on the record with your name.',
      tap: true,
      stay: 0.5
    },
    {
      screen: 'passage_record',
      part: (page) => sheet(page).getByRole('button', { name: 'Move past checkpoint', exact: true }),
      tap: true,
      until: (page) => id(page, 'toast').waitFor({ timeout: 30_000 }),
      stay: 1.5
    },
    {
      screen: 'passage_record',
      part: (page) => id(page, 'primary-action'),
      say: 'Final approval can go ahead now. If you change your mind, you can undo it in History.',
      stay: 2
    }
  ]
};
