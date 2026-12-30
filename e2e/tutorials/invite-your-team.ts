// "Invite your team", for admins: Samuel invites Lumari's translators with a
// group code that they scan, which shows as soon as the page opens (LAN-195),
// and shows the other ways: a link, by email, one person by name. The other side is "Create your account or join your team".
import type { Page } from 'playwright';
import type { Tutorial } from './tutorial';
import { recordAPassage } from './record-a-passage';
import { button, id } from './workspace';

const words = (page: Page, s: string | RegExp) => page.getByText(s, { exact: true }).locator('visible=true').first();
const until = (s: string | RegExp, timeout = 10_000) => (page: Page) => words(page, s).waitFor({ timeout });
const card = (page: Page, role: string) => page.getByTestId(`invite-role-${role}`).locator('visible=true').first();

export const inviteYourTeam: Tutorial = {
  id: 'invite-your-team',
  title: 'Invite your team',
  as: 'ADMIN',
  names: recordAPassage.names,
  steps: [
    {
      screen: 'my_work',
      part: (page) => page.getByRole('tab', { name: 'Manage' }).locator('visible=true').first(),
      say: "Here's how to invite your team. Tap Manage.",
      tap: true,
      until: until(recordAPassage.names.org!, 30_000),
      stay: 0.8
    },
    {
      screen: 'org_home',
      part: (page) => words(page, 'Invite people'),
      say: 'Tap Invite people.',
      tap: true,
      until: until('In which language?'),
      stay: 0.8
    },
    {
      screen: 'invite_member',
      // Every language to choose from is lit while the voice says to choose one; the finger taps the first, Lumari.
      part: (page) => ['Lumari', 'Kitara', 'All of them'].map((name) => page.getByRole('button', { name, exact: true }).locator('visible=true').first()),
      say: 'Choose the language they will work in.',
      tap: true,
      stay: 0.6
    },
    {
      screen: 'invite_member',
      part: (page) => [card(page, 'Translators'), card(page, 'Team leads')],
      say: 'Then who you are inviting. Translators are picked already, and their code is right below.',
      until: until('Ask them to scan this', 30_000)
    },
    {
      screen: 'invite_member',
      // Every check to choose from is lit while the voice says to tap the ones they will do, each named: where the
      // chips wrap, the box round the first and the last leaves one out. The finger taps the first, Peer check.
      // The choices are scrolled up first, in every language: where they end above the bar the film has no reason to
      // scroll, and the app's round down arrow stays over the last one. Peer check goes to where the English film had it.
      first: async (page) => {
        const peer = words(page, 'Peer check');
        await peer.hover();
        const at = (await peer.boundingBox())!;
        await page.mouse.wheel(0, at.y - 280);
        await page.waitForTimeout(600);
      },
      part: (page) =>['Peer check', 'Back translation', 'Community check', 'Consultant check', 'Final approval'].map((name) => words(page, name)),
      say: "Translators check each other's work too. Tap the checks they will do.",
      tap: true,
      // A tap makes a new code, and the bottom bar has no Share as a link until it is made. Wait for the link: the next
      // step scrolls to the whole card with the bar at its full height, so the card's last line is not under it.
      until: until('Share as a link', 30_000),
      stay: 0.8
    },
    {
      screen: 'invite_member',
      // The code's whole card, its title too, by the words under the code (the first picture on the screen is
      // the back arrow): the words, then the code with its words, then the card.
      part: (page) => words(page, 'Ask them to scan this').locator('../..'),
      say: 'Ask them to scan this code with their phone. One code works for your whole group, and nobody needs a password.'
    },
    {
      screen: 'invite_member',
      part: (page) => words(page, 'Share as a link'),
      say: 'If they are far away, share it as a link instead.'
    },
    {
      screen: 'invite_member',
      // The other ways together, each named: in some languages the box round two of them leaves the third dark.
      part: (page) => [words(page, 'Share as a link'), words(page, 'By email'), words(page, 'By name: a person or a group')],
      say: 'So there are three ways: a link, an email, or one person by name.'
    },
    {
      screen: 'invite_member',
      part: (page) => id(page, 'primary-action'),
      say: 'Tap Done when everyone has it.',
      tap: true,
      until: until(/^Members/),
      stay: 0.8
    },
    {
      screen: 'org_home',
      part: (page) => words(page, /^Members/),
      say: 'When they join, you see them here, in Members.',
      stay: 2
    }
  ]
};
