// SETUP: Bring in our own content (docs/own-content.md): an organization's
// Word files and spreadsheets become study guides, notes and key words. The
// files are made here (packages/own-content/test/files.ts), so the test says
// what is in them. The tests share a world: the second uses the rules that
// the first one saved.
import { startFakeSite } from '../fixtures/fakeSite';
import { localServer } from './fixture';
import { expect, openAs, primary, test, text, useWorld } from './support';
import { createClient } from '@supabase/supabase-js';
import { runSnapshotWorker } from '@langquest-next/sync/server';
import type { Page } from '@playwright/test';
import { emptyRules, type GivenFile } from '../../packages/own-content/src/index';
import { excel, given, p, picture, table, word } from '../../packages/own-content/test/files';
import { pdf } from '../../packages/own-content/test/pdfFiles';
import { openBell } from './16-helpers';
import { expectOnScreen, orgHome, setup } from './setup-helpers';

const world = useWorld();
const PNG = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAEUlEQVR42mOI7r2GFTEMpAQAas5ToSn+RT4AAAAASUVORK5CYII=', 'base64'));

const guide = (path: string, title: string, words: string) => word(path, [
  p(title, 'Title'), p('Listen and picture it', 'H1'), p(words), picture('r1', 'The road'), p('Question: Who was the neighbor?', 'Q'),
  p('Act it out', 'H1'), table([['Who', 'What he did'], ['Priest', 'Walked past']]), p('Say the story in your own words.')
], { pictures: { 'road.png': PNG } });

async function openPage(page: Page): Promise<void> {
  const w = world();
  await openAs(page, w, 'ADMIN');
  await orgHome(page, w);
  await setup(page);
  await text(page, 'Reference material').click();
  await text(page, 'Bring in our own content').click();
}

async function choose(page: Page, files: GivenFile[]): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await text(page, 'Choose files').click();
  await (await chooser).setFiles(await Promise.all(files.map(async (f) => ({ name: f.path, mimeType: 'application/octet-stream', buffer: Buffer.from(await f.read()) }))));
}

test('SETUP-094 Bring in our own content: files become guides, notes and key words, and the page shows what is not in the app @wide', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPage(page);
  await text(page, 'Upload files').click();
  await choose(page, [
    guide('Luke 10b.docx', 'The good neighbor (Luke 10:25-37)', 'A lawyer asked Jesus a hard question.'),
    word('Lost and found.docx', [p('Lost and found', 'Title'), p('Listen', 'H1'), p('A shepherd looked for one sheep.')]),
    excel('notes.xlsx', { Notes: [['Reference', 'Phrase', 'Note'], ['Luke 10:30', 'robbers', 'Men who steal.']] }),
    given('words.csv', 'Term,Meaning\npriest,A man who serves in the temple\n'),
    given('old.doc', 'x')
  ]);
  await expectOnScreen(page, '2 documents', '2 spreadsheets', '1 file that the app can\'t show');

  await primary(page).click();
  await expectOnScreen(page, 'Not published', 'Your file · Luke 10b.docx', 'In the app', 'Study guides · 1', 'Notes · 1', 'Key words · 1');
  // With no key set at LangQuest there is no assistant, and nothing of it on the page.
  await expect(text(page, 'By hand')).toHaveCount(0);
  // The box a question stands in says "Question", so the word is not said twice; as text, the file's own words stand alone.
  await expect(text(page, 'Who was the neighbor?')).toBeVisible();
  await page.getByRole('button', { name: 'Question: Who was the neighbor?' }).first().click();
  await expectOnScreen(page, 'Shows as', 'Every paragraph like this');
  await page.getByRole('button', { name: 'Text', exact: true }).click();
  await expect(text(page, 'Who was the neighbor?')).toHaveCount(0);

  await text(page, 'Is all our content in the app?').click();
  await expectOnScreen(page, 'We can\'t see which passage these are about.', 'These are old Word or Excel files. Save them as .docx or .xlsx and upload them again.');
  await text(page, 'Choose a passage').click();
  await page.getByPlaceholder('Luke 10:25-37').fill('Luke 15:1-10');
  await text(page, 'Use Luke 15:1-10').click();
  // The last one placed closes the list.
  await expect(text(page, 'We can\'t see which passage these are about.')).toHaveCount(0);
  await expect(text(page, '1 part is not included')).toBeVisible();
  await text(page, 'Leave out').click();
  await expect(text(page, '0 parts are not included')).toBeVisible();
  await expect(page.getByTestId('own-content-All content-out')).toHaveCount(0);

  await primary(page).click();
  await expectOnScreen(page, 'Nothing is in your library yet. Check what was made. Then publish it.', 'Study guides · 2', 'New');
  await text(page, 'Publish 3 items').click();
  await expect(text(page, 'Your content is in the app')).toBeVisible({ timeout: 60_000 });
  await primary(page).click();
  await expectOnScreen(page, `${world().orgName} · Study guides`, `${world().orgName} · Notes`, `${world().orgName} · Key words`);
});

test('SETUP-095 New files with the same rules need no choices @wide', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPage(page);
  await expectOnScreen(page, 'Upload files with the same rules');
  await text(page, `${world().orgName} · Study guides`).click();
  await choose(page, [guide('Luke 15b.docx', 'The lost son (Luke 15:11-32)', 'A man had two sons.')]);
  await primary(page).click();
  await expectOnScreen(page, 'Your file · Luke 15b.docx', 'Who was the neighbor?');
  await expect(text(page, 'Who was the neighbor?')).toHaveCount(0);
  await text(page, 'Is all our content in the app?').click();
  await primary(page).click();
  await expectOnScreen(page, 'New version', 'Keep what is already published');
  await text(page, 'Publish 1 item').click();
  await expect(text(page, 'Your content is in the app')).toBeVisible({ timeout: 60_000 });
  await primary(page).click();
  await text(page, `${world().orgName} · Study guides`).click();
  await expectOnScreen(page, 'Version 2', '3 passages', 'The good neighbor (Luke 10:25-37)', 'The lost son (Luke 15:11-32)');
});

test('SETUP-096 On a phone, Bring in our own content says to use a computer', async ({ page }) => {
  await openPage(page);
  await expectOnScreen(page, 'Use a computer for this', 'Open LangQuest in a browser on a computer. Then open Reference material and choose Bring in our own content.');
  await expect(text(page, 'Upload files')).toHaveCount(0);
});

/** What LangQuest staff do on the ops dashboard, as the service role. */
async function staff(requestId: string, args: { p_do: string; p_body?: string; p_due?: string; p_answers?: string[]; p_rules?: unknown }): Promise<void> {
  const s = localServer();
  const service = createClient(s.url, s.service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await service.rpc('content_request_staff', { p_id: requestId, p_body: '', p_due: null, p_answers: null, p_rules: null, p_by: 'ui test', ...args });
  expect(error).toBeNull();
  expect(data).toBe('ok');
}

test('SETUP-097 Ask the LangQuest team: the files go, the day and the messages show, and what LangQuest made is published @wide', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPage(page);
  await text(page, 'Ask the LangQuest team to do it').click();
  await expectOnScreen(page, 'We answer in 2 working days');
  // Its first line of every step starts with "Task", which only rules made for these files know.
  const files = [word('Luke 8b.docx', [p('The farmer (Luke 8:4-15)', 'Title'), p('Task: Listen'), p('A farmer went out to sow.'), p('Task: Act'), p('Show what the seed did.')])];
  await choose(page, files);
  await expectOnScreen(page, '1 document');
  await page.getByTestId('own-content-what').fill('Study guides for Luke 8');
  const sent = page.waitForResponse((r) => r.url().includes('/rpc/content_request_send'));
  await primary(page).click();
  const { id } = (await (await sent).json()) as { id: string };
  await expectOnScreen(page, 'Your request', 'You sent the request', 'LangQuest makes your content');
  await expect(text(page, /We answer by /)).toBeVisible();

  const due = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  await staff(id, { p_do: 'making', p_due: due, p_body: 'Is each task a step?', p_answers: ['Yes', 'No'] });
  await openPage(page);
  await text(page, 'Study guides for Luke 8').click();
  await expect(text(page, /Your content is ready to check on /).first()).toBeVisible();
  await text(page, 'Yes').click();
  await expect(page.getByRole('button', { name: 'No', exact: true })).toHaveCount(0);

  await staff(id, { p_do: 'ready', p_rules: { ...emptyRules('eng'), documents: [{ files: '*', makes: 'guides', steps: { at: 'starts', words: 'Task:' }, paragraphs: [] }] } });
  // The Inbox says so, and opens the request.
  await openAs(page, world(), 'ADMIN');
  await openBell(page);
  await text(page, 'LangQuest answered about your content').click();
  await text(page, 'See the preview').click();
  await expectOnScreen(page, 'Not published', 'Your file · Luke 8b.docx', 'Study guides · 1');
  await text(page, 'Is all our content in the app?').click();
  await expect(text(page, '5 parts are in the app')).toBeVisible();
  await primary(page).click();
  await text(page, 'Publish 1 item').click();
  await expect(text(page, 'Your content is in the app')).toBeVisible({ timeout: 60_000 });
  await text(page, 'Upload files with the same rules').click();
  await expect(text(page, /You published this content/)).toBeVisible();
});

test('SETUP-098 Content from our API: another person enters the key on a safe page, and what is chosen there becomes content @wide', async ({ page, context }) => {
  const site = await startFakeSite(PNG);
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openPage(page);
    await text(page, 'Get it from our website, app or API').click();
    await page.getByTestId('own-content-address').fill('hope');
    await primary(page).click();
    await expectOnScreen(page, 'This is not an address. Write it like hopebible.org/studies.');
    await page.getByTestId('own-content-address').fill(`${site.url}/api`);
    await primary(page).click();
    await expectOnScreen(page, 'Who has the key?');

    await text(page, 'Another person has it').click();
    const message = await page.getByTestId('own-content-key-message').innerText();
    expect(message).toContain(`${site.url}/api`);
    // The programmer's own browser, with no account.
    const programmer = await context.browser()!.newPage();
    await programmer.goto(/https?:\S+\/content-key\/\w+/.exec(message)![0]);
    await programmer.getByLabel('Key', { exact: true }).fill('wrong');
    await programmer.getByRole('button', { name: 'Save the key' }).click();
    await expect(programmer.getByRole('alert')).toHaveText('This address did not accept the key. Check the key and the address.');
    await programmer.getByLabel('Key', { exact: true }).fill('hope-key');
    await programmer.getByRole('button', { name: 'Save the key' }).click();
    await expect(programmer.getByRole('heading')).toHaveText('The key is saved');
    await programmer.close();

    // The Inbox says so, and opens the address, now with its key.
    await openAs(page, world(), 'ADMIN');
    await openBell(page);
    await text(page, /^The key for localhost:\d+ is here$/).click();
    await expectOnScreen(page, 'Choose the content', 'Guides', 'Words');
    await text(page, 'Guides').click();
    await text(page, 'Words').click();
    await text(page, 'Look for new content each day').click();
    await primary(page).click();
    await expectOnScreen(page, 'Not published', 'Study guides · 2', 'Key words · 1', 'A lawyer asked Jesus a hard question.');
    await text(page, 'Is all our content in the app?').click();
    await primary(page).click();
    await text(page, 'Publish 2 items').click();
    await expect(text(page, 'Your content is in the app')).toBeVisible({ timeout: 60_000 });

    // Next time the address is a row, and what was chosen is ticked.
    await text(page, 'Upload files with the same rules').click();
    await text(page, /^localhost:\d+$/).click();
    await expectOnScreen(page, 'Choose the content');
    await expect(page.getByRole('checkbox', { name: 'Guides' })).toBeChecked();

    // A website needs no key: its pages are the choice.
    await openPage(page);
    await text(page, 'Get it from our website, app or API').click();
    await page.getByTestId('own-content-address').fill(`${site.url}/studies/`);
    await primary(page).click();
    await expectOnScreen(page, 'Studies', '2 pages');
    await primary(page).click();
    await expectOnScreen(page, 'Study guides · 2', 'The story of Luke 8.');
  } finally { await site.stop(); }
});

test('SETUP-099 The assistant: it helps with the first try, changes the content as the admin asks, and stops at the day\'s limit @wide', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // The Worker here has no key, as in production until LangQuest sets one, so the test answers for it.
  const asked: { outline: string; said: { by: string; text: string }[]; language: string }[] = [];
  const by = (paragraphs: object[]) => ({
    documents: [{ files: '*', makes: 'guides', steps: { at: 'starts', words: 'SESSION' }, paragraphs }], tables: [], wordMark: '', places: [], leaveOut: [], bringBack: []
  });
  const again = new Date(Date.now() + 3_600_000).toISOString();
  const answer = (over: object) => ({ status: 200, json: { say: '', answers: [], askTeam: false, change: null, used: 0.5, again, ...over } });
  const answers = [
    answer({ say: 'Each session is now a step.', change: by([]) }),
    answer({ say: 'In all guides, or only in this one?', answers: ['All guides', 'Only this one'], used: 0.7 }),
    answer({ say: 'Each line that starts with In that culture is now a culture box, and the intro is about Luke 1.', used: 0.85,
      change: { ...by([{ starts: 'In that culture', as: 'culture' }]), places: [{ id: 'Intro.docx', ref: 'Luke 1:1-4' }] } }),
    { status: 429, json: { error: 'limit', used: 1, again } }
  ];
  let used = 0.4;
  await page.route('**/api/orgs/*/content-assistant', async (route) => {
    const headers = { 'access-control-allow-origin': '*' };
    if (route.request().method() === 'GET') return route.fulfill({ headers, json: { on: true, used, again } });
    asked.push(route.request().postDataJSON() as (typeof asked)[number]);
    const next = answers.shift()!;
    used = next.json.used;
    return route.fulfill({ headers, ...next });
  });

  await openPage(page);
  await text(page, 'Upload files').click();
  await choose(page, [
    word('Luke 10.docx', [p('The good neighbor (Luke 10:25-37)', 'Title'), p('SESSION ONE Hear it'), p('A lawyer asked a hard question.'), p('SESSION TWO Tell it'), p('In that culture, priests kept away from the dead.')]),
    word('Intro.docx', [p('How to start', 'Title'), p('SESSION ONE Read'), p('Read it aloud.')])
  ]);
  await expect(page.getByRole('switch', { name: 'The assistant helps with the first try' })).toBeChecked();
  await primary(page).click();
  await expectOnScreen(page, 'Each session is now a step.', 'Assistant use today: 50%', '1/2');
  expect(asked[0]).toMatchObject({ said: [], language: 'en' });
  expect(asked[0]!.outline).toContain('A lawyer asked a hard question.');

  const say = async (words: string) => { await page.getByTestId('assistant-words').fill(words); await page.getByRole('button', { name: 'Send to the assistant' }).click(); };
  await say('Make the culture lines boxes, and place the intro.');
  await expectOnScreen(page, 'In all guides, or only in this one?');
  await text(page, 'All guides').click();
  await expectOnScreen(page, /In the app: \d+% → 100% of your content/, 'You are near today\'s limit.', 'Study guides · 2', 'Your file · Luke 10.docx');
  expect(asked[2]!.said.map((s) => s.text).slice(-2)).toEqual(['In all guides, or only in this one?', 'All guides']);

  await page.getByRole('button', { name: 'Undo this change' }).click();
  await expectOnScreen(page, 'You undid this change.', 'Study guides · 1');

  // What is not in the app can go to the assistant with its words written; at the limit only the assistant stops.
  await text(page, 'Is all our content in the app?').click();
  await text(page, 'Ask the assistant about these').click();
  await expect(page.getByTestId('assistant-words')).toHaveValue('Some of our content is not in the app. Please put it in, where it fits.');
  await page.getByRole('button', { name: 'Send to the assistant' }).click();
  await expectOnScreen(page, 'Assistant use today: 100%', /The assistant starts again on .+ You can go on with everything else\./, 'Ask the LangQuest team');
  await expect(page.getByRole('button', { name: 'Send to the assistant' })).toHaveCount(0);
  await text(page, 'By hand').click();
  await expectOnScreen(page, 'How this file becomes a guide');
});

test('SETUP-100 A Paratext project becomes a Bible: the page shows each verse, what to look at, and what the app does not show @wide', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPage(page);
  await text(page, 'Upload files').click();
  await choose(page, [
    given('43LUKHBN.SFM', '\\id LUK\n\\h Luke\n\\c 1\n\\s The start\n\\v 1 Many people\\f + \\ft Or: some\\f* have tried\n\\p\n\\v 2 to tell the story.\n\\v 4 So that you know.\n\\c 2\n\\p\n\\v 1 In those days'),
    given('42MRKHBN.SFM', '\\id MRK\n\\h Mark\n\\c 1\n\\p Loose words\n\\v 1 The good news'),
    given('Settings.xml', '<ScriptureText><Name>HBN</Name><FullName>Hope Bible</FullName><Versification>4</Versification><Copyright>Hope Bible Network</Copyright></ScriptureText>')
  ]);
  await expectOnScreen(page, '2 Bible books');
  await primary(page).click();
  await expectOnScreen(page, 'Not published', 'Bible · 2', 'Your file · 42MRKHBN.SFM', 'Mark 1', 'These words are not in a verse: Loose words');
  await page.getByRole('button', { name: /^Luke/ }).click();
  // The verse right after a heading is there, and the one the file does not have is named.
  await expectOnScreen(page, 'Luke 1', 'Many people have tried', 'Verse 3 is not in the file.', 'English');
  await page.getByRole('button', { name: 'Next chapter' }).click();
  await expectOnScreen(page, 'Luke 2');

  await text(page, 'Is all our content in the app?').click();
  await expectOnScreen(page, 'In the app · 5', '1 part is not included', 'Left out · 3', 'These words are not in a verse. Put them after a verse number in your file, and upload it again.');
  await primary(page).click();
  await expect(page.getByTestId('own-content-short')).toHaveValue('HBN');
  await expect(page.getByTestId('own-content-copyright')).toHaveValue('Hope Bible Network');
  await text(page, 'Publish 1 item').click();
  await expect(text(page, 'Your content is in the app')).toBeVisible({ timeout: 60_000 });
  await primary(page).click();
  await text(page, 'Hope Bible').first().click();
  await expectOnScreen(page, 'Version 1', 'Bible · English · HBN');
});

test('SETUP-101 A PDF, a dictionary from FLEx and a Bible in USX: words, headings and pictures of the PDF become a study guide @wide', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPage(page);
  await text(page, 'Upload files').click();
  const entry = (word: string, meaning: string) => `<entry id="${word}"><lexical-unit><form lang="pmy"><text>${word}</text></form></lexical-unit><sense><gloss lang="en"><text>${meaning}</text></gloss></sense></entry>`;
  await choose(page, [
    given('Luke 10.pdf', pdf([{ draw: [
      { x: 50, y: 700, size: 24, text: 'The good neighbor (Luke 10:25-37)' }, { x: 50, y: 660, size: 16, text: 'Listen and picture it' },
      { x: 50, y: 630, text: 'A lawyer asked Jesus a hard question.' }, { x: 50, y: 480, w: 200, h: 120, color: 'e08040' }, { x: 300, y: 480, w: 160, h: 120, photo: true },
      { x: 60, y: 440, text: '1. Read it aloud.' }, { x: 60, y: 422, text: '2. Tell it to a friend.' }
    ] }])),
    given('scan.pdf', pdf([{ draw: [{ x: 0, y: 0, w: 600, h: 800, color: 'eeeeee' }] }])),
    given('words.lift', `<?xml version="1.0"?><lift version="0.13">${entry('imam', 'priest')}${entry('minyak', 'oil')}</lift>`),
    given('041MAT.usx', '<usx version="3.0"><book code="MAT" style="id"/><chapter number="1" style="c"/><para style="p"><verse number="1" style="v"/>The book of the family of Jesus.</para></usx>')
  ]);
  await expectOnScreen(page, '2 documents', '1 spreadsheet', '1 Bible book');
  await primary(page).click();
  await expectOnScreen(page, 'Bible · 1', 'Study guides · 1', 'Key words · 2');
  await text(page, 'Study guides · 1').click();
  await expectOnScreen(page, 'Your file · Luke 10.pdf', 'Listen and picture it', 'A lawyer asked Jesus a hard question.', 'Tell it to a friend.');
  await text(page, 'Is all our content in the app?').click();
  // The scan alone: both pictures of the guide are in the app.
  await expectOnScreen(page, '1 part is not included', /The pages of these PDF files are pictures/);
});

/** A tone as a WAV file: sound every browser can open. */
function tone(seconds: number, hz: number): Buffer {
  const rate = 16_000, n = Math.round(seconds * rate), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(9000 * Math.sin((2 * Math.PI * hz * i) / rate)), 44 + i * 2);
  return b;
}

test('SETUP-102 Recordings a team made before go to their passages: the page shows where each goes, and which are left out @wide', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPage(page);
  await page.getByTestId('own-content-recordings').click();
  const alpha = world().languages.A;
  await choose(page, [
    given('Luke 13.1-5.wav', tone(1, 330)), given('Luke 13.6-9.wav', tone(1.5, 440)), given('Luke 15 11-32.wav', tone(1, 550)),
    given('WhatsApp Audio 2026-03-01.wav', tone(2, 660)), given('broken.mp3', 'x')
  ]);
  await page.getByTestId('recordings-language').click();
  await page.getByRole('button', { name: alpha.name, exact: true }).click();
  await primary(page).click();
  // Two files are one passage, and nothing is published yet.
  await expectOnScreen(page, 'Not published', 'All · 1', 'Not included · 3', 'Luke 13:1–9', 'Verses 13:1–5', 'Verses 13:6–9', '0:02');
  await text(page, 'Play the passage').click();
  await expect(text(page, 'Pause')).toBeVisible();

  // What has no place says why; one gets its passage by hand, and the other adds a version.
  await text(page, 'Not included · 3').click();
  await expectOnScreen(page, 'The name does not say the passage', 'The passage has a recording already', 'The file does not play');
  await text(page, 'WhatsApp Audio 2026-03-01.wav').click();
  await page.getByTestId('recording-passage').fill('Luke 14:1-14');
  await text(page, 'Put it there').click();
  await text(page, 'Add them as the newest version').click();
  await expectOnScreen(page, 'All · 3', 'Not included · 1');

  await primary(page).click();
  await expectOnScreen(page, '4 of 5 recordings have a place.', 'You cannot delete a recording after you publish it.', '3 passages · 4 recordings');
  await text(page, 'Publish 4 recordings').click();
  await expect(text(page, 'The recordings are in the app')).toBeVisible({ timeout: 90_000 });
  await expectOnScreen(page, '3 passages have their recordings now.');
  const s = localServer();
  const { data } = await createClient(s.url, s.service, { auth: { persistSession: false, autoRefreshToken: false } }).from('events').select('type, payload').eq('org_id', world().orgId).eq('stream_id', alpha.languageId).in('type', ['v1.RecordingAdded', 'v1.TakeSubmitted']);
  const added = (data ?? []).filter((e) => JSON.stringify(e.payload).includes('"upload:'));
  expect(added.filter((e) => e.type === 'v1.RecordingAdded')).toHaveLength(4);
});

/**
 * The server's snapshot of the language, as its job makes it every few minutes: from then on a browser that opens the
 * language keeps its passages on disk, and not every event.
 */
async function snapshotOf(languageId: string): Promise<void> {
  const s = localServer();
  await runSnapshotWorker(createClient(s.url, s.service, { auth: { persistSession: false, autoRefreshToken: false } }), 1000, undefined, (_org, stream) => stream === languageId);
}

test('SETUP-103 Recordings with names only the team knows: the assistant matches them by what the admin says and a table, and the admin corrects it @wide', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const again = new Date(Date.now() + 5 * 3600_000).toISOString();
  const asked: { about?: string; outline: string; said: { by: string; text: string }[] }[] = [];
  const by = (c: object) => ({ rules: [], languages: [], books: [], places: [], leaveOut: [], bringBack: [], existing: 'leave_out', ...c });
  const answers = [
    { say: 'The table says the passage of each story.', answers: [], askTeam: false, used: 0.2, again,
      change: by({ places: ['Alpha/Story 1.wav', 'Alpha/Story 1 first try.wav'].map((id) => ({ id, passage: 'Luke 13:22-30' })) }) },
    { say: 'Files with "first try" are now an older version.', answers: [], askTeam: false, used: 0.3, again, change: by({ rules: [{ files: '*first try*', makes: 'recordings', version: 0 }] }) }
  ];
  await page.route('**/api/orgs/*/content-assistant', async (route) => {
    const headers = { 'access-control-allow-origin': '*' };
    if (route.request().method() === 'GET') return route.fulfill({ headers, json: { on: true, used: 0.1, again } });
    asked.push(route.request().postDataJSON() as (typeof asked)[number]);
    return route.fulfill({ headers, json: answers.shift()! });
  });

  // The language is open in the app, which syncs it each time the tab is shown again. The page's own reading must not
  // get between: it said "The language does not have this passage" of every recording (LAN-722).
  await snapshotOf(world().languages.A.languageId);
  await openPage(page);
  await page.getByTestId('own-content-recordings').click();
  await choose(page, [given('Alpha/Story 1.wav', tone(1, 330)), given('Alpha/Story 1 first try.wav', tone(1.5, 440)), given('Stories.csv', 'Story,Passage\nStory 1,Luke 13:22-30\n')]);
  await page.getByTestId('recordings-words').fill('The table says which passage each story is.');
  await page.evaluate(() => { setInterval(() => document.dispatchEvent(new Event('visibilitychange')), 20); });
  await primary(page).click();

  // It reads names, the table and the admin's words; two files with the same verses are what to look at.
  await expectOnScreen(page, 'The table says the passage of each story.', /In the app: 0% → 100% of your content/, 'Look at these first · 1', 'Luke 13:22–30', 'Two files have the same verses.');
  expect(asked[0]).toMatchObject({ about: 'recordings', said: [{ by: 'admin', text: 'The table says which passage each story is.' }] });
  expect(asked[0]!.outline).toContain('Story 1 | Luke 13:22-30');

  await page.getByTestId('assistant-words').fill('Files with "first try" in the name are an older version.');
  await page.getByRole('button', { name: 'Send to the assistant' }).click();
  await expectOnScreen(page, 'Version 2 (newest)', 'Alpha/Story 1.wav');
  await text(page, 'Version 1').click();
  await expectOnScreen(page, 'Alpha/Story 1 first try.wav');
  await page.getByRole('button', { name: 'Undo this change' }).click();
  await expectOnScreen(page, 'You undid this change.', 'Two files have the same verses.');
});

test('SETUP-104 Files in the wrong upload: a Bible and a PDF among the recordings go to Upload files, and recordings among the content go to the recordings @wide', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPage(page);
  await page.getByTestId('own-content-recordings').click();
  await choose(page, [
    given('Luke 13.10-13.wav', tone(1, 330)), given('Luke 13.14-17.wav', tone(1, 440)), given('names.csv', 'File,Reader\nLuke 13.10-13,Ana\n'),
    given('42LUK.SFM', '\\id LUK\n\\c 1\n\\p\n\\v 1 Many have tried to write this down.\n\\v 2 They saw it.\n'),
    given('The good neighbor.pdf', pdf([{ draw: [{ x: 60, y: 720, size: 24, bold: true, text: 'The good neighbor (Luke 10:25-37)' }, { x: 60, y: 680, size: 12, text: 'A lawyer asked Jesus a hard question.' }, { x: 60, y: 664, size: 12, text: 'Jesus told him a story.' }] }]))
  ]);
  await page.getByTestId('recordings-language').click();
  await page.getByRole('button', { name: world().languages.A.name, exact: true }).click();
  await primary(page).click();
  // The table names a recording, so it is here on purpose; the other two are not recordings.
  await expectOnScreen(page, 'These belong in "Upload files": 1 Bible book, 1 document', '42LUK.SFM, The good neighbor.pdf', 'Luke 13:10–17');
  await page.getByTestId('move-files').getByRole('button').click();
  await expectOnScreen(page, '2 files', '1 Bible book', '1 document');
  await primary(page).click();
  await expectOnScreen(page, 'Not published', 'Bible · 1', 'Study guides · 1');

  // The recordings wait as they were, without the files that left.
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expectOnScreen(page, 'Luke 13:10–17', 'Verses 13:10–13');
  await expect(page.getByTestId('move-files')).toHaveCount(0);

  // The other way: sound that no guide has.
  await openPage(page);
  await text(page, 'Upload files').click();
  await choose(page, [guide('Luke 10b.docx', 'The good neighbor (Luke 10:25-37)', 'A lawyer asked Jesus a hard question.'), given('Luke 14.1-14.wav', tone(1, 550))]);
  await primary(page).click();
  await expectOnScreen(page, 'No guide and no key word uses these: 1 recording. Did your teams record them?', 'Luke 14.1-14.wav');
  await page.getByTestId('move-files').getByRole('button').click();
  await expectOnScreen(page, 'Recordings our teams made before', '1 file', '1 recording');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expectOnScreen(page, 'Study guides · 1');
  await expect(page.getByTestId('move-files')).toHaveCount(0);
});
