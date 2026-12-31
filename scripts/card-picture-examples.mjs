// Good pictures for issue cards, which the prompt of the job that draws shows to Claude (scripts/card-pictures.mjs).
// They come from the page of 24 fixes that Caleb Koster liked on 2026-12-31. The test holds each one to every rule of
// scripts/card-picture.mjs, and together they use every piece. `card`: the words the picture was drawn from, short.
const row = (text, more = {}) => ({ kind: 'row', text, ...more });
const note = (text, look) => ({ kind: 'note', text, ...(look ? { look } : {}) });
const button = (text, look) => ({ kind: 'button', text, ...(look ? { look } : {}) });
const piece = (kind) => (text, parts = [], mark) => ({ kind, text, ...(parts.length ? { parts } : {}), ...(mark ? { mark } : {}) });
const phone = piece('phone'), computer = piece('computer'), box = piece('box'), person = piece('person');
const arrow = (text, look) => ({ kind: 'arrow', ...(text ? { text } : {}), ...(look ? { look } : {}) });
const speech = (text) => ({ kind: 'speech', text });
const sound = { kind: 'sound' }, film = { kind: 'film' };
const bar = (full, look) => ({ kind: 'bar', full, ...(look ? { look } : {}) });

export const EXAMPLES = [
  { card: 'A translator cannot close a review link that went to the wrong people. A link plays the recording for up to 90 days. Fix: a list of open links with a Close link button.',
    picture: { say: 'Let’s say a translator sends a review link to the wrong group.',
      now: { scene: [phone('Someone without the app', [row('Link ready'), button('Share link')]), arrow('sent'), person('The wrong people', [sound], 'no')], caption: 'The wrong people can play the recording for up to 90 days. The translator cannot close the link.' },
      fix: { scene: [phone('Open links', [row('Link 1'), button('Close link', 'on')]), arrow('closed', 'cut'), person('The wrong people')], caption: 'The translator taps “Close link”, and the link stops.' } } },
  { card: 'A partner’s program asks for the passages of one language. The server reads the passages of every language and gives up; 37 requests failed on December 27. Fix: the server reads only that language.',
    picture: { say: 'Let’s say a partner’s program asks for the passages of one language.',
      now: { scene: [box('Partner'), arrow('asks'), box('LangQuest server', [{ kind: 'lines' }], 'no')], caption: 'The server searches every language and gives up. The partner gets no list.' },
      fix: { scene: [box('Partner', [], 'ok'), arrow('list', 'back'), box('LangQuest server', [{ kind: 'lines', look: 'one' }])], caption: 'The server opens only that language. The partner gets the list.' } } },
  { card: 'When the Bible Brain service has a short fault, the phone deletes the Bible audio a translator downloaded, and the translator must download it again. Fix: the phone keeps the audio.',
    picture: { say: 'Let’s say a translator has Bible audio on the phone, and the Bible Brain service has a short fault.',
      now: { scene: [box('Bible Brain', [note('no answer', 'bad')]), arrow(), phone('Bible audio', [row('Audio deleted', { look: 'gone' })])], caption: 'The phone deletes the audio. The translator must download it again.' },
      fix: { scene: [box('Bible Brain', [note('no answer', 'bad')]), arrow(), phone('Bible audio', [sound, row('On this phone', { mark: 'ok' })])], caption: 'The phone keeps the audio.' } } },
  { card: 'A translator on an Android phone with many Bibles cannot save an unfinished note: the Bibles fill the small part of the phone’s storage. Fix: the app keeps the Bibles in the large part.',
    picture: { say: 'Let’s say a translator with an Android phone downloads many Bibles.',
      now: { scene: [phone('Phone storage', [note('Small part'), bar(100, 'bad'), note('Large part'), bar(12)]), arrow(), box('Unfinished note', [note('not saved', 'bad')], 'no')], caption: 'The Bibles fill the small part of the storage. The note has no room.' },
      fix: { scene: [phone('Phone storage', [note('Small part'), bar(10), note('Large part'), bar(40)]), arrow(), box('Unfinished note', [note('saved')], 'ok')], caption: 'The Bibles are in the large part. The translator’s note has room.' } } },
  { card: 'Sync says “All uploaded” while a recording in another language is still only on the phone. Fix: Sync counts every language.',
    picture: { say: 'Let’s say a translator works in two languages, and one recording did not upload.',
      now: { scene: [phone('Language A', [sound, note('only on this phone', 'bad')]), arrow(), phone('Sync', [row('All uploaded', { mark: 'ok' })])], caption: 'Sync says “All uploaded”. The translator does not know that one recording is only on the phone.' },
      fix: { scene: [phone('Language A', [sound, note('only on this phone')]), arrow(), phone('Sync', [row('Language A', { small: 'a recording waits', look: 'warn' })])], caption: 'Sync says that a recording still waits.' } } },
  { card: 'A reviewer who approves a passage in the browser and closes the tab at once can lose the approval. Fix: the browser asks before the tab closes.',
    picture: { say: 'Let’s say a reviewer approves a passage in the browser and closes the tab at once.',
      now: { scene: [computer('Mark 1', [button('Approve', 'on')]), arrow('tab closes'), box('The team', [note('no approval', 'bad')], 'no')], caption: 'The team never gets the approval, and nobody knows.' },
      fix: { scene: [computer('Mark 1', [{ kind: 'question', text: 'Leave site?', small: 'Changes may not be saved.' }]), arrow('reviewer stays'), box('The team', [note('approval')], 'ok')], caption: 'The browser asks first. The reviewer stays, and the team gets the approval.' } } },
  { card: 'A stranger with a free account can send very large requests to the invite service and stop it, so that admins cannot invite people. Fix: the service refuses large requests.',
    picture: { say: 'Let’s say a stranger with a free account sends very large requests to the service for invites.',
      now: { scene: [person('Stranger'), arrow('very large', 'heavy'), box('Invites', [bar(100, 'bad')], 'no')], caption: 'The service can stop. Then admins cannot invite people.' },
      fix: { scene: [person('Stranger'), arrow('refused', 'cut'), box('Invites', [bar(8)], 'ok')], caption: 'The service refuses the large requests. Admins can still invite people.' } } },
  { card: 'A blind reviewer cannot play a key word: the phone’s screen reader skips the play button inside the row. Fix: the play button gets its own place under the word.',
    picture: { say: 'Let’s say a blind reviewer uses a phone that reads the screen aloud.',
      now: { scene: [phone('Key words', [row('robe', { look: 'focus' }), sound]), arrow('says'), speech('robe, button')], caption: 'The phone skips the play button. The reviewer cannot hear the word.' },
      fix: { scene: [phone('Key words', [row('robe'), row('Play', { look: 'focus' })]), arrow('says'), speech('Play your word for robe, button')], caption: 'The phone finds the play button, and the reviewer hears the word.' } } },
  { card: 'An admin makes an invite code and changes the role quickly. The screen can show the old role on a code that makes a person an admin. Fix: the screen shows the code only with its own role.',
    picture: { say: 'Let’s say an admin makes an invite code and quickly changes the role on the screen.',
      now: { scene: [phone('Invite', [row('Translator', { look: 'bad' }), { kind: 'code', text: 'AB12' }]), arrow('really is'), box('Admin', [], 'no')], caption: 'The screen can say “Translator” on a code that makes a person an admin.' },
      fix: { scene: [phone('Invite', [row('Admin'), { kind: 'code', text: 'AB12' }]), arrow('is'), box('Admin', [], 'ok')], caption: 'The screen shows each code with its true role.' } } },
  { card: 'When the phone gets full while a translator speaks, the recording goes on and the parts are lost. Fix: the recorder stops, says why, and keeps the parts.',
    picture: { say: 'Let’s say the phone gets full while a translator records a passage.',
      now: { scene: [phone('Recording', [{ kind: 'mic' }, note('phone is full', 'bad')]), arrow(), phone('Passage', [row('parts lost', { look: 'bad' })])], caption: 'The recorder goes on. The translator loses the parts that are already said.' },
      fix: { scene: [phone('Recording', [{ kind: 'mic', look: 'off' }, note('No room on this phone', 'bad')]), arrow(), phone('Passage', [sound, sound])], caption: 'The recorder stops and says why. The translator keeps the parts.' } } },
  { card: 'When the connection breaks once while a new tutorial film goes to the dashboard, the film waits up to 34 minutes for the next run. Fix: the job tries again at once.',
    picture: { say: 'Let’s say a developer makes a new tutorial film, and the connection breaks one time.',
      now: { scene: [box('New film', [film]), arrow('up to 34 minutes', 'slow'), computer('Dashboard', [row('film waits', { look: 'warn' })])], caption: 'The team waits up to 34 minutes for the film.' },
      fix: { scene: [box('New film', [film]), arrow('tries again'), computer('Dashboard', [film])], caption: 'The film goes to the dashboard at once.' } } },
  { card: 'A coordinator removes an outside app, and the database fails at that moment. The app looks removed, but its review links still play recordings. Fix: the coordinator sees an error and can try again.',
    picture: { say: 'Let’s say a coordinator removes an outside app, and the server has a fault at that moment.',
      now: { scene: [phone('Connected apps', [row('App removed', { look: 'gone' })]), arrow('but'), box('Its review links', [row('still open', { look: 'bad' }), row('still open', { look: 'bad' })])], caption: 'The app looks removed. Its links still play recordings.' },
      fix: { scene: [phone('Connected apps', [row('Could not remove', { look: 'warn' }), button('Remove', 'red')]), arrow('tries again'), box('Its review links', [row('closed', { look: 'gone' }), row('closed', { look: 'gone' })], 'ok')], caption: 'The coordinator sees the error and removes the app again. Then every link closes.' } } }
];
