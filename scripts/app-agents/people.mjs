// The people of group 1 (docs/app-agents.md, "New people"), what each one wants, and which of them try what in a
// week. Pure: no session, no phone. A person and a wish are written as a real person says them, and never in the app's
// words: an agent that is told "tap My Work" shows nothing (scripts/appAgentsPeople.test.ts holds this).

/**
 * `locale` is the language the phone speaks. `size` and `reads` are the phone tool's (e2e/agents/README.md): what the
 * screen holds, and how much of its words this person gets. `can` is the kind of work that the person fits.
 */
export const PEOPLE = {
  neema: { name: 'Neema', who: 'Neema, a farmer who reads only Swahili', locale: 'sw', size: 'phone', reads: 'all', can: ['speak', 'begin', 'foreign'],
    life: 'You are Neema, 34, a farmer. You read Swahili well and no other language: an English word is only letters to you. Your phone is two years old. You send voice messages to your sisters, take photos, and pay with your phone. You have used no other app for work.' },
  moussa: { name: 'Moussa', who: 'Moussa, a herder who reads almost no words', locale: 'ha', size: 'phone', reads: 'none', can: ['speak'],
    life: 'You are Moussa, 46, a herder and a well-known storyteller. You never went to school. You know numbers, and you know your own name when you see it. You know a phone by its pictures: the green telephone, the triangle that plays, the microphone, the arrow that goes back, the bin.' },
  rosa: { name: 'Rosa', who: 'Rosa, 71, who taps slowly and fears to break things', locale: 'es', size: 'phone', reads: 'all', can: ['speak', 'listen', 'foreign'],
    life: 'You are Rosa, 71, a grandmother. You read Spanish, slowly, and you read everything on the screen before you touch it. You fear that a wrong touch deletes the work of others. When a question comes up that you do not understand, you choose the answer that changes nothing. You never touch a thing only to see what it does.' },
  kiran: { name: 'Kiran', who: 'Kiran, 16, fast, who reads no long text', locale: 'ne', size: 'phone', reads: 'little', can: ['speak', 'begin', 'listen'],
    life: 'You are Kiran, 16. You use your phone all day: short films, games, chat. You touch the biggest or brightest thing first and read only big words. You never read a sentence of more than five words. When a screen does nothing for you, you go back at once and try the next thing.' },
  miriam: { name: 'Miriam', who: 'Miriam, who leads a team from her laptop', locale: 'en', size: 'wide', reads: 'all', can: ['lead'],
    life: 'You are Miriam, 41. You lead a small team from a laptop, between many other tasks. You know email, spreadsheets and video calls well. You look for a list of your people and a list of their work, as in a spreadsheet. You have ten minutes.' },
  jean: { name: 'Jean', who: 'Jean, a pastor who listens to the work in French', locale: 'fr', size: 'phone', reads: 'all', can: ['listen', 'lead'],
    life: 'You are Jean, 58, a pastor. You read French, and you know the Bible very well. You use your phone for calls, messages and a radio app. Your eyes are not good: you miss small or pale words. You are polite, and you want to say to a speaker exactly what to do better.' },
  siti: { name: 'Siti', who: 'Siti, who has a small old phone', locale: 'id', size: 'small', reads: 'all', can: ['speak', 'listen', 'foreign'],
    life: 'You are Siti, 29, a teacher. You read Indonesian. Your phone is small and old, and half of what others see on one screen is lower down on yours. You forget that a screen can go on below its end, unless something shows it.' },
  layla: { name: 'Layla', who: 'Layla, who reads from right to left', locale: 'ar', size: 'phone', reads: 'all', can: ['speak', 'listen'],
    life: 'You are Layla, 37, a nurse. You read Arabic, from right to left. You know that "back" points to the right and "go on" points to the left. You use chat apps and a calendar in Arabic every day.' },
  ana: { name: 'Ana', who: 'Ana, for whom English is the third language', locale: 'en', size: 'phone', reads: 'little', can: ['speak', 'begin', 'lead'],
    life: 'You are Ana, 25, a shop worker. English is your third language: you know common words (home, name, yes, no, start, stop, new, send, friend), and not one word of an office, a school or a church book. A word you do not know is a guess from the picture beside it.' }
};

/**
 * The words that would show the way: what the app calls its own screens, buttons and steps. No wish may hold one, and the
 * planner of a team's story (full-team-planner.mjs) is told to say it as people do.
 */
export const APP_WORDS = ['my work', 'map', 'inbox', 'reports', 'manage', 'study', 'publish', 'sync', 'draft', 'version', 'workspace', 'members', 'passage', 'record',
  'recording', 'review', 'reviewer', 'feedback', 'peer', 'back translation', 'invite', 'translate', 'translator', 'needs changes', 'looks good', 'offline', 'upload', 'download',
  'scan', 'paste', 'link', 'settings', 'progress', 'request', 'assign', 'part 1', 'key words', 'tap', 'button', 'tab', 'menu', 'screen'];

const versionsBy = (facts, key, name) => (facts.passages[key]?.versions ?? []).filter((v) => v.by === name);
const asksOf = (facts, key, what) => (facts.passages[key]?.asks ?? []).filter((a) => a.what === what);

/** The names of the made-up team, for the fixture's world (WorldNames). None is a real person, team or language. */
export const NAMES = {
  org: 'Stories for the Hills', org2: 'River Stories', languages: { A: 'Kisiri', B: 'Velani', C: 'Orunto' },
  people: { ADMIN: 'Grace', COORD: 'Daniel', LADMIN: 'Priya', TRANS: 'Amina', REV: 'Samuel', TREV: 'Ruth', VIEW: 'Tomas', KEPT: 'Esther', NOORG: 'Peter', OWNER2: 'Olive' }
};

/**
 * What a person wants. `start` is who the phone belongs to in the fixture's world, and `fits` the kind of person.
 * `say(world)` is the wish in that person's words. `true` reads the server (people-facts.mjs) and says whether it came
 * true: null when the server cannot know (they only listened or looked). `known` is the fewest steps we know, from a
 * walk on the fixture's world that reached the wish, and null until there is one. `features` are what the way needs (people-features.mjs).
 */
export const GOALS = {
  'say-story': { fits: 'speak', features: ['record-passage'], start: { account: 'TRANS', language: 'A' }, known: 8,
    say: (w) => `${w.accounts.COORD.name} from your team wants a story in your language: the fig tree that has no fruit, Luke chapter 13, verses 1 to 9. Say it aloud in your language, and leave it so that the team has it.`,
    true: (f, w) => versionsBy(f, 'P-NEW', w.accounts.TRANS.name).length > 0 },
  'hear-first': { fits: 'speak', features: ['hear-the-bible', 'study-first'], start: { account: 'TRANS', language: 'A' }, known: null,
    say: () => 'Soon you will say the story of Luke chapter 13, verses 1 to 9, in your language. You do not know the story by heart. Before you say anything, hear somebody read it to you, all of it.',
    true: null },
  'finish-yesterday': { fits: 'speak', features: ['record-passage'], start: { account: 'TRANS', language: 'A' }, known: null,
    say: () => 'Yesterday you began to say a story from Luke chapter 14, the first verses, and then your phone rang. You said the first two bits. Find where you left off, say the rest, and give it to the team.',
    true: (f, w) => versionsBy(f, 'P-DRAFT', w.accounts.TRANS.name).length > 0 },
  'what-did-she-want': { fits: 'speak', features: ['answer-feedback'], start: { account: 'TRANS', language: 'A' }, known: null,
    say: (w) => `${w.accounts.REV.name} heard a story that you told, from Luke, and wants something in it to be different. Find out what, and do what ${w.accounts.REV.name.split(' ')[0]} wants.`,
    true: (f, w) => versionsBy(f, 'P-NEEDS', w.accounts.TRANS.name).length > 1 },
  'before-home': { fits: 'speak', features: ['is-it-sent'], start: { account: 'TRANS', language: 'A' }, known: null,
    say: () => 'You are about to go home, and your brother takes this phone for a week. Be sure that all you said until today is with the team, and not only in this phone. Stop when you are sure.',
    true: null },
  'join-friend': { fits: 'begin', features: ['come-in-by-message'], start: 'new', message: 'Come and help us with the stories!', known: null,
    say: (w) => `Your friend ${w.accounts.COORD.name} asks you to help with stories in your language, and sent you a message for that. Join your friend's team, until you see something that you can do for them.`,
    true: (f, w, before) => f.members.length > before.members.length },
  'begin-alone': { fits: 'begin', features: ['new-language'], start: 'new', known: null,
    say: () => 'Nobody asked you to come. The people of your village want the stories of Mark in their own language, Kisiri, and you want to begin. Make a place for this work, until you could say the first story.',
    true: null },
  'tell-what-is-wrong': { fits: 'listen', features: ['check-says-change'], start: { account: 'REV', language: 'A' }, known: null,
    say: (w) => `${w.accounts.TRANS.name} said the story of the son who came home, Luke chapter 15, verses 11 to 32, and wants to know what you think. Listen to it. The start is too fast. Let ${w.accounts.TRANS.name.split(' ')[0]} know, so that it can be said again.`,
    true: (f, w) => f.passages['P-SUBMITTED'].reviews.some((r) => r.says === 'needs_changes' && r.by === w.accounts.REV.name) },
  'say-it-is-good': { fits: 'listen', features: ['check-says-good'], start: { account: 'TREV', language: 'A' }, known: null,
    say: (w) => `The team waits for somebody to hear the story of Luke chapter 16, verses 1 to 15, that ${w.accounts.TRANS.name} told. Find it, listen to it, and let the team know that you are happy with it.`,
    true: (f, w) => f.passages['P-ASIDE'].reviews.some((r) => r.says === 'looks_good' && r.by === w.accounts.TREV.name) },
  'how-far': { fits: 'lead', features: ['reports'], start: { account: 'COORD', language: 'A' }, known: null,
    say: () => 'Someone who gives money for this work calls you in ten minutes, and asks how far your team is with the book of Luke: how many stories are told, and how many are finished with everything. Find the two numbers.',
    true: null },
  'bring-neighbour': { fits: 'lead', features: ['bring-one-person'], start: { account: 'COORD', language: 'A' }, known: null,
    say: () => 'Your neighbour Esther speaks the language very well and wants to tell stories for your team. She sits beside you with her own phone, with this app on it. Do what is needed so that she can come in to your team.',
    true: null },
  'give-work': { fits: 'lead', features: ['ask-one-person'], start: { account: 'COORD', language: 'A' }, known: null,
    say: (w) => `Nobody tells the story of Luke chapter 12, verses 35 to 48, yet. ${w.accounts.TREV.name} has time this week. Let ${w.accounts.TREV.name.split(' ')[0]} know, here in this app, that you hope for this story.`,
    true: (f, w) => asksOf(f, 'P-S', 'record').some((a) => a.to === w.accounts.TREV.name) },
  'our-word': { fits: 'speak', features: ['key-word-ours'], start: { account: 'TRANS', language: 'A' }, known: null,
    say: () => 'Before anybody tells the story of Luke chapter 13, verses 1 to 9, your team wants to agree on hard words. The word is "repent". Find where the team keeps such words for this story, and leave how your language says it, with your voice.',
    true: null },
  'phone-speaks-english': { fits: 'foreign', features: ['app-language'], start: { account: 'TRANS', language: 'A' }, locale: 'en', known: null,
    say: () => 'Somebody gave you this phone. The app on it speaks English, and you do not understand it. Make it speak your own language.',
    true: null },
  'market-day': { fits: 'listen', features: ['check-happened-before', 'who-listens'], start: { account: 'REV', language: 'A' }, known: 9,
    say: () => 'Yesterday was market day. You played the story of Luke chapter 14, verses 25 to 35, to twelve people under the big tree, from another phone. They understood it well and liked it. The team should know that this happened, and what the people said. Put it down for them.',
    true: (f) => f.passages['P-BT'].reviews.some((r) => r.kind === 'community') },
  'elder-far-away': { fits: 'lead', features: ['ask-by-link'], start: { account: 'COORD', language: 'A' }, known: 9,
    say: (w) => `An old man in another village knows the language better than anybody. He has a phone for messages, and he will never put another app on it. You want him to hear the story of Luke chapter 15, verses 11 to 32, that ${w.accounts.TRANS.name} told, and to say what he thinks. Do what is needed. His name is Musa, and his number is 555 0100.`,
    true: (f) => (f.passages['P-SUBMITTED'].links ?? []).length > 0 },
  'hand-over': { fits: 'lead', features: ['change-role'], start: { account: 'ADMIN', language: 'A' }, known: null,
    say: (w) => `You go away for a year. ${w.accounts.COORD.name} already helps you to lead, and now takes over everything: whatever you may do here, ${w.accounts.COORD.name} must be able to do too. Do that, and stay in the team yourself.`,
    true: (f, w) => f.members.some((m) => m.name === w.accounts.COORD.name && m.role === 'Organization Admin') },
  'friend-new-phone': { fits: 'lead', features: ['help-sign-in'], start: { account: 'COORD', language: 'A' }, known: null,
    say: (w) => `${w.accounts.KEPT.name} from your team lost her phone in the river, and has a new one now, with this app on it. She never had an email address. She sits beside you. Do what is needed so that she can go on with her own work on the new phone.`,
    true: null },
  'neighbours-too': { fits: 'lead', features: ['new-language'], start: { account: 'COORD', language: 'A' }, known: null,
    say: () => 'The people across the river speak Tolari, which is another language. They want the four Gospels too, with your team\'s help. Make a place for their work beside yours, until someone could begin.',
    true: (f, w, before) => f.languages.length > before.languages.length }
};

/** Goals a week, and people for each: two people with the same wish show whether it is the app or the person. */
export const GOALS_A_WEEK = 5;
export const PEOPLE_A_GOAL = 2;

/** The ISO week of a date, as one number that goes up by 1 each Monday (UTC), for the rotation. */
export function weekNumber(date = new Date()) {
  const monday = Date.UTC(1970, 0, 5);
  return Math.floor((date.getTime() - monday) / (7 * 86_400_000));
}

/**
 * This week's sessions: GOALS_A_WEEK goals, the next ones in the list each week, each with PEOPLE_A_GOAL people who fit
 * it, the next ones too. The same week always gives the same mix. Nobody has the same wish twice, and the person with
 * the fewest wishes so far comes first, so that a week meets many kinds of people.
 */
export function mixOf(week, { goals = GOALS, people = PEOPLE, goalsAWeek = GOALS_A_WEEK, each = PEOPLE_A_GOAL } = {}) {
  const ids = Object.keys(goals), count = {};
  // Neighbours in the list want the same kind of thing, so a week takes them some places apart, and still meets each one
  // in its turn: the stride and the list's length have no common divisor.
  const common = (a, b) => (b ? common(b, a % b) : a);
  let stride = 7;
  while (common(stride, ids.length) !== 1) stride += 1;
  const chosen = Array.from({ length: Math.min(goalsAWeek, ids.length) }, (_, i) => ids[((week * goalsAWeek + i) * stride) % ids.length]);
  return chosen.flatMap((goal, g) => {
    const fit = Object.keys(people).filter((p) => people[p].can.includes(goals[goal].fits));
    const turn = (p) => (fit.indexOf(p) - ((week + g) % fit.length) + fit.length) % fit.length;
    return [...fit].sort((a, b) => (count[a] ?? 0) - (count[b] ?? 0) || turn(a) - turn(b)).slice(0, each).map((person) => {
      count[person] = (count[person] ?? 0) + 1;
      return { id: `${goal}-${person}`, goal, person };
    });
  });
}

/** The app's words that a text holds, as whole words. */
export const appWordsIn = (text) => APP_WORDS.filter((w) => new RegExp(`(?<![\\p{L}\\p{N}])${w}(?![\\p{L}\\p{N}])`, 'iu').test(text));

/** The app's part that agents leave alone (findings.mjs refuses it too): a finding that touches it is dropped here. */
export const HIDDEN = /\b(disguis\w*|calculator|notepad)\b/i;

/** The last JSON object of a session's answer, or null. */
export function jsonOf(text) {
  const t = String(text ?? '');
  const fenced = [...t.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1]).reverse();
  for (const s of [...fenced, t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)]) {
    try { const v = JSON.parse(s); if (v && typeof v === 'object' && !Array.isArray(v)) return v; } catch { /* the next one */ }
  }
  return null;
}
