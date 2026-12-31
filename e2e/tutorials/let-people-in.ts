// "Let in people who ask to join", for admins: Moses has an account and asked
// to join the Riverside team. Samuel sees the request on My Work, picks what
// Moses will do and in which language, and lets Moses in.
import type { Page } from 'playwright';
import type { Tutorial } from './tutorial';
import { recordAPassage } from './record-a-passage';
import { button, id, toastGone } from './workspace';
import { askToJoin, newPerson } from '../ui/people-helpers';

const MOSES = 'Moses Ochieng';
const words = (page: Page, s: string | RegExp) => page.getByText(s, { exact: true }).locator('visible=true').first();

export const letPeopleIn: Tutorial = {
  id: 'let-people-in',
  title: 'Let in people who ask to join',
  as: 'ADMIN',
  names: recordAPassage.names,
  prepare: async (world) => {
    const moses = await newPerson(world, MOSES);
    await askToJoin(moses, world.orgId, 'I read Lumari well and can help record.');
  },
  steps: [
    {
      screen: 'my_work',
      part: (page) => words(page, `${MOSES} wants to join`),
      say: "Here's how to let in someone who asks to join your organization. Their request shows on My Work. Tap it.",
      tap: true,
      until: (page) => words(page, 'What will they do?').waitFor({ timeout: 30_000 }),
      stay: 0.8
    },
    {
      screen: 'edit_member',
      // Who they are is the heading, what they wrote is under it.
      part: (page) => [words(page, `${MOSES} wants to join`), page.getByText(/I read Lumari well/).locator('visible=true').first()],
      say: 'It says who they are, and what they wrote.'
    },
    {
      screen: 'edit_member',
      part: (page) => [words(page, 'Translate'), words(page, 'Help run the team')],
      say: 'Pick what they will do. Moses will translate.'
    },
    {
      screen: 'edit_member',
      part: (page) => [words(page, 'Kitara'), words(page, 'All of them')],
      say: 'And in which language, or in all of them.'
    },
    {
      screen: 'edit_member',
      part: (page) => words(page, 'Say no'),
      say: "If you don't know them, say no. They can ask again later."
    },
    {
      screen: 'edit_member',
      part: (page) => id(page, 'primary-action'),
      say: 'To let Moses in, tap the button at the bottom. Moses can start the work immediately.',
      tap: true,
      until: (page) => id(page, 'toast').waitFor({ timeout: 30_000 }),
      stay: 1.5,
      offCamera: toastGone
    },
    {
      screen: 'my_work',
      part: (page) => page.getByRole('tab', { name: 'Manage' }).locator('visible=true').first(),
      tap: true,
      until: (page) => button(page, /^Lumari /).waitFor({ timeout: 30_000 }),
      stay: 0.4
    },
    {
      screen: 'org_home',
      part: (page) => button(page, /^Lumari /),
      tap: true,
      until: (page) => words(page, 'People').waitFor({ timeout: 30_000 }),
      stay: 0.4
    },
    {
      screen: 'language_home',
      part: (page) => words(page, 'People'),
      tap: true,
      until: (page) => words(page, MOSES).waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'members_list',
      part: (page) => words(page, MOSES),
      say: 'Now you see Moses here, with the people of Lumari.',
      stay: 2
    }
  ]
};
