// What a person can do with the app (docs/app-agents.md, "A full team"), so that over the weeks the agents use all of
// it: the planner of a run gets this list with how often the earlier runs used each thing, and weaves the least used
// ones into its story. Built from the app and its documents (docs/ui-test-suite, the screens in apps/mobile/src, the
// words in apps/mobile/src/i18n/en.json), so a new screen gets a line here. It is a help to choose, not a gate.
//
// Left out, as the web build on a local stack cannot do it: keeping work for offline and opening the app offline, Share
// nearby and giving the app, backups to a card, notifications, the camera for codes, Bibles and films from
// other services (Bible Brain, YouTube, the Digital Bible Library), cleaning up a recording, the assistant and what
// LangQuest's own staff do. A code from a camera is a message with an address here.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const I18N = fileURLToPath(new URL('../../apps/mobile/src/i18n/', import.meta.url));

/** Who can do it, as the fixture's accounts. */
const RUNS = ['ADMIN', 'COORD', 'LADMIN'], TOP = ['ADMIN', 'OWNER2'], ORG = ['ADMIN', 'COORD', 'OWNER2'], TELLS = ['TRANS', 'TREV', 'KEPT', ...RUNS], HEARS = ['REV', 'TREV', 'TRANS', ...RUNS];
const ANY = ['ADMIN', 'COORD', 'LADMIN', 'TRANS', 'REV', 'TREV', 'VIEW', 'KEPT', 'OWNER2'];

/**
 * id: [what a person does with it, where in the app, who can, the words that show it was used]. The last one names texts
 * of en.json: `tap` on what was touched, `on` for the title of the screen that came. A plural is named without its end.
 * `pair` is more such lists, for a word that alone could mean another thing: something of each was touched.
 */
const LIST = {
  // The work itself
  'record-passage': ['says a passage aloud, part by part, and gives it to the team', 'a passage, Record', TELLS, { tap: ['recording.publish.doneAskNobody', 'recording.publish.finish'], pair: [['common.stopRecording'], ['common.done'], ['passage.published.askTarget', 'passage.published.askTargetAgain']] }],
  'fix-parts': ['takes one part away, says it again, moves it, or takes a step back', 'a passage, Record, the parts', TELLS, { tap: ['recording.recorder.deletePartHelp', 'recording.recorder.recordOver', 'recording.recorder.recordBefore', 'recording.recorder.movePart', 'recording.verses.deletePart'] }],
  'verses-on-parts': ['says which verse each part holds', 'a passage, Record, the space beside a part', TELLS, { tap: ['recording.verses.giveNext', 'recording.verses.giveAbove', 'recording.verses.giveVerse', 'recording.verses.choose'] }],
  'second-draft': ['starts a second try of a passage and keeps the first', 'a passage, Versions', TELLS, { tap: ['passage.versions.newVersion', 'passage.versions.newDraft'] }],
  'say-about-version': ['says by voice what is special or new in what they recorded', 'the last look before a version is finished', TELLS, { tap: ['recording.publish.saySomething', 'recording.publish.sayWhatChanged'] }],
  'study-first': ['goes through a study guide of the passage before they record', 'a passage, Study', ANY, { tap: ['passage.page.openStudy'], on: ['screens.study_guide', 'study.screen.study'] }],
  'answer-the-guide': ['answers a question of the study guide by voice', 'Study, a question', TELLS, { tap: ['study.contribute.record', 'study.contribute.addAnswer'] }],
  'hear-the-bible': ['hears a Bible in a language they know, beside their own recording', 'a passage, the Bible chip', ANY, { tap: ['reference.bible.play', 'reference.bible.openReference'] }],
  'other-bible': ['changes which Bible stands beside the work', 'the Bible chip, Choose a Bible', ANY, { tap: ['reference.bible.pickLabel', 'review.simple.chooseBible', 'review.simple.chooseBibleNow', 'reference.bible.otherBibles'] }],
  'key-word-ours': ['says or writes how their language says a key word', 'Key words of a passage', TELLS, { tap: ['reference.keyWords.sayYours', 'reference.keyWords.addYourWord', 'reference.keyWords.sayItIn'] }],
  'key-word-new': ['adds a key word that the list lacks', 'Key words, Add a key word', TELLS, { tap: ['reference.keyWords.add', 'reference.keyWords.addWord', 'keyTerms.sheet.add'] }],
  'note-on-verse': ['leaves a note for the team on one verse or on the passage', 'a passage, Add a note', TELLS, { tap: ['common.addNote', 'study.reader.addNoteOn', 'recording.player.addNoteAtMoment', 'recording.player.addNoteHere', 'passage.else.sayInstead'] }],
  // Hearing each other
  'ask-one-person': ['asks one person of the team to record or to check a passage', 'a passage, Something else, or a check', TELLS, { tap: ['passage.ask.askName', 'passage.else.someoneElse', 'passage.ask.onTeam'] }],
  'ask-with-question': ['adds a question of their own when they ask somebody', 'Ask someone, Ask something specific', TELLS, { tap: ['passage.ask.askSpecific', 'passage.ask.addQuestion', 'passage.ask.sayListenFor', 'passage.ask.sayKeepInMind'] }],
  'ask-by-link': ['sends an address to somebody who has no app, such as an elder far away, who hears the passage and answers', 'Ask someone, Someone without the app', TELLS, { tap: ['passage.ask.withoutApp', 'passage.ask.makeLink', 'passage.ask.shareLink'] }],
  'check-says-change': ['hears a recording and says what should change', 'a passage, Do the check', HEARS, { tap: ['review.screen.sendFeedback', 'review.screen.needsChanges'] }],
  'check-says-good': ['hears a recording and says that it is good', 'a passage, Do the check', HEARS, { tap: ['review.screen.looksGood'] }],
  'who-listens': ['plays it to a group, for example on market day, and says who listened and where', 'the check, Who is listening', HEARS, { tap: ['review.screen.whoIsListening', 'review.screen.sayWhoListens'] }],
  'check-happened-before': ['writes down a check that happened without the app, for example at a village meeting', 'a passage, We already did this', HEARS, { tap: ['passage.else.alreadyDid', 'passage.record.actions.alreadyHappened'], on: ['review.screen.alreadyHappened', 'screens.add_record'] }],
  'back-translate': ['says a recording back in another language, part by part, for a consultant', 'a passage, Back-translate it', HEARS, { tap: ['passage.page.main.backTranslate'], on: ['screens.back_translation', 'backTranslation.title'] }],
  'answer-feedback': ['hears what a checker wants and records a better version', 'a passage, Hear the feedback', TELLS, { tap: ['passage.page.main.hearFeedback', 'passage.path.hearFeedback', 'passage.review.recordFix'] }],
  'keep-with-reason': ['keeps a recording as it is, and says why', 'the feedback, Keep it, say why', TELLS, { tap: ['passage.keep.sayWhyTitle', 'passage.keep.keepIt'] }],
  'set-check-aside': ['leaves out a check that cannot happen now, with the reason', 'a passage, Something else, Set aside', RUNS, { tap: ['passage.else.setAside', 'passage.page.skip.confirm'] }],
  'past-a-stop': ['goes past a check that must pass first, with the reason', 'a passage, Something else, Move past a checkpoint', ['ADMIN', 'COORD', 'OWNER2'], { tap: ['passage.else.movePast', 'passage.page.movePastThis', 'passage.page.override.confirm'] }],
  'history': ['reads who did what with a passage, hears an old version, or takes a step back', 'a passage, Versions and history', ANY, { tap: ['passage.page.history', 'passage.page.withdraw'], on: ['passage.page.historyTitle', 'passage.versions.title'] }],
  'news': ['reads what others did since last time', 'the bell, Inbox', ANY, { tap: ['account.tabs.inbox'], on: ['account.inbox.title'] }],
  // Finding the way
  'find-passage': ['finds a passage by its book and chapter', 'the Map, its search', ANY, { tap: ['map.home.find'] }],
  'filter-map': ['sees only what is not started, or what waits', 'the Map, Filter', ANY, { tap: ['map.filter.title', 'map.filter.active', 'common.filter'] }],
  'help-mode': ['asks the app what the parts of a screen are for', 'the question mark at the top', ANY, { tap: ['help.explainScreen', 'admin.help.turnOn'] }],
  'app-language': ['changes the language that the app speaks', 'Me, Language', ANY, { tap: ['uiLanguage.row'], on: ['uiLanguage.title'] }],
  // People
  'bring-one-person': ['brings one person in with a code of their own', 'Members, Invite someone, By name', RUNS, { tap: ['org.invite.byName', 'org.qr.one', 'admin.invite.shareLink'], on: ['org.qr.title'] }],
  'bring-a-group': ['brings a group in with one code, for example at a workshop', 'Members, Invite someone, A group', RUNS, { tap: ['org.qr.group'] }],
  'come-in-by-message': ['joins a team with the message that a teammate sent', 'the first screen, Scan a code', ['NOORG', 'new'], { tap: [], on: ['entry.welcome.greeting', 'entry.welcome.title'] }],
  'ask-to-come-in': ['finds a team by name and asks to join it', 'Join your team, Find your organization', ['NOORG'], { tap: ['entry.intent.findTitle', 'entry.request.askToJoin'] }],
  'let-somebody-in': ['answers a person who asked to join, and says what that person will do', 'My Work or Members, wants to join', ORG, { tap: ['org.join.letIn', 'work.join.wantsToJoin', 'org.join.wantsToJoin'] }],
  'change-role': ['changes what a person may do, for example hands over the work of a leader', 'Members, a person', RUNS, { tap: ['org.member.saveAssignment', 'org.member.assignRole'], on: ['org.member.editTitle'] }],
  'take-out': ['takes a person out of the team who left it', 'Members, a person, Remove', RUNS, { tap: ['org.member.removeFromOrg', 'org.member.removeFromLanguage'] }],
  'own-role': ['makes a role with its own name and its own rights', 'the organization, Roles', TOP, { tap: ['config.roles.addRole', 'org.qr.createRole'], on: ['config.roleEditor.title', 'config.roleEditor.newRole'] }],
  'help-sign-in': ['helps a teammate who has a new phone to come back in', 'Members, a person, Help them sign in', RUNS, { tap: ['org.signIn.help', 'org.signIn.row'] }],
  'own-name-email': ['changes their own name, or adds an email address to come back in with', 'Me, Edit Account', ANY, { on: ['account.profile.title'] }],
  'two-organizations': ['belongs to two organizations and goes from one to the other', 'Me, Switch Organization', ['ADMIN'], { tap: ['account.more.switchOrg'] }],
  'leave-the-phone': ['signs out of a phone that several people share', 'Me, Sign out', ANY, { tap: ['account.me.signOut', 'account.signOut.button'] }],
  // Setting up a language
  'new-language': ['adds a language, with what is translated and how it is checked', 'the organization, New language', ORG, { tap: ['org.home.newLanguage', 'work.lead.addLanguage'] }],
  'get-ready': ['gets a language ready to begin, question by question', 'My Work, Get ready', RUNS, { tap: ['work.lead.getLanguageStarted', 'work.readyCard.label'], on: ['getReady.title'] }],
  'books-to-translate': ['changes which books or stories a language translates', 'the language, What to translate', RUNS, { tap: ['getReady.record.useThis'], on: ['getReady.whatToTranslate'] }],
  'divide-a-book': ['divides a book into passages in a way that fits the team', 'the language, Content template, a book', RUNS, { tap: ['breakup.book.breakDifferently', 'breakup.book.breakUp', 'work.divide.title', 'breakup.own.startHere'] }],
  'book-names': ['writes how the language calls a book', 'the language, Book names', RUNS, { tap: ['referenceLanguage.bookNames'], on: ['bookNames.title'] }],
  'rename-language': ['changes the name of a language', 'the language, its name', RUNS, { on: ['org.rename.languageTitle'] }],
  'languages-together': ['puts languages of one people group together under one name', 'the organization, New cluster', ORG, { tap: ['org.home.newCluster', 'clusters.home.add', 'clusters.newLanguage.newCluster', 'clusters.language.add'] }],
  'public-list': ['shows a language to everybody, with how far it is', 'the language, Show on the public list', ORG, { tap: ['org.more.publicList'] }],
  'checks-people': ['says who does a check', 'the language, Review flow, a check, People', RUNS, { tap: ['checks.addPeople', 'checks.removePerson'] }],
  'checks-questions': ['writes questions that every checker answers', 'the language, Review flow, a check, Questions', RUNS, { tap: ['checks.addQuestion'] }],
  'checks-order': ['adds a check, takes one away or changes the order', 'the language, Review flow', RUNS, { tap: ['checks.addCheck', 'checks.remove', 'checks.flows.start'] }],
  'reference-choose': ['chooses which Bibles and guides the team gets', 'the language, Reference material', RUNS, { tap: ['reference.rec.recommendHere', 'reference.rec.recommend', 'getReady.page.addMore'], on: ['config.reference.title'] }],
  'write-a-guide': ['writes a study guide or a note of their own for a passage', 'Reference material, Write a guide', RUNS, { tap: ['guides.editor.writeGuide', 'reference.passageText.writeNote', 'checks.writeNote'] }],
  'shared-key-words': ['keeps one list of key words for several languages, and links each language\'s own word to it', 'the organization, Shared key words', ORG, { tap: ['sharedWords.list.new', 'sharedWords.word.linkOwn', 'sharedWords.word.linkShared'], on: ['screens.shared_key_words'] }],
  'key-word-fields': ['chooses what a key word holds, such as a picture or another form', 'the organization, Key word fields', ORG, { on: ['screens.key_word_fields'] }],
  'own-map': ['moves, adds or takes away stories in a list of their own', 'the Map, Move or remove', RUNS, { tap: ['map.edit.arrange', 'map.edit.addBook'] }],
  // The organization
  'rename-organization': ['changes the name of the organization', 'the organization, its name', TOP, { on: ['org.rename.orgTitle'] }],
  'licence': ['decides who may use the finished work', 'the organization, who may use your work', TOP, { tap: ['shell.license.pickMoreOpen', 'shell.license.use'], on: ['shell.license.title'] }],
  'reports': ['reads how far each language is, on a wide window', 'Reports', ['ADMIN', 'COORD', 'VIEW', 'OWNER2'], { tap: ['account.tabs.reports'], on: ['reports.title'] }],
  'report-target': ['sets a date by which a language should be done', 'Reports, a language, Target', ORG, { tap: ['reports.settings.target'] }],
  'report-file': ['takes the figures out as a file or on paper', 'Reports, Download CSV or Print', ['ADMIN', 'COORD', 'VIEW', 'OWNER2'], { tap: ['reports.downloadCsv', 'reports.printOrSave', 'reports.language.downloadBooks'] }],
  'take-all-out': ['takes all the work of the organization out as one file', 'the organization, Export all data', TOP, { tap: ['orgExport.start'], on: ['orgExport.title'] }],
  'move-language': ['gives a language to another organization, which takes it or not', 'the language, Move', TOP, { tap: ['moves.sheet.offer', 'moves.offer.take', 'moves.offer.decline'], on: ['moves.sheet.title', 'moves.offers.title'] }],
  // When something is wrong
  'report-content': ['reports something that does not belong there, or blocks a person', 'the flag on what another person made', ANY, { tap: ['moderation.flagLabel', 'moderation.menu.block'], on: ['moderation.menu.title'] }],
  'take-content-away': ['takes away what was reported', 'Inbox, a report', RUNS, { tap: ['moderation.removeFromRecord'] }],
  'is-it-sent': ['looks whether all their work is with the team', 'the round arrows at the top, Sync and offline', ANY, { on: ['account.sync.title'] }]
};

/** Each feature: { id, does, where, can, marks }. */
export const FEATURES = Object.entries(LIST).map(([id, [does, where, can, marks]]) => ({ id, does, where, can, marks }));
export const FEATURE_IDS = new Set(FEATURES.map((f) => f.id));

const PLURAL = /_(zero|one|two|few|many|other)$/;
const catalogs = new Map();
/** The app's words of a language as { key: text }, with a plural's forms under one key. */
function catalog(locale) {
  if (!catalogs.has(locale)) {
    const flat = new Map();
    const walk = (node, path) => { for (const [k, v] of Object.entries(node)) { if (typeof v === 'string') { const key = `${path}${k}`.replace(PLURAL, ''); flat.set(key, [...(flat.get(key) ?? []), v]); } else walk(v, `${path}${k}.`); } };
    try { walk(JSON.parse(readFileSync(join(I18N, `${locale}.json`), 'utf8')), ''); } catch { /* a language the app does not have: its words are English */ }
    catalogs.set(locale, flat);
  }
  return catalogs.get(locale);
}
/** The texts of a key in a language (English where that language has none). */
export const textsOf = (key, locale) => catalog(locale).get(key) ?? catalog('en').get(key) ?? [];

const plain = (s) => String(s ?? '').normalize('NFC').replace(/<\/?[a-z]+>/gi, '').replace(/[–—]/g, '-').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();
/** Whether words on the screen are this text of the app, with anything where the text has a {{place}}. */
export function isText(words, text) {
  const said = plain(words);
  if (!said) return false;
  const want = plain(text).split(/\{\{[^}]*\}\}/);
  // A text that is only a place says nothing about which one it is.
  if (want.join('').replace(/[^\p{L}]/gu, '').length < 2) return false;
  return new RegExp(`(^|[·"“,.:] ?)${want.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+')}($| ?[·"”,.:])`, 'u').test(said);
}

/**
 * The features that a session used, read from its steps, not from what the agent says: what it touched (the words on it
 * and the name the app gives it) and the title of the screens that came. `locale` is the language of that phone.
 */
export function usedIn(steps, locale) {
  const used = new Set();
  for (const f of FEATURES) {
    const texts = (keys) => (keys ?? []).flatMap((k) => textsOf(k, locale));
    const tap = texts(f.marks.tap), on = texts(f.marks.on), pair = f.marks.pair?.map(texts);
    const touched = (s, list) => ['tap', 'hold', 'drag'].includes(s.action) && list.some((t) => isText(s.target, t) || isText(s.name, t));
    if (pair?.every((list) => steps.some((s) => touched(s, list))) || steps.some((s) => touched(s, tap) || on.some((t) => plain(s.screen) === plain(t) || (/\{\{/.test(t) && isText(s.screen, t))))) used.add(f.id);
  }
  return [...used];
}

/** How many of the earlier runs used each feature, from their features.json at any depth of `folder`. */
export function usedBefore(folder) {
  const count = Object.fromEntries(FEATURES.map((f) => [f.id, 0]));
  let files = [];
  try { files = readdirSync(folder, { recursive: true }).map(String).filter((f) => /(^|[\\/])features\.json$/.test(f)); } catch { /* the first run */ }
  let runs = 0;
  for (const f of files) {
    try {
      const { used } = JSON.parse(readFileSync(join(folder, f), 'utf8'));
      if (!Array.isArray(used)) continue;
      runs += 1;
      for (const id of new Set(used)) if (id in count) count[id] += 1;
    } catch { /* a run whose file broke counts for nothing */ }
  }
  return { count, runs };
}

/** The list as the planner reads it, the least used first. */
export const featureLines = ({ count, runs }) => [...FEATURES].sort((a, b) => count[a.id] - count[b.id])
  .map((f) => `- ${f.id} (${runs ? `used in ${count[f.id]} of ${runs} earlier runs` : 'never used yet'}): a person ${f.does}. Where: ${f.where}. Who: ${f.can.join(', ')}.`).join('\n');
