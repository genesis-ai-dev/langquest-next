// "Create your account or join your team", for everyone: the ways into
// LangQuest, a part for each person (Caleb's note, 2026-12-30: a viewer has
// one role, and does not put their way together from pieces of the video).
// 1. Naomi starts a new organization: she makes an account with her email.
// 2. Mary scans an invite, with no email. The invite sets the role, so the
//    part ends on My Work as a translator, a reviewer and a team leader see it.
// 3. Moses's team is in LangQuest but nobody invited him: he asks to join.
// Each part starts signed out, on the Sign In screen.
import type { Page } from 'playwright';
import type { UiWorld } from '../ui/fixture';
import type { Step, Tutorial } from './tutorial';
import { recordAPassage } from './record-a-passage';
import { button, id } from './workspace';
import { DOMAIN, freeAddresses } from './addresses';
import { signIn } from '../ui/fixture';
import { issueInviteAs } from '../ui/people-helpers';

const NAOMI = `naomi.okello@${DOMAIN}`;
const MOSES = `moses.lado@${DOMAIN}`;
const PASSWORD = 'harvest24';
const TEAM = recordAPassage.names.org;
const NEW_TEAM = 'Lakeside Translation Team';

const field = (page: Page, label: string) => page.getByLabel(label, { exact: true }).locator('visible=true').first();
const tab = (page: Page, name: string) => page.getByRole('tab', { name }).locator('visible=true').first();
const words = (page: Page, text: string | RegExp) => page.getByText(text, typeof text === 'string' ? { exact: true } : {}).locator('visible=true').first();
const codeBox = (page: Page) => page.getByPlaceholder('Invite or sign-in code').locator('visible=true').first();

const signInShows = (page: Page) => words(page, 'Create Account').waitFor({ timeout: 120_000 });

/** Off camera: the app as someone new opens it, with nothing kept from the person before. */
async function startAgain(page: Page): Promise<void> {
  const { origin } = new URL(page.url());
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' });
  await cdp.detach();
  await page.goto(origin);
  await signInShows(page);
}

/** The invites Samuel made, by who they are for. */
const links: Record<'translator' | 'reviewer' | 'leader', string> = { translator: '', reviewer: '', leader: '' };

/** Off camera: someone new joins with their invite, as Mary does on camera, to where My Work shows. */
async function joinWith(page: Page, link: string, name: string): Promise<void> {
  await startAgain(page);
  await button(page, 'Scan a code').click();
  await codeBox(page).fill(link);
  await words(page, /^Invitation to /).waitFor({ timeout: 30_000 });
  await id(page, 'primary-action').click();
  await field(page, 'Your name').fill(name);
  await id(page, 'primary-action').click();
  await words(page, 'Get started').click({ timeout: 60_000 });
  await tab(page, 'Work').waitFor({ timeout: 60_000 });
  await id(page, 'primary-action').waitFor({ timeout: 60_000 });
}

/** The steps that make an account with an email, whole in each part that needs one. */
const makeAccount = (email: string, start: string): Step[] => [
  {
    screen: 'sign_in',
    part: (page) => button(page, 'Create Account'),
    say: start,
    tap: true,
    until: (page) => page.getByPlaceholder('you@example.com').locator('visible=true').first().waitFor({ timeout: 10_000 }),
    stay: 0.8
  },
  { screen: 'create_account', part: (page) => field(page, 'Email'), say: 'Type your email.', type: email, stay: 0.3 },
  { screen: 'create_account', part: (page) => field(page, 'Password'), say: 'Choose a password, of six or more characters.', type: PASSWORD, stay: 0.3 },
  { screen: 'create_account', part: (page) => field(page, 'Confirm password'), say: 'And type it again.', type: PASSWORD, stay: 0.3 },
  {
    screen: 'create_account',
    part: (page) => page.getByRole('link', { name: /^Creating an account accepts the Terms of Use and Privacy Policy/ }).locator('visible=true').first(),
    say: 'Creating an account accepts the Terms of Use and the Privacy Policy. Tap here to read them.'
  },
  {
    screen: 'create_account',
    part: (page) => button(page, 'Create Account'),
    say: 'Tap Create Account.',
    tap: true,
    until: (page) => words(page, 'Join your team').waitFor({ timeout: 60_000 }),
    stay: 0.8
  }
];

export const createYourAccountAndLookAround: Tutorial = {
  id: 'create-your-account-and-look-around',
  title: 'Create your account or join your team',
  as: 'NOORG',
  signedOut: true,
  names: recordAPassage.names,
  // The addresses are the same in every film, so the last film's accounts give them up first.
  prepare: () => freeAddresses([NAOMI, MOSES]),
  before: async (page, _mic, world: UiWorld) => {
    const { sb } = await signIn(world, 'ADMIN');
    const scope = { level: 'language', languageId: world.languages.A.languageId } as const;
    for (const [who, role] of [['translator', 'translator'], ['reviewer', 'reviewer'], ['leader', world.roles.languageLead]] as const) {
      links[who] = `https://next.langquest.org/invite#org=${world.orgId}&token=${await issueInviteAs(sb, world.orgId, role, scope, 30)}`;
    }
    // Other films' worlds are on the server too, and list organizations of the same name: only this world's show.
    await page.route('**/rest/v1/rpc/listed_organizations*', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: [{ org_id: world.orgId, name: TEAM, languages: [world.languages.A.name] }] });
    });
    await signInShows(page);
  },
  steps: [
    {
      screen: 'sign_in',
      say: "Here's how to get into LangQuest. Install the app on your phone, and open it. You can also use LangQuest in a web browser."
    },
    {
      screen: 'sign_in',
      part: (page) => button(page, 'Create Account'),
      say: 'What you do on this screen depends on who you are. If you start a new organization in LangQuest, watch part one.'
    },
    {
      screen: 'sign_in',
      part: (page) => button(page, 'Scan a code'),
      say: 'If someone invited you, as a team leader, a translator, or a reviewer, watch part two.'
    },
    {
      screen: 'sign_in',
      part: (page) => button(page, 'Create Account'),
      say: 'If your team uses LangQuest, but nobody has invited you yet, watch part three.'
    },
    {
      screen: 'sign_in',
      // The way in as a whole: the fields with their names, and Sign In.
      part: (page) => [words(page, 'Email or sign-in name'), button(page, 'Sign In')],
      say: 'And if you already have an account, sign in here.'
    },

    // ---- 1: a new organization, by the person who will be its administrator ----
    {
      screen: 'sign_in',
      chapter: 'Part 1: Start a new organization',
      say: 'Part one. You start a new organization, and you are its administrator.'
    },
    ...makeAccount(NAOMI, 'You need an account with an email. Tap Create Account.'),
    {
      screen: 'intent_chooser',
      part: (page) => button(page, /^Start a new one/),
      say: 'You now have an account. Next, start your organization. Tap Start a new one.',
      tap: true,
      until: (page) => words(page, 'Start your organization').waitFor({ timeout: 10_000 }),
      stay: 0.8
    },
    {
      screen: 'create_org',
      part: (page) => page.getByPlaceholder('Enter organization name').locator('visible=true').first(),
      say: 'Give it a name. Everyone on your team will see it.',
      type: NEW_TEAM,
      stay: 0.6
    },
    {
      screen: 'create_org',
      part: (page) => page.getByRole('button', { name: /^License: / }).locator('visible=true').first(),
      say: 'Here you choose who may use your work. At first, only your organization may. You can change this later.'
    },
    {
      screen: 'create_org',
      part: (page) => id(page, 'primary-action'),
      say: 'Tap Create Organization.',
      tap: true,
      until: (page) => button(page, 'Add a language').waitFor({ timeout: 60_000 }),
      stay: 1.5
    },
    {
      screen: 'my_work',
      part: (page) => [words(page, `Get ${NEW_TEAM} ready`), button(page, 'Add a language')],
      say: 'Your organization is ready. My Work shows what to do next: add the language your team speaks, then invite your team.'
    },
    {
      screen: 'my_work',
      say: "The videos 'Add a language' and 'Invite your team' show how. Both videos are linked in the description below.",
      videos: ['add-a-language', 'invite-your-team'],
      offCamera: startAgain
    },

    // ---- 2: an invite, which sets the role ----
    {
      screen: 'sign_in',
      chapter: 'Part 2: Join with an invite',
      say: 'Part two. Someone on your team invited you. The steps are the same for a team leader, a translator, and a reviewer.'
    },
    {
      screen: 'sign_in',
      part: (page) => button(page, 'Scan a code'),
      say: "If someone invited you, you can scan their code. You'll be brought right into the language, and you don't even need an email. Tap Scan a code.",
      tap: true,
      until: (page) => codeBox(page).waitFor({ timeout: 10_000 }),
      stay: 0.8
    },
    {
      screen: 'scan_qr',
      part: codeBox,
      say: 'On a phone, point the camera at the code. If they sent you a link instead, paste it here.',
      paste: () => links.translator,
      until: (page) => words(page, /^Invitation to /).waitFor({ timeout: 30_000 }),
      stay: 0.8
    },
    {
      screen: 'scan_qr',
      part: (page) => words(page, /^Translator · /),
      say: 'The invite says which team you join, and your role.'
    },
    {
      screen: 'scan_qr',
      part: (page) => button(page, 'Make an account with email'),
      say: 'If you do have an email you want to make an account with, tap here. This is best for a team leader, who can then help others sign in.'
    },
    {
      screen: 'scan_qr',
      part: (page) => id(page, 'primary-action'),
      say: 'To join without an email, tap Join.',
      tap: true,
      until: (page) => field(page, 'Your name').waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    { screen: 'scan_qr', part: (page) => field(page, 'Your name'), say: 'Type your name. Your team sees you by this name.', type: 'Mary', stay: 0.3 },
    {
      screen: 'scan_qr',
      part: (page) => id(page, 'primary-action'),
      say: 'Tap Join.',
      tap: true,
      until: (page) => words(page, /invited you$/).waitFor({ timeout: 60_000 }),
      stay: 1
    },
    {
      screen: 'welcome',
      // Both lines that the voice speaks of, lit as one box: who invited you, and your role.
      part: (page) => [words(page, /invited you$/), words(page, /^You're a Translator/)],
      say: "You're in. The welcome says who invited you, and your role."
    },
    {
      screen: 'welcome',
      part: (page) => words(page, 'Nothing to remember').locator('xpath=../..'),
      say: 'You stay signed in on this phone. On a new phone, the person who invited you can help you sign in.'
    },
    {
      screen: 'welcome',
      part: (page) => words(page, 'Get started'),
      say: 'Tap Get started to see your work.',
      tap: true,
      until: async (page) => { await tab(page, 'Work').waitFor({ timeout: 30_000 }); await id(page, 'primary-action').waitFor({ timeout: 60_000 }); },
      stay: 1
    },
    {
      screen: 'my_work',
      // The card for what to do next.
      part: (page) => id(page, 'primary-action').locator('xpath=..'),
      say: 'My Work shows what to do next. A translator sees a passage to record.',
      offCamera: (page) => joinWith(page, links.reviewer, 'Ruth')
    },
    {
      screen: 'my_work',
      part: (page) => id(page, 'primary-action').locator('xpath=..'),
      say: 'A reviewer sees a recording to check.'
    },
    {
      screen: 'my_work',
      say: "The video 'Record a passage' shows how to translate. The video 'Do a check' shows how to check. Both videos are linked in the description below.",
      videos: ['record-a-passage', 'do-a-check'],
      offCamera: (page) => joinWith(page, links.leader, 'Esther')
    },
    {
      screen: 'my_work',
      part: (page) => tab(page, 'Manage'),
      say: 'A team leader also has Manage, to set up the language and invite the team.',
      offCamera: startAgain
    },

    // ---- 3: no invite, and the team is in LangQuest ----
    {
      screen: 'sign_in',
      chapter: 'Part 3: Ask to join your team',
      say: 'Part three. Your team uses LangQuest, but you have no invite. You can ask your team for one, or ask to join in the app.'
    },
    ...makeAccount(MOSES, 'To ask in the app, you need an account with an email. Tap Create Account.'),
    {
      screen: 'intent_chooser',
      part: (page) => button(page, /^Find your organization/),
      say: 'You now have an account. Next, tap Find your organization.',
      tap: true,
      until: (page) => page.locator('[data-testid^="listed-"]').locator('visible=true').first().waitFor({ timeout: 30_000 }),
      stay: 0.8
    },
    {
      screen: 'request_access',
      part: (page) => page.locator('[data-testid^="listed-"]').locator('visible=true').first(),
      say: 'Find it by its name or its language, and tap it.',
      tap: true,
      until: (page) => page.getByPlaceholder('Who you are, and which team').locator('visible=true').first().waitFor({ timeout: 30_000 }),
      stay: 0.8
    },
    {
      screen: 'request_access',
      part: (page) => page.getByPlaceholder('Who you are, and which team').locator('visible=true').first(),
      say: 'Say who you are, so they know you.',
      type: 'I am Moses. I can record.',
      stay: 0.6
    },
    {
      screen: 'request_access',
      part: (page) => id(page, 'primary-action'),
      say: 'Tap Ask to join.',
      tap: true,
      until: (page) => words(page, `Asked ${TEAM}`).waitFor({ timeout: 60_000 }),
      stay: 1
    },
    {
      screen: 'request_access',
      say: 'An administrator there sees your request, and chooses your role. When they let you in, you go straight to your work.'
    },
    {
      screen: 'request_access',
      say: "Now you are ready to start. The video 'Find your way around' shows the rest of the app. That video is linked in the description below.",
      videos: ['find-your-way-around'],
      stay: 2
    }
  ]
};
