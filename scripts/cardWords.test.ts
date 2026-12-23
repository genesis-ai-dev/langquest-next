import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { answerProblems, CARD_FACE_WORDS, causeProblems, chainProblems, cardWordProblems, chatProblems, CLAUDE_WHY, FACE_LIMITS, fileProblems, firstSentenceProblems, fixNote, foundFixProblems, isAnswersFile, fixWordsProblems, fixNoteParts, peopleProblems, researchItemProblems, titlePeopleProblems, WHY_STOPPED, whyOfNote } from './card-words.mjs';
import { wordProblems } from './tutorial-review.mjs';

// The one word standard for every ops dashboard card (docs/card-words.md). The card that started it, word for word
// (2026-11-24): a reason that named two files, used the passive voice, and ran to 79 words.
const CALEBS_CARD = "The request is for a bolder light, with a white border, round the button the voice names. The light is drawn by the filming code in e2e/tutorials/film.ts, for every video, and the video's own file (e2e/tutorials/edit-a-finished-version.ts) and its lines cannot change it. The last Spanish film was filmed with no problem found by the frame check. A person must decide whether to change how the light looks in all videos, or to make the frame check read it differently.";

describe('the checker of a card\'s words', () => {
  it('rejects the card that started the standard, and says what to do instead', () => {
    const p = cardWordProblems(CALEBS_CARD);
    expect(p.some((x) => x.startsWith('Names a file ("e2e/tutorials/film.ts")'))).toBe(true);
    expect(p.some((x) => x.startsWith('Uses the passive voice ("is drawn by")'))).toBe(true);
    expect(p.some((x) => /^Has 79 words/.test(x))).toBe(true);
  });

  it('rejects code words, jargon, ids, minute-only times, long sentences and a start with "It"', () => {
    expect(cardWordProblems('Claude starts at its next fix run (:20 and :50 each hour).')[0]).toMatch(/minutes only/);
    expect(cardWordProblems('The table snapshot_units_staged fills.')[0]).toMatch(/code word \("snapshot_units_staged"\)/);
    expect(cardWordProblems('The app reads userIssues first.')[0]).toMatch(/code word/);
    expect(cardWordProblems('Give Claude the OIDC token.').some((x) => /"oidc"/.test(x))).toBe(true);
    expect(cardWordProblems('Commit 9f3c2a1b broke the build.')[0]).toMatch(/id or a commit/);
    expect(cardWordProblems('It fails each night.')[0]).toMatch(/Starts with "It"/);
    // "It" for the thing that acts, past the first word (LAN-381: the Swahili Bible, or the team?).
    expect(cardWordProblems('The team added Swahili. It shows only English Bibles.')[0]).toMatch(/Says "It" for the thing that acts/);
    expect(cardWordProblems('The team added Swahili, but it sees only English Bibles.')[0]).toMatch(/Says "it"/);
    expect(cardWordProblems('The team added Swahili. They see only English Bibles.')[0]).toMatch(/Says "They"/);
    expect(cardWordProblems(Array(30).fill('word').join(' ') + '.')[0]).toMatch(/Sentence 1 has 30 words/);
  });

  it('lets plain words through, and the names of products', () => {
    expect(cardWordProblems('The Spanish video shows the old Save button. Viewers on iPhone and YouTube see it.')).toEqual([]);
    expect(cardWordProblems('')).toEqual([]);
  });

  it('keeps its own fixed words: each reason Claude stopped passes', () => {
    for (const [k, w] of Object.entries(WHY_STOPPED)) {
      expect([...cardWordProblems(w.label, { max: 8 }), ...cardWordProblems(w.says), ...cardWordProblems(w.youCan)], k).toEqual([]);
      expect(['tell', 'retry', 'app']).toContain(w.act);
    }
    for (const k of CLAUDE_WHY) expect(WHY_STOPPED).toHaveProperty(k);
  });
});

describe('why Claude stopped, kept in a fix\'s note', () => {
  it('keeps the reason, Claude\'s plain words and the technical part in one note, and reads them back', () => {
    const note = fixNote('needsChoice', 'Choose: 1. Change all videos. 2. Keep it.', 'film.ts draws the light.');
    expect(fixNoteParts(note)).toEqual({ why: 'needsChoice', plain: 'Choose: 1. Change all videos. 2. Keep it.', technical: 'film.ts draws the light.' });
    expect(fixNote('nonsense', '', 'x')).toMatch(/^why=unknown\n/);
    expect(fixNote('broke', '', 'y'.repeat(2000)).length).toBeLessThanOrEqual(1000);
  });

  it('reads the reason of a note written before the reason was kept', () => {
    expect(fixNoteParts(CALEBS_CARD)).toEqual({ why: 'needsChoice', plain: '', technical: CALEBS_CARD });
    expect(whyOfNote('Its checks failed (gate: failure), so the pull request is closed.')).toBe('checksFailed');
    expect(whyOfNote('It did not merge within 24 hours, so the pull request is closed.')).toBe('tooSlow');
    expect(whyOfNote('The second check stopped it: it reads a file.')).toBe('safety');
    expect(whyOfNote('GitHub did not let the App open the pull request (403).')).toBe('noAccess');
    expect(whyOfNote('Claude wrote no fix.json.')).toBe('broke');
    expect(whyOfNote('The cause is in the app.', true)).toBe('needsApp');
    expect(whyOfNote('the script would not run')).toBe('unknown');
  });
});

describe('the checks that make Claude mend its words', () => {
  it('lists the card fields of a JSON file that break the standard, and the command line exits 1 on them', () => {
    const value = { file: [{ title: 'Audio will not play', problem: 'It fails in snapshot_units_staged.', cause: 'apps/mobile/src/x.ts line 4' }] };
    expect(fileProblems(value)).toEqual([
      'file[0].problem: Has a code word ("snapshot_units_staged"). Name the thing by what it does.',
      'file[0].problem: Starts with "It". Start with the name of the thing, so a person who reads only this line knows what it is about.',
      'file[0].problem: Names no person in its first sentence. Start from a role: a translator, a reviewer, an admin, a partner, a developer, or a person who wants to do harm.',
      'file[0].problem: Does not say what the person does or owns in LangQuest. Name the work or the data: recordings, passages, reviews, feedback, a download.'
    ]);
    expect(fileProblems(value, undefined, { people: false })).toHaveLength(2);
    const dir = mkdtempSync(join(tmpdir(), 'card-words-'));
    writeFileSync(join(dir, 'bad.json'), JSON.stringify(value));
    writeFileSync(join(dir, 'good.json'), JSON.stringify({ file: [{ problem: 'A translator taps Play on the reference audio in the web app. The audio does not play.' }], why: 'needsChoice' }));
    const run = (f: string) => { try { execFileSync(process.execPath, ['scripts/card-words.mjs', join(dir, f)], { stdio: 'pipe' }); return 0; } catch (e) { return (e as { status: number }).status; } };
    expect(run('bad.json')).toBe(1);
    expect(run('good.json')).toBe(0);
  });

  it('holds the issue manager\'s choice to card words and a length the card shows whole, with no "Let\'s say"', () => {
    // LAN-380's choice, as the issue manager wrote it on 2026-12-04, with its end: 111 words, kept to 600 characters, so the card ended "3. Keep…".
    const long = 'Android phones cannot turn on notifications. The Android app has no link to a Google push project, so Google refuses each phone. '
      + 'Only a person can make that project and its keys. Choose one: 1. Recommended: make a Google push project for the Android app. Add its settings file to the app. '
      + 'Give its server key to the service that sends our push messages. Then make a new Android store build. Claude then reads the records and confirms that Android '
      + 'phones turn on notifications. 2. Hide the Notifications switch on Android until you do option 1. Claude then writes that change for your review. 3. Keep the switch as it is.';
    const card = { problem: 'A reviewer on Android turns on Notifications on Me. The switch goes back to off, and the reviewer gets no alert.',
      known: 'Android gives a push address only to apps with a Google push project. Our Android app has none. All 11 failures are on Android, on 6 app versions.',
      solution: 'Make the Google push project, or remove the switch.' };
    expect(fileProblems({ verdict: 'decision', why: long, card })).toEqual(['why: Has 111 words. Use 70 or fewer here; put the rest under Details.',
      'card: The card shows 169 words (problem, known, also, solution and why). Use 150 or fewer: keep one fact for each line, and put the rest under Details.']);
    expect(fileProblems({ verdict: 'decision', why: 'A reviewer on Android cannot turn on alerts. Choose: remove the switch, or make a Google push project.', card })).toEqual([]);
    // A research item's why is still a people line that starts with a case.
    expect(fileProblems({ items: [{ why: 'The server job image can change under us.' }] }).some((p) => /Let's say/.test(p))).toBe(true);
  });

  it('holds a manager who proved the cause to a card with the cause, its proof in numbers, and a short face (LAN-380)', () => {
    const card = { problem: 'A reviewer on Android turns on Notifications on Me. The switch goes back to off.', known: 'Android refuses each phone, because our Android app has no Google push project. All 11 failures are on Android.', solution: 'Make the Google push project.' };
    expect(causeProblems({ verdict: 'unconfirmed' })).toEqual([]);
    expect(causeProblems({ verdict: 'decision' })[0]).toMatch(/^card: Missing/);
    expect(causeProblems({ verdict: 'review', card: { ...card, known: '' } })[0]).toMatch(/^card\.known: Missing/);
    expect(causeProblems({ verdict: 'fix', card: { ...card, known: 'Our Android app has no Google push project.' } })[0]).toMatch(/^card\.known: Gives no proof in numbers/);
    expect(causeProblems({ verdict: 'not_a_bug', card: { ...card, known: 'The switch does what it is meant to do.' } })).toEqual([]);
    expect(causeProblems({ verdict: 'decision', card })).toEqual([]);
    expect(causeProblems({ verdict: 'decision', card: { ...card, also: 'word '.repeat(CARD_FACE_WORDS) } })[0]).toMatch(/^card: The card shows \d+ words/);
  });

  it('lets a card say the cause is proven only with its proof, never from the verdict (LAN-322, 2026-12-15)', () => {
    const card = { problem: 'A translator leaves the web app behind another tab.', known: 'A hidden tab stands still. 26 of 263 slow syncs waited longer than the app lets a request wait.', solution: 'A developer sees the real time of a sync.' };
    // The verdict fix says the cause is proven: it needs the proof.
    expect(causeProblems({ verdict: 'fix', card })).toEqual(['card.causeProof: Missing. The verdict fix needs a proven cause: say what proves it, in numbers, or give the verdict review with a plan in next.']);
    expect(causeProblems({ verdict: 'fix', card: { ...card, causeProof: 'All 263 slow syncs had the tab hidden.' } })).toEqual([]);
    // Review and decision may go with a cause that is not proven yet: no proof, no claim.
    expect(causeProblems({ verdict: 'review', card })).toEqual([]);
    // A proof gives numbers, and a manager that says it did not prove the cause gives none.
    expect(causeProblems({ verdict: 'review', card: { ...card, causeProof: 'The records show it.' } })[0]).toMatch(/^card\.causeProof: Gives no numbers/);
    expect(causeProblems({ verdict: 'unconfirmed', card: { ...card, causeProof: 'All 263 slow syncs.' } })[0]).toMatch(/^card\.causeProof: Your verdict says that you did not prove the cause/);
    // A test that does less than the person did (LAN-378): never the verdict fix, and the card says proven or not proven, once.
    expect(causeProblems({ verdict: 'fix', card: { ...card, causeProof: 'All 2 records.', notProven: 'No test taps twice in the app.' } })[0]).toMatch(/^card\.notProven: The verdict fix needs a test/);
    const change = { ...card, solution: 'A translator who taps Start the study twice sees the study guide.' };
    expect(fileProblems({ verdict: 'review', card: { ...change, notProven: 'A test checks the rule for a second tap. No test taps twice in the app.' } }).filter((x) => /^card\.(proven|notProven)/.test(x))).toEqual([]);
    expect(fileProblems({ verdict: 'review', card: { ...change, proven: 'A test taps twice and fails without the fix.', notProven: 'No test runs on a phone.' } })).toContain('card.notProven: Write proven or notProven, not both. The card shows one of them.');
  });

  it('holds the fix line of a change to what changes for the people, never how it gets in (LAN-295, 2026-12-15)', () => {
    const card = { problem: 'An admin of the team sees a warning on the ops dashboard every day.', known: 'Since Dec 1, 121 upload runs stopped only at a YouTube limit.' };
    // LAN-295's line, as the issue manager wrote it: no person, and the line of LAN-385 says how it gets in.
    expect(fixWordsProblems('Count a stop at a YouTube limit as a full run. A failed upload still gives the warning.')[0]).toMatch(/^Names no person/);
    expect(fixWordsProblems('An admin sees old recordings go at once. A developer reads the change first.')).toEqual([
      'Says how the fix gets in (a merge, a review, a wait). The card says that beside it: say only what changes for the people.']);
    expect(fixWordsProblems('An admin sees the upload warning only when a tutorial video upload fails.')).toEqual([]);
    expect(fileProblems({ verdict: 'review', card: { ...card, solution: 'Count a stop at a YouTube limit as a full run.' } }).some((x) => x.startsWith('card.solution: Names no person'))).toBe(true);
    const proven = 'A new test runs a morning of uploads that stops at the daily limit. The test fails without the fix and passes with it.';
    expect(fileProblems({ verdict: 'review', card: { ...card, proven, solution: 'An admin sees the upload warning only when a video upload fails.' } }).filter((x) => x.startsWith('card.'))).toEqual([]);
    // How Claude knows the fix works is on every card with a change (LAN-378, 2026-12-15).
    expect(fileProblems({ verdict: 'fix', card: { ...card, solution: 'An admin sees the upload warning only when a video upload fails.' } })).toContain(
      'card.proven: Missing. Say how you know the fix works, in plain words: what your test does as the person did, and that it fails without the fix and passes with it, or what the two pictures show. When your test does less than the person did, write notProven in its place: what it proves and what it does not.');
    // A choice is not a change: its line names the choice.
    expect(fileProblems({ verdict: 'decision', why: 'An admin chooses: a larger plan, or fewer videos.', card: { ...card, solution: 'Choose a larger plan.' } }).filter((x) => x.startsWith('card.solution'))).toEqual([]);
  });

  it('lists a tutorial suggestion\'s words that break the standard, but not its part for the fix', () => {
    const review = { suggestions: [{ title: 'Say Done, not Save, in step 9', detail: 'A translator who watches the Record video hears Save in step 9. The button says Done.\nFor the fix: e2e/tutorials/record-a-passage.ts step 9 `say`.' },
      { title: 'Fix status-fr.json', detail: 'It is drawn by film.ts.' }] };
    const p = wordProblems(review);
    expect(p.every((x) => x.startsWith('suggestions[1]'))).toBe(true);
    expect(p.some((x) => /title: Names a file \("status-fr\.json"\)/.test(x))).toBe(true);
  });

  it('asks a tutorial suggestion\'s detail to start from the person who watches the video', () => {
    const p = wordProblems({ suggestions: [{ title: 'Say Done, not Save, in step 9', detail: 'Step 9 says Save. The button says Done.\nFor the fix: step 9.' }] });
    expect(p.some((x) => /^suggestions\[0\]\.detail .*Names no person/.test(x))).toBe(true);
  });
});

// Caleb Koster, 2026-12-14, on LAN-448: "It all comes back to the people and their data. Every issue must be tied
// to this." The research card he could not read, word for word.
const LAN_448 = {
  tag: 'job-base-image-node-tag-not-digest', decision: 'recommend',
  title: 'The server job image starts from a Node image tag that its publisher can change',
  why: 'If the tag points to bad code, the next merge to main runs that code next to the database key. That key can read and change all translation work. A digest pin stops a changed tag from reaching the job.',
  ask: { why: 'A digest pin changes the deploy image and its version test. It also holds back Debian patches until someone moves the pin.',
    choices: [{ label: 'Pin the Node image to its digest', then: 'The fix team adds the digest to the FROM line, lets the toolchain test accept it, and checks that Dependabot moves the digest.' },
      { label: 'Keep the tag', then: 'The team watches the Node image and says if its tag changes in a way it should not.' }] }
};

describe('every card starts from the people and their data', () => {
  it('rejects the LAN-448 card: no person, no case, developer words', () => {
    const p = researchItemProblems(LAN_448);
    expect(p.some((x) => x.startsWith('job-base-image-node-tag-not-digest.title: Names no person'))).toBe(true);
    expect(p.some((x) => /\.why: Does not start with "Let's say"/.test(x))).toBe(true);
    expect(p.some((x) => /\.why: Names no person in its first sentence/.test(x))).toBe(true);
    expect(p.some((x) => /ask\.choices\[0\]\.then: Uses "digest"/.test(x))).toBe(true);
  });

  it('lets through a card that starts from a role and what that person does or owns', () => {
    expect(researchItemProblems({
      ...LAN_448,
      title: 'A stranger could read and change every team\'s translation work',
      why: 'Let\'s say a person who wants to do harm changes the Node system that our server jobs start from. Each day translators record and review passages, and the server jobs keep that work. At the next merge, the server jobs run that person\'s code with the database key.',
      ask: { why: 'A fixed version keeps out a changed copy of Node. Someone must then move the version for each Node security fix.',
        choices: [{ label: 'Fix the Node version', then: 'The server jobs run only the copy of Node that the team checked.' }, { label: 'Keep the version name only', then: 'The server jobs take each new copy of Node at the next merge.' }] }
    })).toEqual([]);
  });

  it('keeps the face short: a title of 12 words, and a first sentence of 20 that says the point (Caleb Koster, 2026-12-16)', () => {
    // LAN-295's card, word for word: its title and its first lines.
    const lan295 = { verdict: 'review', card: { title: 'Ops dashboard warns each day that the YouTube upload job did part of its work',
      problem: 'The team\'s admins see a warning on the ops dashboard every day: the YouTube upload job did only part of its work. The admins expected the warning only when an upload fails.',
      known: 'The job counted each stop at YouTube\'s daily limit as work left undone. From Dec 8 to Dec 15, all 74 runs got the warning, and no upload failed.',
      solution: 'The team\'s admins see the warning only when an upload or a step of the job fails.', proven: 'A test runs the job as YouTube stops it.' } };
    const p = fileProblems(lan295);
    expect(p).toContain('card.title: Has 15 words. Use 12 or fewer here; put the rest under Details.');
    expect(p.some((x) => /^card\.problem: The first sentence has 22 words/.test(x))).toBe(true);
    expect(p.some((x) => /^card\.(known|solution): The first sentence/.test(x))).toBe(false);
    const mended = { ...lan295, card: { ...lan295.card, title: 'Admins see a false daily warning about YouTube uploads',
      problem: 'The team\'s admins see a daily warning that the YouTube upload job did only part of its work. No upload failed.' } };
    expect(fileProblems(mended).filter((x) => /title|first sentence/i.test(x))).toEqual([]);
    expect(firstSentenceProblems('Too short.')[0]).toMatch(/has 2 words/);
    expect(FACE_LIMITS).toEqual({ first: 20, title: 12, line: 25, soFar: 45, face: 110 });
  });

  it('needs a role, not "a person", in the first sentence, and the work by the second', () => {
    expect(peopleProblems('A person opens the app. Nothing shows.')[0]).toMatch(/Names no person/);
    expect(peopleProblems('An admin opens the ops dashboard. The Research page stays empty.')).toEqual([]);
    expect(peopleProblems('A reviewer waits. Nothing happens.')[0]).toMatch(/does or owns/);
    expect(peopleProblems('A translator records 30 verses offline.', { letsSay: true })[0]).toMatch(/Let's say/);
    expect(peopleProblems('Let\'s say a translator records 30 verses offline.', { letsSay: true })).toEqual([]);
    expect(titlePeopleProblems('Reference audio will not download in the web app')).toEqual([]);
    expect(titlePeopleProblems('The server job image starts from a tag')).toHaveLength(1);
  });

  it('checks only the words of a rejected item: its why says why it does not touch us', () => {
    expect(researchItemProblems({ tag: 'x', decision: 'reject', title: 'Translators never reach this code', why: 'The app never runs this code on a phone.' })).toEqual([]);
  });
});

describe('a reply in Talk with Claude and the words beside its button (LAN-539, 2026-12-22)', () => {
  const answer = 'No. I could not make the test fail again, so the cause is still unknown.\n\nOn December 18, a nightly test tapped the close button on the recording screen, and the screen stayed open. Today I ran the test 11 times, and the screen closed each time.\n\nYou do not need to do anything.';
  const offer = 'Close the draft fix, pull request 1342, because its reason is wrong. Nothing changes for translators, and the cause of the failed test stays unknown.';

  it('lets a reply that stands alone through, with commands and code marks', () => {
    expect(chatProblems(answer, offer)).toEqual([]);
    expect(chatProblems('I cannot find the account from here.\n\n1. Run this command.\n```\nnpm run diag -- --hosted timeline\n```\n2. Read the `profile_id` in the first line.')).toEqual([]);
    expect(chatProblems('', null)).toEqual([]);
  });

  it('refuses the offer that Caleb could not read, and a bare yes or no', () => {
    const p = chatProblems(answer, 'Put back main\'s steps in the microphone test, so that the test keeps no wait that was made for the wrong reason.');
    for (const w of [/^offer: Says "main's"/, /^offer: Says only what Claude does/, /^offer: Names no person/]) expect(p.some((x) => w.test(x))).toBe(true);
    expect(chatProblems('No.')).toEqual(['answer: Has no subject. Say in a whole sentence what the yes or no is about.']);
    expect(chatProblems('No. The pull request is in main since Monday, and the main cause of main effects stays.')).toEqual([]);
  });

  it('is part of the check of fix.json, once', () => {
    const p = fileProblems({ verdict: 'unconfirmed', answer: 'No. On main the uploadBlob() call fails.', offer });
    expect(p.filter((x) => /^answer: /.test(x)).length).toBe(new Set(p.filter((x) => /^answer: /.test(x))).size);
    expect(p.some((x) => /^answer: Says "On main"/.test(x))).toBe(true);
  });
});

describe('a long answer to an admin\'s question (Ask Claude)', () => {
  const good = [
    'Each upload of a recording costs 2 class A operations, so 1,000 uploads cost less than 1 cent.',
    'A translator who records 200 verses a day adds 400 operations. Admins of a large organization see the same rate.',
    '```\nnpm run prod:read -- "select count(*) from a_table_with_a_very_long_name where something is true and other things"\n```',
    '| Month | Operations |\n|---|---|\n| November | 1,200,000 |'
  ].join('\n\n');

  it('lets a long answer with code, a table and steps through when its prose keeps the standard', () => {
    expect(answerProblems(good)).toEqual([]);
    expect(fileProblems([{ id: 'a', answer: good, web: null }])).toEqual([]);
    expect(isAnswersFile([{ id: 'a', answer: good }])).toBe(true);
    expect(isAnswersFile({ verdict: 'fix', answer: 'x' })).toBe(false);
  });

  it('asks for the result in card words, the people and their work, and short sentences', () => {
    const p = answerProblems('It costs little.\n\nThe number of operations grows.\n\n' + Array(30).fill('word').join(' ') + '.');
    expect(p.some((x) => /^The first paragraph: Starts with "It"/.test(x))).toBe(true);
    expect(p.some((x) => /Names no person in its first two paragraphs/.test(x))).toBe(true);
    expect(p.some((x) => /Names no daily work/.test(x))).toBe(true);
    expect(p.some((x) => /A sentence has 30 words/.test(x))).toBe(true);
  });

  it('checks the problem an answer sends to the fix team', () => {
    expect(foundFixProblems({ title: 'Translators wait twice as long for uploads', problem: 'A translator uploads recordings on a slow network. Each upload repeats once.' })).toEqual([]);
    expect(foundFixProblems({ title: 'Fix uploadBlob()', problem: 'The code sends twice.' }).length).toBeGreaterThan(1);
    expect(fileProblems([{ id: 'a', answer: good, fix: { title: '', problem: '' } }])).toEqual(['[0].fix.title: Missing.', '[0].fix.problem: Missing.']);
  });
});

// Caleb Koster, 2026-12-21, on the LAN-295 card: "Is it saying that this is the reason why all of the nightly films are
// failing each night, or one in particular? ... the card doesn't explain the connection between that and films
// failing." (docs/card-words.md "A new reader follows the chain")
describe('the face of a card is one chain from cause to effect', () => {
  const before = {
    verdict: 'fix',
    card: {
      problem: 'LangQuest\'s own admins see the nightly test that films the tutorial videos fail on the ops dashboard since Dec 18. The test drives the web app.',
      known: 'On Dec 18 a passage\'s page dropped the words "Then ask for the peer check" and numbered its review checks. The test\'s scripts stop.',
      causeProof: 'The Dec 20 run logs show these 3 films failing in 15 languages, and 1 in English.',
      solution: 'Translators who tap Watch how in the phone or web app get new films of three videos.',
      proven: 'A new test finds a numbered check in 4 app languages: it fails without the fix and passes with it.'
    }
  };
  const after = {
    ...before,
    card: {
      ...before.card,
      problem: 'Translators who tap Watch how still see old films of 3 videos, which show the passage page before Dec 18. Since then the nightly test that films the videos stops in these 3.',
      known: 'The test that films a video finds each step by its words on screen, so the passage page\'s new words stop it. Record a passage looks for "Then ask for the peer check".',
      solution: 'Translators who tap Watch how get new films of the 3 videos, with the numbered checks.'
    }
  };

  it('rejects the LAN-295 card of 2026-12-21: a change with no link, and a fix for people the card never named', () => {
    expect(chainProblems(before)).toEqual([
      expect.stringMatching(/^card\.known: The first sentence says what changed, but not what that change did/),
      expect.stringMatching(/^card\.solution: Names translators, but the first sentence of card\.problem does not/)
    ]);
    // "dropped the words" is a figure of speech: the page did not drop anything.
    expect(cardWordProblems(before.card.known).join(' ')).toContain('figure of speech ("dropped the words")');
    expect(fileProblems(before).filter((p) => /figure of speech|what that change did|Names translators/.test(p))).toHaveLength(3);
  });

  it('lets through the same card written as one chain', () => {
    expect(chainProblems(after)).toEqual([]);
    expect(fileProblems(after).filter((p) => /figure of speech|what that change did|Names translators/.test(p))).toEqual([]);
  });

  it('asks for the link only for a proven cause, and the same people only for a fix', () => {
    expect(chainProblems({ ...before, card: { ...before.card, causeProof: '' } }).some((p) => p.startsWith('card.known'))).toBe(false);
    expect(chainProblems({ ...before, verdict: 'not_a_bug' }).some((p) => p.startsWith('card.known'))).toBe(false);
    expect(chainProblems({ ...before, verdict: 'unconfirmed' }).some((p) => p.startsWith('card.solution'))).toBe(false);
    expect(chainProblems({ verdict: 'fix' })).toEqual([]);
  });
});

describe('the words under the two pictures', () => {
  const base = { verdict: 'review', card: { problem: 'Translators who watch the video see a page the app no longer shows.', solution: 'Translators see the page of the app in the video.' } };
  it('asks for both or neither', () => {
    expect(chainProblems({ ...base, card: { ...base.card, beforeSays: 'What translators see in the video now.' } })).toEqual([
      'card.afterSays: Missing. Write the words under both pictures or under neither: "What translators see in the video now." and "What the app shows since Dec 18."']);
    expect(chainProblems({ ...base, card: { ...base.card, beforeSays: 'What translators see in the video now.', afterSays: 'What the app shows since Dec 18.' } })).toEqual([]);
  });
  it('asks whose screen each picture is', () => {
    expect(chainProblems({ ...base, card: { ...base.card, beforeSays: 'Before the change.', afterSays: 'What the app shows since Dec 18.' } })).toEqual([
      'card.beforeSays: Say whose screen the picture is: what a person sees now, or what the app or video shows.']);
  });
});
