// "How LangQuest works", for everyone: the whole app in one video, with no
// taps taught. Samuel goes through what an organization holds (languages,
// their people) and the three tools a leader sets up for each language (what
// to translate, what helps, how it is reviewed). Then the work itself: one
// passage is studied, recorded and linked to a key word, and another one is
// reviewed, in the app and by a link for someone without the app.
import { randomUUID } from 'node:crypto';
import type { Page } from 'playwright';
import type { Tutorial } from './tutorial';
import { APP_LINK } from './playlists';
import { recordAPassage } from './record-a-passage';
import { button, id, shows, toastGone } from './workspace';
import { uiPattern, uiText } from './ui';
import { clientAs, send, type UiWorld } from '../ui/fixture';
import { offerGuide } from '../ui/study-helpers';
import type { SyncClient } from '@langquest-next/sync';
import { commands, type LanguageState } from '@langquest-next/core';

const words = (page: Page, s: string | RegExp) => page.getByText(s, { exact: true }).locator('visible=true').first();
const tab = (page: Page, name: string | RegExp) => page.getByRole('tab', { name }).locator('visible=true').first();
const shown = (s: string | RegExp, timeout = 30_000) => (page: Page) => words(page, s).waitFor({ timeout });
const radios = (page: Page) => page.getByRole('radio').locator('visible=true');
const switches = (page: Page) => page.getByRole('switch').locator('visible=true');

/** A passage's row on the book's map (its label starts with its name and where it is). */
const row = (page: Page, ref: string) => button(page, new RegExp(`^${ref}\\. `));
/** The word as the Bible beside the recording marks it: the made-up Bible words are in English in every film. */
const fox = (page: Page) => page.getByRole('link', { name: /^fox, key word/ }).locator('visible=true').first();
const stepBar = (page: Page, n: number) => button(page, new RegExp(`^Step ${n} of \\d+: `));
/** The book opens on its first passages, none started: the video cuts to the ones the team works on. */
async function toOurPassages(page: Page): Promise<void> {
  const passage = page.getByText(/^Luke 14:1–14/).first();
  for (let i = 0; i < 4 && !(await passage.count()); i++) {
    await button(page, /^Show \d+ more/).click();
    await page.waitForTimeout(400);
  }
  await passage.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(600);
}

/**
 * What this team has already, so that the video only shows it: a study guide for the passage it records (the example
 * guide's own steps, which suit any story), and "fox" (13:32) as a key word.
 */
async function guideAndKeyWord(world: UiWorld): Promise<void> {
  await offerGuide(world, 'Luke 13:31–35', 'LUK 13:31-35');
  const client = await clientAs(world, 'TRANS', 'A') as SyncClient<LanguageState>;
  await client.appendMany(commands(client.getState()).defineKeyTerm({
    commandId: randomUUID(), termId: `term-${randomUUID()}`, term: 'fox', gloss: 'Herod, a sly ruler', rendering: 'renar', note: 'The animal that people call sly.',
    unitScope: [world.passages['P-Q4'].unitId]
  }) as never);
  await send(client as SyncClient<unknown>, 'the key word');
}

/** A review link reads as it does for a team (this machine's address otherwise), and the same in every film. */
async function linksAsTeamsSeeThem(page: Page): Promise<void> {
  await page.route('**/api/v1/session/review-links', async (route) => {
    const response = await route.fetch();
    const made = await response.text();
    await route.fulfill({ response, body: made.replace(/https?:\/\/[^"/]+\/r\/[\w-]+/g, `${APP_LINK}/r/gR7mK2vXq9TzB4nLw8YcHd`) });
  });
}

export const howLangQuestWorks: Tutorial = {
  id: 'how-langquest-works',
  title: 'How LangQuest works',
  as: 'ADMIN',
  tune: true,
  names: recordAPassage.names,
  // Luke 13:31, then "tell that fox" (13:32): the first two parts of this reading.
  speech: ['verses.wav'],
  prepare: guideAndKeyWord,
  before: linksAsTeamsSeeThem,
  steps: [
    {
      screen: 'my_work',
      say: 'This is LangQuest. A team uses it to translate with their voices: the Bible, stories, books, or anything their community needs.',
      stay: 0.4
    },
    {
      screen: 'my_work',
      part: (page) => button(page, 'Live'),
      say: 'It is made to work without internet, even for a long time. The phone keeps the work, and sends it when the internet comes back.'
    },
    {
      screen: 'my_work',
      part: (page) => tab(page, 'Manage'),
      say: 'A team works in an organization.',
      tap: true,
      until: shown(recordAPassage.names.org!),
      stay: 0.6
    },
    {
      screen: 'org_home',
      part: (page) => button(page, /^Lumari /),
      say: 'An organization has languages. Each language is its own work.',
      tap: true,
      until: (page) => button(page, /^Content template/).waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'language_home',
      part: (page) => words(page, 'People'),
      say: 'Each language has its people.',
      tap: true,
      until: shown('Grace'),
      stay: 0.6
    },
    {
      screen: 'members_list',
      say: 'Each person has a role. Admins and leads set up the work. Translators record. Reviewers check. Viewers see the progress.',
      stay: 0.4
    },
    {
      screen: 'members_list',
      part: (page) => button(page, 'Back'),
      tap: true,
      until: (page) => button(page, /^Content template/).waitFor({ timeout: 30_000 }),
      stay: 0.4
    },
    {
      screen: 'language_home',
      part: (page) => [button(page, /^Content template/), button(page, /^Review flow/)],
      say: 'Each language also has three tools that a leader can customize, to help the translators do their work.'
    },
    {
      screen: 'language_home',
      part: (page) => button(page, /^Content template/),
      say: 'The content template defines what is translated.'
    },
    {
      screen: 'language_home',
      part: (page) => button(page, /^Reference material/),
      say: 'Reference material helps the translators while they work.'
    },
    {
      screen: 'language_home',
      part: (page) => button(page, /^Review flow/),
      say: 'And the review flow defines the checks that a translation goes through before it is done.'
    },
    {
      screen: 'language_home',
      part: (page) => button(page, /^Content template/),
      say: 'First, the content template.',
      tap: true,
      until: (page) => button(page, 'Which books').waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'templates_home',
      part: (page) => [radios(page).first(), radios(page).last()],
      say: 'If the team translates the Bible, there are ready-made ways to divide it into passages. Or the team can translate it by chapter.'
    },
    {
      screen: 'templates_home',
      say: 'It is up to you. You can divide the books now, or later.'
    },
    {
      screen: 'templates_home',
      part: (page) => button(page, /^All content templates/),
      say: 'You can even make your own content template, for stories, lessons, songs or other books.'
    },
    {
      screen: 'templates_home',
      part: (page) => button(page, 'Back'),
      tap: true,
      until: (page) => button(page, /^Reference material/).waitFor({ timeout: 30_000 }),
      stay: 0.4
    },
    {
      screen: 'language_home',
      part: (page) => button(page, /^Reference material/),
      say: 'Second, the reference material.',
      tap: true,
      until: (page) => button(page, 'Add more').waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'reference_home',
      // Each kind starts closed (reference/KindFold.tsx). With the Bibles open, their switches and the rows of the
      // other two kinds are all in sight.
      part: (page) => id(page, 'material-source'),
      tap: true,
      until: (page) => switches(page).first().waitFor({ timeout: 10_000 }),
      stay: 0.4
    },
    {
      screen: 'reference_home',
      // Counted in the library on 2026-12-30: 1,271 Bibles in 1,016 languages, study guides in 14 languages, and
      // key word lists in more than 12.
      part: (page) => id(page, 'material-source'),
      say: 'There are more than a thousand Bibles ready to use, in about a thousand languages.'
    },
    {
      screen: 'reference_home',
      part: (page) => [id(page, 'material-guide'), id(page, 'material-words')],
      say: 'There are also study guides and lists of key words, in more than ten languages.'
    },
    {
      screen: 'reference_home',
      part: (page) => button(page, 'Add more'),
      say: 'Do you have your own reference material? No problem. An organization can add its own, keep it for its own teams, or share it with other organizations that use LangQuest.'
    },
    {
      screen: 'reference_home',
      say: 'An organization can also connect to the Digital Bible Library with its own key, and bring in the Bibles that it may use there.'
    },
    {
      screen: 'reference_home',
      part: (page) => button(page, 'Back'),
      tap: true,
      until: (page) => button(page, /^Review flow/).waitFor({ timeout: 30_000 }),
      stay: 0.4
    },
    {
      screen: 'language_home',
      part: (page) => button(page, /^Review flow/),
      say: 'Third, the review flow.',
      tap: true,
      until: shown('All review flows'),
      stay: 0.6
    },
    {
      screen: 'flows_home',
      // "No checks" is the first.
      part: (page) => radios(page).first(),
      say: 'A review flow is optional.'
    },
    {
      screen: 'flows_home',
      part: (page) => [radios(page).nth(1), radios(page).last()],
      say: 'If you want one, choose from the ready-made ones,'
    },
    {
      screen: 'flows_home',
      part: (page) => button(page, 'All review flows'),
      say: 'or make your own, to match how your organization checks its work.'
    },
    {
      screen: 'flows_home',
      // The card itself, not Edit's row in it: in French and Spanish the card's name takes four lines, the card is
      // then over a third of the screen, and the light stayed on Edit's row (the frame check held both films).
      part: (page) => button(page, 'Edit').locator('../..'),
      say: 'It can have peer checks, back translations, consultant checks, or any other check that you make. And you decide who does each one.'
    },
    {
      screen: 'flows_home',
      say: 'For reviewers, the app is optional. You will see more about this later.'
    },
    {
      screen: 'flows_home',
      part: (page) => button(page, 'Back'),
      tap: true,
      until: (page) => button(page, /^Review flow/).waitFor({ timeout: 30_000 }),
      stay: 0.4
    },
    {
      screen: 'language_home',
      part: (page) => tab(page, 'Map'),
      say: 'The organization is made, and a language is set up and ready to go.',
      tap: true,
      until: (page) => button(page, /^Lumari: /).waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'status_home',
      part: (page) => button(page, /^Lumari: /),
      say: 'The map shows how the translation is progressing.',
      tap: true,
      until: shown('Luke'),
      stay: 0.6
    },
    {
      screen: 'map_home',
      say: 'In this language, the team chose to translate the Bible. So the map shows a list of books.'
    },
    {
      screen: 'map_home',
      part: (page) => button(page, /^Luke/),
      tap: true,
      until: (page) => page.getByText(/^Luke 1:1–4/).locator('visible=true').first().waitFor({ timeout: 30_000 }),
      stay: 0.6,
      offCamera: toOurPassages
    },
    {
      screen: 'book_map',
      say: 'Each book has passages. Each passage is translated first. Then it goes through the checks that its language chose in the review flow.'
    },
    {
      screen: 'book_map',
      say: 'On each row, you can see how far a passage is.'
    },
    {
      screen: 'book_map',
      part: (page) => row(page, 'Luke 13:31–35'),
      say: 'This passage has not been started.',
      tap: true,
      until: (page) => shows(page, 'path-step-record'),
      stay: 0.8
    },
    {
      screen: 'passage_record',
      part: (page) => id(page, 'primary-action'),
      say: 'First, the translator studies the passage.',
      tap: true,
      until: (page) => stepBar(page, 1).waitFor({ timeout: 30_000 }),
      stay: 0.8
    },
    {
      screen: 'study_guide',
      say: 'In the first step of this study guide, the team hears the passage, and talks about the questions together.'
    },
    {
      screen: 'study_guide',
      part: (page) => button(page, 'Close'),
      tap: true,
      until: (page) => shows(page, 'path-step-record'),
      stay: 0.4
    },
    {
      screen: 'passage_record',
      part: (page) => id(page, 'path-step-record'),
      say: 'Then the translator records it in their own language.',
      tap: true,
      until: (page) => shows(page, 'record-button'),
      stay: 0.8
    },
    {
      screen: 'workspace',
      // The whole card of the Bible and the verses below it (record-a-passage has the reasons).
      part: (page) => [
        page.getByRole('button', { name: uiPattern('recording.player.playTitle') }).locator('visible=true').first().locator('xpath=../..'),
        page.getByText(/Go tell that fox/).locator('visible=true').first()
      ],
      say: 'The Bible is at the top, to read or to hear.'
    },
    {
      screen: 'workspace',
      part: (page) => id(page, 'record-button'),
      say: 'The translator taps the red button and speaks.',
      tap: true,
      speak: 0
    },
    {
      screen: 'workspace',
      atSpeech: 7.8,
      say: 'Each pause starts a new part.'
    },
    {
      screen: 'workspace',
      atSpeech: 15,
      part: (page) => id(page, 'record-button'),
      tap: true,
      until: (page) => shows(page, 'live-part-2'),
      stay: 0.6
    },
    {
      screen: 'workspace',
      part: (page) => id(page, 'live-parts'),
      say: 'So it is easy to record one part again.'
    },
    {
      screen: 'workspace',
      part: (page) => button(page, uiText('recording.recorder.leave')),
      tap: true,
      // Both parts, not only the button under them: the parts reach the list one after the other, and the next line showed one of two.
      until: async (page) => {
        await shows(page, 'publish-button');
        await page.getByTestId('part-grip').locator('visible=true').nth(1).waitFor({ timeout: 30_000 });
      },
      stay: 0.8
    },
    {
      screen: 'workspace',
      part: fox,
      say: 'Key words, like fox in this passage, are marked in the Bible.',
      tap: true,
      until: (page) => button(page, 'Tie to your draft').waitFor({ timeout: 10_000 }),
      stay: 0.8
    },
    {
      screen: 'key_term_detail',
      part: (page) => button(page, 'Tie to your draft'),
      say: 'The translator links the key word to the recording. Reviewers see it there, and the team can come back to it later.',
      tap: true,
      until: (page) => id(page, 'toast').waitFor({ timeout: 10_000 }),
      stay: 1,
      offCamera: toastGone
    },
    {
      screen: 'key_term_detail',
      part: (page) => button(page, 'Back'),
      tap: true,
      until: (page) => shows(page, 'publish-button'),
      stay: 0.4
    },
    {
      screen: 'workspace',
      part: (page) => id(page, 'publish-button'),
      say: 'When every part is recorded, the translator taps Done, and asks for the first check.',
      tap: true,
      until: (page) => id(page, 'primary-action').waitFor({ timeout: 30_000 }),
      stay: 0.8
    },
    {
      screen: 'workspace',
      part: (page) => id(page, 'primary-action'),
      tap: true,
      until: (page) => id(page, 'toast').waitFor({ timeout: 30_000 }),
      stay: 0.8,
      offCamera: toastGone
    },
    {
      screen: 'passage_record',
      part: (page) => button(page, 'Back'),
      tap: true,
      until: (page) => row(page, 'Luke 15:11–32').waitFor({ timeout: 30_000 }),
      stay: 0.4
    },
    {
      screen: 'book_map',
      part: (page) => row(page, 'Luke 15:11–32'),
      say: 'This passage was recorded before. Now it needs a peer check.',
      tap: true,
      until: (page) => button(page, /^\d+\. Peer check/).waitFor({ timeout: 30_000 }),
      stay: 0.8
    },
    {
      screen: 'passage_record',
      part: (page) => id(page, 'primary-action'),
      say: 'Someone else on the team does this check.',
      tap: true,
      until: (page) => button(page, 'Listen, step 1 of 2').waitFor({ timeout: 30_000 }),
      stay: 0.8
    },
    {
      screen: 'review_capture',
      part: (page) => page.getByRole('button', { name: /^Play/ }).locator('visible=true').first(),
      say: 'The reviewer listens to the recording,',
      tap: true,
      stay: 4
    },
    {
      screen: 'review_capture',
      part: (page) => button(page, 'Add a note at this moment'),
      say: 'and can add a note at any moment.'
    },
    {
      screen: 'review_capture',
      part: (page) => id(page, 'primary-action'),
      tap: true,
      until: (page) => button(page, 'Needs changes').waitFor({ timeout: 10_000 }),
      stay: 0.8
    },
    {
      screen: 'review_capture',
      part: (page) => [button(page, 'Looks good'), button(page, 'Needs changes')],
      say: 'Then the reviewer decides. It looks good, or it needs changes and goes back to the translator.'
    },
    {
      screen: 'review_capture',
      part: (page) => button(page, 'Looks good'),
      tap: true,
      until: (page) => id(page, 'toast').waitFor({ timeout: 30_000 }),
      stay: 1,
      offCamera: toastGone
    },
    {
      screen: 'passage_record',
      part: (page) => button(page, /^\d+\. Community check/),
      say: 'The next check here is with people from the community.',
      tap: true,
      until: (page) => page.getByRole('dialog').locator('visible=true').last().waitFor({ timeout: 30_000 }),
      stay: 0.8
    },
    {
      screen: 'passage_record',
      part: (page) => page.getByRole('dialog').locator('visible=true').last().getByRole('button', { name: 'Ask someone' }).first(),
      tap: true,
      until: (page) => button(page, 'Someone without the app').waitFor({ timeout: 30_000 }),
      stay: 0.8
    },
    {
      screen: 'ask_someone',
      part: (page) => button(page, 'Someone without the app'),
      say: 'And reviewers do not need the app.',
      tap: true,
      stay: 0.6
    },
    {
      screen: 'ask_someone',
      part: (page) => id(page, 'primary-action'),
      say: 'LangQuest makes a link to the translation.',
      tap: true,
      until: (page) => shows(page, 'ask-link'),
      stay: 0.8
    },
    {
      screen: 'ask_someone',
      part: (page) => id(page, 'ask-link'),
      say: 'Send the link by WhatsApp, or any other messaging app. They open it in a browser, listen, and answer. They need no account.'
    },
    {
      screen: 'ask_someone',
      part: (page) => button(page, 'Close'),
      tap: true,
      until: (page) => shows(page, 'path-row-record'),
      stay: 0.4
    },
    {
      screen: 'passage_record',
      part: (page) => button(page, /^\d+\. Final approval/),
      say: 'When a passage has been through every check in its review flow, it is done.'
    },
    {
      screen: 'passage_record',
      part: (page) => button(page, 'Back'),
      tap: true,
      until: (page) => tab(page, /Work$/).waitFor({ timeout: 30_000 }),
      stay: 0.4
    },
    {
      screen: 'book_map',
      part: (page) => tab(page, /Work$/),
      tap: true,
      until: (page) => button(page, 'Live').waitFor({ timeout: 30_000 }),
      stay: 0.6
    },
    {
      screen: 'my_work',
      say: 'LangQuest is on Android, on iPhone, and in a web browser. To find out how to create your own account, review a translated passage, and more, see the videos linked in the description below.',
      videos: ['create-your-account-and-look-around', 'start-an-organization', 'record-a-passage', 'do-a-check', 'the-path-of-a-passage'],
      stay: 2
    }
  ]
};
