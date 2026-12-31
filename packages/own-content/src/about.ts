/**
 * What the assistant of Bring in our own content knows of LangQuest (docs/own-content.md, The
 * assistant): everything the app keeps, and every way to bring something in. Both of its jobs
 * read all of it, so a file given to the wrong upload is known for what it is.
 *
 * It stays true by itself. `ORG`, `LANGUAGE`, `DOCUMENTS` and `FILES` name every part of an
 * organization's state, a language's state, the library's documents and the kinds of file, as
 * core and source.ts have them. A part added there does not compile until someone says here
 * which idea it belongs to. The Worker alone reads this file (`@langquest-next/own-content/about`): it is
 * no part of the app's JavaScript. Change the words of an idea when what it means changes.
 */
import type { LanguageState, LibraryDoc, OrgState } from '@langquest-next/core';
import { ENDINGS, SOUND_ENDINGS, type FileKind } from './source';

/** What the app keeps, an idea at a time, in the words the model reads. */
export const IDEAS = {
  languages: 'Languages. An organization holds languages: each is one team\'s translation into one language, with its own passages, recordings, checks and key words. Languages can stand in clusters, which only group them. An admin makes one with "New Language". An upload cannot make one.',
  people: 'People and roles. A person has a role in the whole organization or in one language, and the role says what they may do. People join by an invitation. An upload cannot add people.',
  passages: 'Passages. A language\'s content template divides what it translates: books of the Bible into passages such as "Luke 8:4-15" or "Luke 8", or a set of stories ("Story 3"). The language can give its passages titles and its books names. Changing the template is done in the app. An upload cannot make a passage.',
  recordings: 'Recordings. The work itself is audio. A passage has versions, and the newest is the team\'s work now. A version has one or more parts, played in order, and a part can say which verses it holds. A new version can use parts of an older one again. A published recording is never changed or deleted.',
  checks: 'Checks. A language\'s review flow is the steps after a recording, as peer review, back translation, community check, consultant check, retell check, local check and final approval. A check has reviews, answers to questions, notes and requests to people. What a passage still needs follows from these: nobody sets it. An upload brings in no review and no approval: each recording it brings starts at the first check.',
  key_words: 'Key words. A list in the library ("key word list") gives words with a meaning, other forms, verses, pictures, videos and the meaning read aloud, and languages choose which list they use. Beside that, each team keeps its own words: how they say each one, by text or by voice. An upload makes a list. It does not write a team\'s own words.',
  library: 'The library, called "Reference material" in the app. It holds what helps a team translate: Bibles, study guides, notes, questions, key word lists, dictionaries. Each item has versions, and a new upload with the same rules makes a new version of the same item. An organization can offer an item to all its languages, each language can turn it on or off, and an organization can share an item so that others follow it.',
  bibles: 'Bibles. A Bible to read or hear beside a passage: its books, chapters and verses, the numbering of its verses, its copyright line, and for some Bibles audio with the time of each verse. The app shows the words of verses. It does not show a Bible\'s own headings and footnotes.',
  guides: 'Study guides. A guide is about one passage and has steps, with text, colored boxes (note, question, action, culture, warning), pictures, recordings and videos. Guides stand in a set of guides.',
  helps: 'Notes and questions. Each is about a verse or some verses, and stands in a set, a book at a time. A document that is about no passage (a brief, guidelines) can only be written in the app.',
  dictionaries: 'Dictionaries. Articles on words, people and places, which LangQuest brings in from publishers. An organization\'s own dictionary comes in as a key word list.',
  setup: 'How a language is set up: its content template, its review flow, the numbering of its verses, the names of the Bible\'s books. These are made or chosen in the app. An upload does not make them.',
  license: 'License. The organization says how openly its work may be used.',
  /** What the app keeps for itself: nothing that a person would bring or ask for. */
  own: ''
} as const;
type Idea = keyof typeof IDEAS;

type Every<K extends PropertyKey> = Record<K, Idea>;

const ORG: Every<keyof OrgState> = {
  org: 'languages', removed: 'own', roles: 'people', members: 'people', languages: 'languages', invites: 'people', joinDecisions: 'people', appliedEventIds: 'own', invalidEvents: 'own', redactions: 'own',
  library: 'library', license: 'license', recommendations: 'library', contentTypes: 'library', clusters: 'languages', keyTermFields: 'key_words', sharedKeyTerms: 'key_words', files: 'own'
};

const LANGUAGE: Every<keyof LanguageState> = {
  units: 'passages', template: 'setup', templateHistory: 'own', hiddenUnits: 'passages', bookNames: 'passages', unitLabels: 'passages', unitPlaces: 'passages', unitTitles: 'passages', unitTitleRecordings: 'passages', bookNamesFrom: 'setup',
  recordings: 'recordings', takes: 'recordings', submissions: 'recordings', cardVerses: 'recordings', cardCleanUps: 'recordings', releases: 'recordings',
  flow: 'setup', flowSteps: 'checks', removedSteps: 'checks', reviewKinds: 'checks', kindReviews: 'checks', withdrawnReviews: 'checks', teams: 'checks', checkHelps: 'checks', checkShows: 'checks', stepLinks: 'checks', departures: 'checks', undoneDepartures: 'checks',
  requests: 'checks', withdrawnRequests: 'checks', notes: 'checks', withdrawnNotes: 'checks', responses: 'checks',
  keyTerms: 'key_words', keyTermFields: 'key_words', sharedLinks: 'key_words', keyTermChanges: 'key_words', keyTermLinks: 'key_words',
  materials: 'helps', studyMarks: 'guides', languageReferences: 'library', passageLinks: 'library', referencesUsed: 'library', referenceLanguage: 'library', referenceLanguagesAdded: 'library', videoDownloads: 'library', contentTypes: 'library',
  blobs: 'own', audioFormats: 'own', externalValues: 'own', appliedEventIds: 'own', invalidEvents: 'own', redactions: 'own'
};

export const DOCUMENTS: Every<LibraryDoc['format']> = {
  'template@1': 'setup', 'template@2': 'setup', 'flow@1': 'setup', 'versification@1': 'setup', 'names@1': 'setup', 'labels@1': 'library',
  'source@1': 'bibles', 'sourceBook@1': 'bibles', 'timing@1': 'bibles', 'study@1': 'guides', 'study@2': 'guides', 'collection@1': 'guides',
  'material@1': 'key_words', 'helps@1': 'helps', 'helpBook@1': 'helps', 'dictionary@1': 'dictionaries', 'dictionaryPart@1': 'dictionaries', 'dictionaryBook@1': 'dictionaries'
};

/** Every idea the app's own state and documents have, for the test that each is told. */
export const IDEAS_USED: ReadonlySet<Idea> = new Set([ORG, LANGUAGE, DOCUMENTS].flatMap((r) => Object.values(r)));

/** What each kind of file becomes, by the upload it belongs to. */
const FILES: Record<FileKind, string> = {
  bible: 'A book of the Bible, or a whole Paratext project, becomes the organization\'s own Bible. The files say themselves what they are.',
  document: 'A document becomes one study guide. Headings, bold lines or a first word start its steps. A PDF is read as the Word file it came from; one that is a scan cannot be read.',
  table: 'A table\'s rows become notes, questions, key words or guides. A dictionary from FLEx (LIFT) and a word list (TBX) say themselves what their columns are and become a key word list. JSON is read as a table.',
  picture: 'A picture goes in a step of a guide, or on a key word.',
  recording: 'A sound file goes one of two ways. A recording that belongs to a guide or a key word (somebody reads that text aloud) goes there. A recording of a team\'s own translation of a passage belongs in the upload "Recordings our teams made before".',
  video: 'A video goes in a step of a guide, or on a key word.',
  other: 'Any other file cannot be read. For old Word, Excel and PowerPoint files, save them as DOCX, XLSX or PDF first.'
};

const files = (Object.keys(FILES) as FileKind[]).map((k) => `- ${k === 'other' ? '' : `${ENDINGS[k].map((e) => e.toUpperCase()).join(', ')}: `}${FILES[k]}`).join('\n');

/** What the app is and what can come into it: the same for both of the assistant's jobs. */
export const ABOUT_LANGQUEST = `# What LangQuest keeps
${(Object.keys(IDEAS) as Idea[]).filter((i) => IDEAS[i]).map((i) => `- ${IDEAS[i]}`).join('\n')}

# The ways to bring something in
All of them are on the page "Bring in our own content". You work in one of the first two. A ZIP file is opened in both.
1. "Upload files": the organization's own reference material, for its library.
${files}
2. "Recordings our teams made before": sound files (${SOUND_ENDINGS.map((e) => e.toUpperCase()).join(', ')}) of the teams' own translations. Each goes to a language, a passage, a version and a place in it. A text file, table or PDF given with them is read only for what it says about the names: it is not brought in.
3. "Get it from our website, app or API": the same reference material, from an address on the internet.
4. "Ask the LangQuest team": a person at LangQuest does it, for what the others cannot.

A file can be given to the wrong one of the first two. The page has a button that moves files to the other upload with nothing lost. You cannot press it. List the files in other_upload, and say in \`say\` what they are and what they become there.`;
