import { KEY_TERM_FIELD_KINDS, SHOWN, TARGET_SCOPES } from '@langquest-next/core';
import { bool, int, list, nullable, obj, patch, ref, text, time, type Schema } from './adminSchema';
import { API_LIBRARY_KINDS } from './adminScopes';

/**
 * What the admin controls take and answer, as JSON Schema
 * (docs/decisions/2026-12-01-a-token-can-do-an-admins-work.md). The OpenAPI
 * document serves these under `components.schemas`, and the API checks each
 * request against the same object (adminSchema.ts `problem`), so the two
 * cannot differ.
 *
 * The words are the app's: a content template, a review flow and its
 * checks, reference material, key words and the ways a team says them.
 */

/** The most entries one list of a request may hold: a change stays small enough to write whole. */
const LIST_MAX = 200;
/** Key words on a page, when `limit` names none, and the most it may name. */
export const KEY_WORDS_PAGE = 200;
export const KEY_WORDS_PAGE_MAX = 1000;
/** The most steps a review flow holds. */
const FLOW_STEPS_MAX = 30;

const HASH = { pattern: '^[0-9a-f]{64}$' };
const ID = { minLength: 1, maxLength: 200 };
const FIELD_ID = { pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$' };
const CODE = { pattern: '^[a-z0-9-]{2,40}$' };
const NAME = { minLength: 1, maxLength: 200 };
const LONG = { maxLength: 4000 };
const ids = (description?: string) => list(text(undefined, ID), description, { maxItems: LIST_MAX, uniqueItems: true });
const entries = (items: Schema, description?: string, extra: Schema = {}) => list(items, description, { maxItems: LIST_MAX, ...extra });
const document = (description: string): Schema => ({ type: 'object', description });

/** What every change answers, with the thing as it now is under `name`. */
const changed = (name: string, thing: Schema, description: string): Schema => obj({
  changed: bool('False when everything asked for was already so: nothing was written.'),
  events: int('How many events the change wrote to the log.'),
  [name]: thing
}, [], description);

const note = () => obj({ noteId: text(), text: text(), by: text('The profile id of who wrote it.'), at: time() });

const field = () => obj({
  fieldId: text(),
  name: text('What the organization or the language called it. Empty for a built-in field, which the app names.'),
  kind: text('How it holds its value. recording, yesNo, forms, notes, history and media (pictures and videos) are built-in fields\' kinds.', {
    enum: [...KEY_TERM_FIELD_KINDS, 'recording', 'yesNo', 'forms', 'notes', 'history', 'media']
  }),
  source: text(undefined, { enum: ['builtIn', 'organization', 'language'] }),
  shown: bool('Whether a word shows it.'),
  shownBy: text('Who decided shown.', { enum: ['language', 'organization', 'default'] }),
  options: list(obj({ optionId: text(), label: text() }), 'The choices of a field that holds choices.')
});

const fieldChanges = (show: Schema, where: string): Schema => patch({
  add: entries(obj({
    fieldId: text('Your own id for it. LangQuest makes one when left out.', FIELD_ID),
    name: text(undefined, NAME),
    kind: text('text: words. choice: one of options. choices: several of options. words: links to other key words of the language.', { enum: [...KEY_TERM_FIELD_KINDS] }),
    options: entries(obj({ optionId: text(undefined, FIELD_ID), label: text(undefined, NAME) }, ['optionId']), 'Its first choices, for choice and choices.')
  }, ['fieldId', 'options']), `Fields to add to ${where}.`),
  rename: entries(obj({ fieldId: text(undefined, FIELD_ID), name: text(undefined, NAME) }), 'New names for fields added here.'),
  options: entries(obj({
    fieldId: text(undefined, FIELD_ID), optionId: text('Leave out to add a choice.', FIELD_ID), label: text(undefined, NAME),
    removed: bool('True takes the choice off the list.')
  }, ['optionId', 'removed']), 'Choices to add, rename or take off.'),
  show: entries(show, 'Which fields a word shows.')
});

export function adminSchemas(): Record<string, Schema> {
  const item = {
    itemId: text(),
    kind: text(undefined, { enum: [...API_LIBRARY_KINDS] }),
    name: text(), description: text(),
    source: text('own: made here. copy: copied from another organization and changed here. subscription: follows another organization, and cannot be changed here.', { enum: ['own', 'copy', 'subscription'] }),
    shared: bool('Other organizations can see and copy it.'),
    subscribable: bool('Other organizations can follow it.'),
    archived: bool('Out of the lists. What uses it does not change.'),
    recommended: bool('The organization offers it to every language\'s team as reference material.'),
    current: nullable(text('The hash of the version in use. Null before any is published.')),
    versionCount: int(),
    updatedAt: nullable(time('When its newest version was published.'))
  };
  const shows = obj(Object.fromEntries(SHOWN.map((w) => [w, bool()])), [], 'What the step shows whoever does it.');
  return {
    LibraryKind: text('template: a content template. flow: a review flow. material: reference material. versification: verse numbering. names: book names.', { enum: [...API_LIBRARY_KINDS] }),
    LibraryItem: obj(item, [], 'One item of the organization\'s library.'),
    LibraryList: obj({ items: list(ref('LibraryItem')) }),
    LibraryItemDetail: obj({
      ...item,
      versions: list(obj({ n: int('The version number people see.'), docHash: text(), publishedAt: time(), note: nullable(text()) }), 'Oldest first.'),
      version: nullable(int('The version document is.')),
      document: nullable(document('The version\'s document, in the format its kind uses. Null when the item has no version, or the document could not be read.'))
    }, [], 'One item, its versions, and one version\'s document.'),
    LibraryItemInput: obj({
      kind: ref('LibraryKind'),
      name: text(undefined, NAME), description: text(undefined, LONG),
      document: document('The first version: a document whose format matches kind (template@2, flow@1, material@1, versification@1, names@1 and the others docs/library.md names). LangQuest fills in deps.'),
      note: text('What this version is, for the people who see its history.', { maxLength: 500 })
    }, ['description', 'note']),
    LibraryVersionInput: obj({
      document: document('The new version. Its format must be of the item\'s kind.'),
      note: text(undefined, { maxLength: 500 }),
      ifCurrent: text('Publish only when this is still the item\'s current hash (409 not_current otherwise), so two editors do not overwrite one another.', HASH)
    }, ['note', 'ifCurrent']),
    LibraryDocumentsInput: obj({
      documents: list(document('A document, with its format. LangQuest fills in deps.'), 'In order: one that names another comes after it.', { minItems: 1, maxItems: LIST_MAX })
    }),
    LibraryDocumentsResult: obj({
      documents: list(obj({ hash: text('Name the document by this hash.', HASH), format: text('Such as study@2.') }), 'One for each document sent, in the same order.')
    }),
    LibraryItemPatch: patch({
      name: text(undefined, NAME), description: text(undefined, LONG), shared: bool(), subscribable: bool('True also shares it.'), archived: bool(),
      recommended: bool('Offer it to every language\'s team as reference material, or stop. Needs manage:reference.')
    }),
    LibraryItemResult: changed('item', ref('LibraryItem'), 'The item as it is now.'),

    Cluster: obj({ clusterId: text(), name: text(), languageIds: list(text()) }, [], 'A name the organization puts on some of its languages.'),
    ClusterList: obj({ clusters: list(ref('Cluster')) }),
    ClusterInput: obj({ name: text(undefined, { minLength: 1, maxLength: 80 }), languageIds: { ...ids('The languages to put in it.'), minItems: 1 } }),
    ClusterPatch: patch({ name: text(undefined, { minLength: 1, maxLength: 80 }), add: ids('Languages to put in.'), remove: ids('Languages to take out.') }),
    ClusterResult: changed('cluster', nullable(ref('Cluster')), 'The cluster as it is now. Null when no language is left in it: a cluster with no languages is gone.'),

    TemplateChoice: obj({
      itemId: text('A content template in the library.', ID),
      version: int('The version to use. The current one when left out.', { minimum: 1 }),
      books: list(text(undefined, { pattern: '^[A-Z0-9]{3}$' }), 'Only these books (USFM codes) of a Bible template. All of them when left out.', { minItems: 1, maxItems: 150, uniqueItems: true })
    }, ['version', 'books']),
    FlowStepInput: obj({
      stepId: text('A step of the language\'s own flow to keep. Leave out for a new step.', ID),
      kindIds: list(text(undefined, ID), 'The checks of this step, which run side by side.', { minItems: 1, maxItems: 10, uniqueItems: true }),
      checkpoint: bool('True: a passage waits here until this step approves it.')
    }, ['stepId', 'checkpoint']),
    FlowChoice: obj({
      itemId: text('A review flow in the library. Its checks are copied into the language, which then owns them.', ID),
      version: int('The version to copy. The current one when left out.', { minimum: 1 }),
      steps: list(ref('FlowStepInput'), 'The steps themselves, in order, when no itemId is given. An empty list is a flow with no checks.', { maxItems: FLOW_STEPS_MAX }),
      name: text('What to call the flow.', { maxLength: 120 })
    }, ['itemId', 'version', 'steps', 'name'], 'Give itemId, or steps.'),
    LanguageInput: obj({
      name: text(undefined, { minLength: 1, maxLength: 120 }),
      code: text('The language\'s code, such as din.', { minLength: 1, maxLength: 40 }),
      languoidId: text('The id of the language in LangQuest\'s language list, when known.', { pattern: '^[0-9a-fA-F-]{36}$' }),
      readsIn: text('The language its reference material is in. eng when left out.', CODE),
      template: ref('TemplateChoice'),
      flow: ref('FlowChoice')
    }, ['languoidId', 'readsIn', 'flow'], 'A new language starts with a content template. Without flow it has no checks.'),
    LanguagePatch: patch({
      name: text(undefined, { minLength: 1, maxLength: 120 }),
      code: text(undefined, { minLength: 1, maxLength: 40 }),
      languoidId: nullable(text('Null takes the link to the language list off.', { pattern: '^[0-9a-fA-F-]{36}$' })),
      country: text('ISO 3166-1 alpha-2, such as SS.', { pattern: '^[A-Z]{2}$' }),
      target: ref('LanguageTarget'),
      removed: bool('True removes the language for everyone in the organization; false restores it. Nothing is deleted. Needs whoever may add a language.')
    }),
    LanguageTarget: obj({
      scope: text('What the team aims to record.', { enum: [...TARGET_SCOPES] }),
      startDate: text('YYYY-MM-DD.', { pattern: '^\\d{4}-\\d{2}-\\d{2}$' }),
      targetDate: text('YYYY-MM-DD, after startDate.', { pattern: '^\\d{4}-\\d{2}-\\d{2}$' })
    }),
    TemplatePatch: patch({
      hide: ids('Passages or books to hide. A book takes its passages with it. Nothing recorded is deleted.'),
      show: ids('Hidden passages or books to bring back. A book brings back the passages the version of its content template has.'),
      bookNames: entries(obj({ book: text('A USFM book code.', { pattern: '^[A-Z0-9]{3}$' }), name: text(undefined, NAME) }), 'What this language calls a book.'),
      bookNamesFrom: obj({ itemId: text('A book names item in the library.', ID), version: int(undefined, { minimum: 1 }) }, ['version'], 'Use a library item\'s book names.')
    }),
    ChecksPatch: patch({
      kinds: entries(obj({
        kindId: text('A check\'s id. A new id makes a new check.', { pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$' }),
        name: text(undefined, NAME), description: text(undefined, LONG), usualReviewer: text('Who usually does it.', NAME),
        withholdsContext: bool('True: the reviewer hears the passage without its reference material, as a back translation needs.')
      }, ['description', 'usualReviewer', 'withholdsContext']), 'Checks to add or change.'),
      helps: entries(obj({
        kindId: text(undefined, ID), itemId: text('A library item.', ID), materialId: text('One of the language\'s own materials.', ID), linked: bool()
      }, ['itemId', 'materialId']), 'Reference material to put on a check, or take off. Give itemId or materialId.'),
      shows: entries(obj({
        kindId: text('A check, or record for the step that records a version.', ID),
        what: text(undefined, { enum: [...SHOWN] }), shown: bool(),
        from: text('For notes and earlier: only those from this step (record or a check).', ID)
      }, ['from']), 'What a step shows whoever does it.'),
      stepLinks: entries(obj({ stepId: text(undefined, ID), allowed: bool() }), 'Whether people may share a link to review a step.')
    }),
    ReferencePatch: patch({
      language: text('The language the team\'s reference material is in.', CODE),
      alsoLanguages: patch({ add: list(text(undefined, CODE), undefined, { maxItems: 20, uniqueItems: true }), remove: list(text(undefined, CODE), undefined, { maxItems: 20, uniqueItems: true }) }, 'Other languages its reference material may be in.'),
      items: entries(obj({
        itemId: text('A reference material item in the library.', ID),
        state: text('recommended: offer it to this team. hidden: do not, though the organization recommends it. inherit: follow the organization.', { enum: ['recommended', 'hidden', 'inherit'] })
      }), 'The language\'s own say on library items.')
    }),
    PassageReferenceLinks: obj({
      unitId: text(),
      items: list(obj({ itemId: text(), linked: bool('True: placed on this passage by hand. False: hidden here.') }))
    }, [], 'Reference material an admin placed on one passage by hand, or hid there.'),
    PassageReferencePatch: obj({ items: { ...entries(obj({ itemId: text(undefined, ID), linked: bool() })), minItems: 1 } }),
    PassageReferenceResult: changed('reference', ref('PassageReferenceLinks'), 'The passage\'s links as they are now.'),

    Material: obj({
      materialId: text(), kind: text('Such as note, questions or tg (translation guidelines).'), title: text(),
      unitId: nullable(text('The passage or book it is for. Null: the whole language.')),
      kindId: nullable(text('For questions: the check they are for.')),
      locked: bool('Only people who manage reference material can change it.'),
      createdBy: text('The profile id of who made it.'),
      fields: list(obj({ fieldId: text(), text: text(), audio: bool('It also holds a recording.') }))
    }, [], 'Reference material the language wrote itself.'),
    MaterialInput: obj({
      kind: text('note, questions, or another kind the app shows.', { minLength: 1, maxLength: 40, pattern: '^[A-Za-z0-9_-]+$' }),
      title: text(undefined, NAME),
      unitId: text('The passage or book it is for. The whole language when left out.', ID),
      kindId: text('For questions: the check they are for.', ID),
      fields: entries(obj({ fieldId: text(undefined, FIELD_ID), text: text(undefined, { maxLength: 20000 }) }), 'Its text, one field each. For questions, one field for each question.')
    }, ['unitId', 'kindId', 'fields']),
    MaterialPatch: patch({
      fields: entries(obj({ fieldId: text(undefined, FIELD_ID), text: text('Empty text clears the field.', { maxLength: 20000 }) })),
      locked: bool()
    }),
    MaterialResult: changed('material', ref('Material'), 'The material as it is now.'),

    LanguageSettings: obj({
      languageId: text(), name: text(), code: text(),
      languoidId: nullable(text()), readsIn: text('The language its reference material is in.'), country: nullable(text()),
      target: nullable(ref('LanguageTarget')),
      removed: bool('True while an admin has removed it. Its work stays, and it can be restored.'),
      clusters: list(obj({ clusterId: text(), name: text() })),
      template: nullable(obj({
        itemId: text(), docHash: text(), version: nullable(int('Null when the library no longer lists that version.')), name: text(),
        books: nullable(list(text(), 'The books it covers. Null: all of them.')),
        bookNames: list(obj({ book: text(), name: text() }), 'Books this language names itself.'),
        bookNamesFrom: nullable(obj({ itemId: text(), docHash: text() })),
        passages: int('Passages and books it has, hidden ones not counted.'),
        hidden: list(text(), 'Hidden unit ids.')
      }, [], 'The content template in use. Null before one is chosen.')),
      flow: nullable(obj({
        flowId: text(), name: text(), itemId: nullable(text('The library flow it was chosen from, for a flow that was not copied.')),
        steps: list(obj({ stepId: text(), kindIds: list(text()), checkpoint: bool(), links: bool('People may share a link to review this step.') }))
      }, [], 'The review flow in use. Null when none is chosen.')),
      checks: list(obj({
        kindId: text(), name: text(), description: text(), usualReviewer: text(), withholdsContext: bool(),
        inFlow: bool('A step of the flow uses it.'),
        helps: list(obj({ itemId: text(), materialId: text() }, ['itemId', 'materialId']), 'Reference material on the check: a library item or one of the language\'s own.'),
        shows
      }), 'Every check the language knows.'),
      recording: obj({ shows }, [], 'The step that records a version.'),
      reference: obj({
        language: text(), alsoLanguages: list(text()),
        items: list(obj({
          itemId: text(), organization: bool('The organization recommends it.'),
          language: text('The language\'s own say.', { enum: ['recommended', 'hidden', 'inherit'] }),
          offered: bool('The team is offered it.')
        }))
      }),
      materials: list(ref('Material')),
      keyWordFields: list(ref('KeyWordField')),
      can: obj({
        languages: bool(), templates: bool(), flows: bool(), reference: bool(), keyWords: bool()
      }, [], 'What this token can change here: it holds the scope, and its person holds a privilege the scope needs, today.')
    }, [], 'How a language is set up.'),
    LanguageSettingsResult: changed('settings', ref('LanguageSettings'), 'The language\'s settings as they are now.'),

    KeyWordField: field(),
    KeyWordFieldsPatch: fieldChanges(obj({
      fieldId: text(undefined, FIELD_ID),
      state: text('shown or hidden for this language, or inherit to follow the organization.', { enum: ['shown', 'hidden', 'inherit'] })
    }), 'this language\'s key words'),
    SharedKeyWordFieldsPatch: fieldChanges(obj({ fieldId: text(undefined, FIELD_ID), shown: bool() }), 'every language\'s key words'),
    KeyWordFieldsResult: changed('fields', list(ref('KeyWordField')), 'The fields as they are now.'),
    KeyWord: obj({
      termId: text(), term: text(),
      meaning: text('Its definition: the Definition field when set, else what was written when the word was added.'),
      unitIds: list(text(), 'The books or passages it matters in. Empty: everywhere.'),
      ways: list(obj({
        wayId: text(), way: text(), context: text(),
        insteadOf: list(text(), 'The older words it is said instead of (wayIds, or a word only said in the app). Versions recorded before that get a key mark until recorded again or kept.')
      }), 'The ways the team says it, in writing, oldest first.'),
      recordings: int('How many spoken examples it has. The API does not add these.'),
      notes: list(note(), 'Why it was added or changed, oldest first.'),
      values: list(obj({ fieldId: text(), value: text() }), 'Fields that hold one value.'),
      items: list(obj({ fieldId: text(), items: list(text()) }), 'Fields that hold several.'),
      links: list(obj({ sharedTermId: text(), notes: list(note()) }), 'The organization\'s shared words it is linked to.')
    }, [], 'One key word of a language.'),
    KeyWordPage: obj({
      keyWords: list(ref('KeyWord')),
      nextAfter: nullable(text('Pass it as after for the next page; null when there is no more.')),
      fields: list(ref('KeyWordField'))
    }),
    KeyWordInput: obj({
      term: text(undefined, NAME), meaning: text(undefined, LONG),
      unitIds: ids('The books or passages it matters in. Everywhere when left out.'),
      way: text('The first way the team says it.', NAME), context: text('Where that way fits.', LONG),
      note: text('Why it is added. "Added through the API." when left out.', LONG)
    }, ['meaning', 'unitIds', 'way', 'context', 'note']),
    KeyWordPatch: patch({
      ways: entries(obj({
        way: text(undefined, NAME), context: text(undefined, LONG),
        insteadOf: text('The wayId of an older way this one is said instead of. Left out, it is said as well, and no version gets a key mark.', ID),
        unitIds: list(text(undefined, ID), 'With insteadOf: the passages whose newest version gets a key mark (the API does not search the passages). Each passage of the language; at most 1000.', { maxItems: 1000, uniqueItems: true })
      }, ['context', 'insteadOf', 'unitIds']), 'Ways to add, or a way already there to say instead of an older one.'),
      note: text('Why. With ways, it is their reason; alone, it is a note on the word.', LONG),
      values: entries(obj({ fieldId: text(undefined, FIELD_ID), value: text('Empty clears it.', LONG) }), 'Fields that hold one value, such as definition, properNoun (yes or no) and status (preferred, inUse or doNotUse).'),
      items: entries(obj({ fieldId: text(undefined, FIELD_ID), item: text(undefined, NAME), on: bool() }), 'One item of a field that holds several, such as otherForms, put on or taken off.'),
      links: entries(obj({ sharedTermId: text(undefined, ID), linked: bool() }), 'Links to the organization\'s shared words.'),
      linkNotes: entries(obj({ sharedTermId: text(undefined, ID), text: text(undefined, { minLength: 1, maxLength: 4000 }) }), 'A note on one of those links.')
    }),
    KeyWordResult: changed('keyWord', ref('KeyWord'), 'The key word as it is now.'),
    SharedKeyWord: obj({
      termId: text(), language: text('The code of the language the word is in, such as eng.'), term: text(), meaning: text(),
      archived: bool('Put away.'),
      recording: nullable(obj({ hash: text('SHA-256 of the file.'), format: text('m4a or wav.'), durationMs: int() },
        [], 'The word said aloud: the organization\'s file <orgId>/_org/<hash>.<format>. Null when nobody recorded it.')),
      links: list(obj({ termId: text(), notes: list(note()) }), 'Shared words in other languages it is linked to.')
    }, [], 'A key word the organization shares with all its languages.'),
    SharedKeyWordList: obj({ keyWords: list(ref('SharedKeyWord')), fields: list(ref('KeyWordField'), 'The fields every language\'s key words have, as the organization set them.') }),
    SharedKeyWordInput: obj({ language: text(undefined, CODE), term: text(undefined, NAME), meaning: text(undefined, LONG) }, ['meaning']),
    SharedKeyWordPatch: patch({
      term: text(undefined, NAME), meaning: text(undefined, LONG), archived: bool(),
      links: entries(obj({ termId: text('Another shared word, in another language.', ID), linked: bool() })),
      linkNotes: entries(obj({ termId: text(undefined, ID), text: text(undefined, { minLength: 1, maxLength: 4000 }) }), 'A note on the link to another shared word.')
    }),
    SharedKeyWordResult: changed('keyWord', ref('SharedKeyWord'), 'The shared word as it is now.')
  };
}
