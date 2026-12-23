import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { esc } from '../apps/admin/src/pageBase';
import { ISSUE_LOGIC } from '../apps/admin/src/pageIssues';
import { askedOf, cardOf, CHAT_READER_SYSTEM, CHAT_WRITER_SYSTEM, chatLines, chatOf, chatReaderArgs, chatReaderPrompt, chatWriterArgs, chatWriterPrompt, faceOf, firstSaid, mendedFix, READER_LIMITS, READER_SYSTEM, readerArgs, readerPrompt, nightlyTitle, readSaid, saidBackOf, sentencesOf, withFirstSaid, WRITER_SYSTEM, writerArgs, writerPrompt, writtenChatOf, writtenOf } from './card-reader.mjs';

/**
 * The fresh reader of an issue card (docs/decisions/2026-12-18-a-fresh-reader-checks-each-issue-card.md). Caleb
 * Koster, 2026-12-18, on LAN-514: "Clicks French where exactly?"
 */

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const face = new Function('esc', `${ISSUE_LOGIC}; return { sentencesOf, firstSaid };`)(esc) as { sentencesOf: (t: string) => string[]; firstSaid: (t: string) => string };

// The words of the LAN-514 card that Caleb could not follow.
const lan514 = {
  title: 'Nightly: SETUP-087 Reference material: an open kind keeps its heading in view',
  problem: 'An organization admin who ticks French while the language list still fills in can lose the tap. The test failed once.',
  known: 'The language list redraws as the library sends more material, and the web app drops a tap during a redraw.',
  solution: "The team's developers get a nightly test that ticks French only once the language list is complete."
};

describe('the face the reader reads', () => {
  it('splits sentences as the dashboard face does', () => {
    for (const t of ['The app waits 4.2 s in server/x.ts. Then it stops. "Yes," the admin says.', 'One. Two!', '', 'No end', lan514.problem]) {
      expect(sentencesOf(t)).toEqual(face.sentencesOf(t));
      expect(firstSaid(t)).toBe(face.firstSaid(t));
    }
  });

  it('is only the first sentence of the problem, the cause and the fix: what the dashboard shows', () => {
    const f = faceOf(lan514);
    expect(f.map((l) => l.key)).toEqual(['see', 'why', 'fix']);
    expect(f[0].text).toBe('An organization admin who ticks French while the language list still fills in can lose the tap.');
    expect(readerPrompt(f)).not.toContain('The test failed once');
    // A nightly test's issue keeps the test's name as its title: the reader does not ask about it.
    expect(readerPrompt(f)).not.toContain('SETUP-087');
    expect(faceOf({ problem: '', known: 'Only this.' }).map((l) => l.key)).toEqual(['why']);
    expect(faceOf(null)).toEqual([]);
    expect(cardOf({ verdict: 'fix', card: lan514 })).toBe(lan514);
    expect(cardOf({ verdict: 'fix' })).toBeNull();
  });
});

describe('the reader', () => {
  it('has no tool, no file and no session to keep', () => {
    const args = readerArgs(faceOf(lan514));
    expect(args[args.indexOf('--tools') + 1]).toBe('');
    expect(args).not.toContain('--allowedTools');
    expect(args).toContain('--no-session-persistence');
    expect(args).not.toContain('--resume');
    expect(args[args.indexOf('--append-system-prompt') + 1]).toBe(READER_SYSTEM);
  });

  it('asks where, which, who and what the person sees, and never for code', () => {
    for (const w of ['which screen', 'which list', 'nightly test', 'web app', 'what does the person see', 'Do not ask for file names']) expect(READER_SYSTEM).toContain(w);
    // Its examples are not the words of the card it was made for, so a test on that card proves something.
    expect(READER_SYSTEM).not.toMatch(/French|lose the tap|film|peer check|merge it/);
  });

  it('keeps only questions about a line of the face, short, with words that line holds', () => {
    const f = faceOf(lan514);
    const answer = '```json\n' + JSON.stringify({ asked: [
      { line: 'see', words: 'ticks French', question: 'On which page of the web app is this language list?' },
      { line: 'see', words: 'words that are not there', question: 'What does the admin see afterwards?' },
      { line: 'title', words: 'SETUP-087', question: 'What is SETUP-087?' },
      { line: 'fix', words: 'nightly test', question: 'x '.repeat(40) },
      'not an object',
      { line: 'why', words: 'the library', question: 'What is the library?' }
    ] }) + '\n```';
    expect(askedOf(answer, f)).toEqual([
      { line: 'see', field: 'problem', words: 'ticks French', question: 'On which page of the web app is this language list?' },
      { line: 'see', field: 'problem', words: '', question: 'What does the admin see afterwards?' },
      { line: 'why', field: 'known', words: 'the library', question: 'What is the library?' }
    ]);
    expect(askedOf('{"asked":[]}', f)).toEqual([]);
    expect(askedOf('I think the card is fine.', f)).toBeNull();
    expect(askedOf('{"asked": "none"}', f)).toBeNull();
    const many = JSON.stringify({ asked: Array.from({ length: 10 }, () => ({ line: 'see', words: '', question: 'Where?' })) });
    expect(askedOf(many, f)).toHaveLength(READER_LIMITS.asked);
  });

  it('says the card back in its own words, and asks about the link, how much, an untaught name and lines that do not join (LAN-295, 2026-12-21)', () => {
    for (const w of ['say the card back in your own words', 'The link', 'How much', 'A name that the card did not teach', 'Lines that do not join', '"said"']) expect(READER_SYSTEM).toContain(w);
    const said = 'A page changed on Dec 18. All the nightly films now fail. Translators get new films.';
    expect(saidBackOf(JSON.stringify({ said, asked: [] }))).toBe(said);
    expect(saidBackOf('{"asked":[]}')).toBe('');
    expect(saidBackOf('not JSON')).toBe('');
    expect(saidBackOf(JSON.stringify({ said: 'word '.repeat(READER_LIMITS.said + 1) }))).toBe('');
  });

  it('reads the title of a card, but not a nightly test\'s name (LAN-295: "all of the nightly films ... or one in particular?")', () => {
    const card = { ...lan514, title: 'Three tutorial films stopped updating, so the nightly filming fails each night' };
    const f = faceOf(card);
    expect(f[0]).toMatchObject({ key: 'title', field: 'title', text: card.title });
    expect(faceOf(lan514).some((l) => l.key === 'title')).toBe(false);
    expect(nightlyTitle(lan514.title)).toBe(true);
    const written = writtenOf(JSON.stringify({ lines: [{ line: 'title', said: 'Watch how plays old films of 3 videos since Dec 18.' }] }), f);
    expect(written).toEqual({ title: 'Watch how plays old films of 3 videos since Dec 18' });
    expect(writtenOf(JSON.stringify({ lines: [{ line: 'title', said: 'word '.repeat(13) }] }), f)).toEqual({});
    expect(mendedFix({ verdict: 'fix', card }, written).card.title).toBe('Watch how plays old films of 3 videos since Dec 18');
  });

  it('gives the writer the reader\'s own words, to compare with the facts, even with no question', () => {
    const f = faceOf(lan514);
    const said = 'An admin ticks a language. The tick can go away.';
    const p = writerPrompt(lan514, f, [], said);
    expect(p).toContain('The reader said the card back as:\n\n' + said);
    expect(p).toContain('The reader asked:\n\nNothing.');
    expect(WRITER_SYSTEM).toContain('Compare those words with the facts of the card');
    expect(WRITER_SYSTEM).toContain('one chain');
    expect(writerArgs(lan514, f, [], said)[1]).toBe(p);
    // Without the reader's words, the prompt is as before.
    expect(writerPrompt(lan514, f, [])).not.toContain('said the card back');
  });

  it('gives a short writer the whole card and each question, never the manager\'s session', () => {
    const f = faceOf(lan514);
    const asked = [{ line: 'see', field: 'problem', words: 'ticks French', question: 'On which page?' }, { line: 'fix', field: 'solution', words: '', question: 'What changes for admins?' }];
    const card = { ...lan514, causeProof: 'The test ticks French on the Languages page while it loads.' };
    const p = writerPrompt(card, f, asked);
    // The facts under Details are the writer's facts.
    expect(p).toContain('causeProof: The test ticks French on the Languages page while it loads.');
    expect(p).toContain('The test failed once');
    expect(p).toContain('1. see, the words "ticks French": On which page?');
    expect(p).toContain('2. fix: What changes for admins?');
    expect(WRITER_SYSTEM).toContain('Never guess');
    const args = writerArgs(card, f, asked);
    expect(args[args.indexOf('--tools') + 1]).toBe('');
    expect(args).toContain('--no-session-persistence');
    expect(args).not.toContain('--resume');
  });

  it('keeps only one short sentence for a line of the face', () => {
    const f = faceOf(lan514);
    const said = 'On the Languages page of the web app, an organization admin can lose a tick on French.';
    expect(writtenOf(JSON.stringify({ lines: [{ line: 'see', said }] }), f)).toEqual({ problem: said });
    expect(writtenOf(JSON.stringify({ lines: [
      { line: 'title', said },
      { line: 'why', said: 'Too short.' },
      { line: 'fix', said: 'One sentence here. And a second one.' },
      { line: 'see', said: 'No end mark on this sentence at all' },
      { line: 'why', said: Array(READER_LIMITS.first + 1).fill('word').join(' ') + '.' }
    ] }), f)).toEqual({});
    expect(writtenOf('{"lines":[]}', f)).toEqual({});
    expect(writtenOf('not json', f)).toBeNull();
  });

  it('puts the new first sentence in place and keeps the rest of the line and the file', () => {
    expect(withFirstSaid('An admin  ticks\n French. The test failed once.', 'A new first sentence here.')).toBe('A new first sentence here. The test failed once.');
    expect(withFirstSaid('', 'Only this one now.')).toBe('Only this one now.');
    const fix = { verdict: 'fix', why: 'x', card: lan514 };
    const next = mendedFix(fix, { problem: 'On the Languages page, an admin can lose a tick.', title: 'Not this.' });
    expect(next.card.problem).toBe('On the Languages page, an admin can lose a tick. The test failed once.');
    expect(next.card.title).toBe(lan514.title);
    expect(next.card.known).toBe(lan514.known);
    expect(next.verdict).toBe('fix');
    expect(mendedFix(fix, null)).toBe(fix);
  });

  it('logs counts only, never the words of the card or the questions', () => {
    expect(readSaid(1, [{ line: 'see', field: 'problem', words: 'ticks French', question: 'On which page?' }, { line: 'see', field: 'problem', words: '', question: 'What then?' }, { line: 'fix', field: 'solution', words: '', question: 'Who?' }]))
      .toBe('the card reader, read 1: 3 questions (see 2, fix 1)');
    expect(readSaid(2, [])).toBe('the card reader, read 2: 0 questions');
    expect(readSaid(1, null)).toBe('the card reader, read 1: no answer it could read');
  });
});

// The chat of LAN-539 that Caleb could not follow (2026-12-22): "I have no idea what it's talking about."
const lan539 = {
  fix: {
    verdict: 'unconfirmed', noFix: 'The cause is not proven.', summary: 'On Dec 18 the nightly Android test tapped the close button, and the recording screen stayed open. Pull request 1342 makes the test wait for the second microphone question.',
    answer: 'No. The failure did not happen again in 11 Android runs today, and the draft fix\'s reason is wrong.\n\nAndroid asked again at once in all 11 runs, and close went back each time.',
    offer: 'Put back main\'s steps in the microphone test, so that the test keeps no wait that was made for the wrong reason.'
  },
  issue: { title: 'Nightly: REC-020 Microphone permission refused [Android emulator]', instructions: [{ at: 'x', text: 'See if you can reproduce this issue' }] }
};

describe('the reader of a reply in Talk with Claude (LAN-539, 2026-12-22)', () => {
  const chat = chatOf(lan539.fix, lan539.issue)!;
  it('reads only what the dashboard shows: the title, the admin\'s words, the reply and the button', () => {
    const p = chatReaderPrompt(chat);
    for (const w of ['Microphone permission refused', 'See if you can reproduce', 'close went back each time', 'Put back main\'s steps']) expect(p).toContain(w);
    expect(p).not.toContain('1342');
    expect(chatLines(chat).map((l) => l.key)).toEqual(['answer', 'offer']);
    expect(chatReaderPrompt({ ...chat, offer: '' })).toContain('There is no button.');
    // No message of an admin, or no reply: nothing to read.
    expect(chatOf(lan539.fix, { title: 'x' })).toBeNull();
    expect(chatOf({ ...lan539.fix, answer: '' }, lan539.issue)).toBeNull();
    expect(chatOf(null, lan539.issue)).toBeNull();
    // Its examples are not the words of the chat it was made for.
    expect(CHAT_READER_SYSTEM).not.toMatch(/microphone|11 runs|main's/);
  });
  it('gives the writer the facts, and neither session a tool', () => {
    const asked = askedOf(JSON.stringify({ asked: [{ line: 'offer', words: 'main\'s steps', question: 'What happens when I tap?' }] }), chatLines(chat))!;
    expect(asked).toEqual([{ line: 'offer', field: 'offer', words: 'main\'s steps', question: 'What happens when I tap?' }]);
    const p = chatWriterPrompt(lan539.fix, chat, asked, 'Claude ran a test.');
    for (const w of ['summary: On Dec 18', 'The reader said the chat back as:', '1. offer, the words "main\'s steps": What happens when I tap?']) expect(p).toContain(w);
    for (const args of [chatReaderArgs(chat), chatWriterArgs(lan539.fix, chat, asked)]) {
      expect(args[args.indexOf('--tools') + 1]).toBe('');
      expect(args).toContain('--no-session-persistence');
    }
    expect(CHAT_WRITER_SYSTEM).toContain('Never guess');
  });
  it('keeps new words only with the same yes or no, no new number and each command', () => {
    const of = (o: object, f: object = lan539.fix, c = chat) => writtenChatOf(JSON.stringify(o), f, c);
    const answer = 'No. I could not make the test fail again, so the cause is still unknown.\n\nOn Dec 18 the recording screen stayed open. Today I ran the test 11 times, and the screen closed each time.';
    const offer = 'Close the draft fix, pull request 1342. Nothing changes for translators.';
    expect(of({ answer, offer })).toEqual({ answer, offer });
    expect(of({ answer: answer.replace('No.', 'Yes.') })).toEqual({});
    expect(of({ answer: answer.replace('11', '12') })).toEqual({});
    expect(of({ offer: 'Close pull request 999. Nothing changes for translators.' })).toEqual({});
    expect(of({ answer: 'No. ' + 'word '.repeat(300) })).toEqual({});
    // An offer is never added.
    expect(of({ offer }, lan539.fix, { ...chat, offer: '' })).toEqual({});
    const run = { ...chat, answer: 'No. Run this:\n```\nnpm run diag\n```' };
    expect(of({ answer: 'No. Run the command that reads the records.' }, lan539.fix, run)).toEqual({});
    expect(of({ answer: 'No. Run the command that reads the records:\n```\nnpm run diag\n```' }, lan539.fix, run)).toHaveProperty('answer');
    expect(writtenChatOf('no JSON', lan539.fix, chat)).toBeNull();
    expect(of({})).toEqual({});
  });
});

describe('the fix job', () => {
  const wf = read('.github/workflows/user-issues.yml');
  const fixJob = wf.slice(wf.indexOf('\n  fix:\n'), wf.indexOf('\n  check:\n'));

  it('reads the card after the manager and its verdict, before the patch, and never loses the fix for it', () => {
    const at = fixJob.indexOf('- name: A fresh reader reads the card');
    expect(at).toBeGreaterThan(fixJob.indexOf('- name: The manager writes its verdict'));
    expect(at).toBeLessThan(fixJob.indexOf('- name: Production reads for Claude, stopped'));
    expect(at).toBeLessThan(fixJob.indexOf('- name: The change, as a patch'));
    const step = fixJob.slice(at, fixJob.indexOf('- name:', at + 10));
    expect(step).toContain('continue-on-error: true');
    // A short writer, never the manager's long session (Caleb Koster, 2026-12-21).
    expect(step).not.toContain('AGENT_RESUME');
    expect(step).toContain('agent-sandbox.mjs" card-reader /srv/agent/repo/.user-issues/fix.json');
  });

  it('copies the reader next to the scripts that import it', () => {
    for (const file of ['.github/workflows/user-issues.yml', '.github/workflows/agent-sandbox.yml']) {
      for (const line of read(file).split('\n').filter((l) => l.includes('cp ') && l.includes('scripts/agent-sandbox.mjs'))) expect(line).toContain('scripts/card-reader.mjs');
    }
  });
});
