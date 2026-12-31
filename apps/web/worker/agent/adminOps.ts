import { int, text, type Schema } from './adminSchema';
import { API_LIBRARY_KINDS } from './adminScopes';
import { KEY_WORDS_PAGE, KEY_WORDS_PAGE_MAX } from './adminSchemas';
import { canReadSettings, type Grant, type ManageScope } from './tokens';

/**
 * The admin controls of the access-token API, one row each
 * (docs/decisions/2026-12-01-a-token-can-do-an-admins-work.md). The row is
 * the one place an operation is described: the HTTP route, the OpenAPI
 * document and the MCP tool are all made from it, so they cannot differ.
 */

export interface AdminOp {
  /** The OpenAPI operationId, and what admin.ts runs. */
  id: string;
  /** The MCP tool. */
  tool: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH';
  /** As OpenAPI writes it. A `{unitId}` is the rest of the path, slashes and all. */
  path: string;
  summary: string;
  description?: string;
  /** Query parameters, by name. */
  query?: Record<string, Schema>;
  /** The request body's schema, by its name in adminSchemas.ts. */
  body?: string;
  /** The answer's schema, by its name in adminSchemas.ts. */
  result: string;
  /**
   * A change: the scopes it can need. `all`: every one of them. `any`: at
   * least one, and each part of the request then needs its own (the summary
   * says which). A read (no `write`) needs `read` or any `manage:` scope.
   */
  write?: { scopes: readonly ManageScope[]; need: 'all' | 'any' };
  /** It writes no event, so its answer says nothing of `changed` or `events`. */
  noEvents?: boolean;
  /** It changes what the whole organization shares, so a token for only some languages cannot. */
  wholeOrg?: boolean;
}

/** A request body bigger than this is refused before it is read: a library document is at most 4 MB, and JSON spacing is allowed for. */
export const MAX_ADMIN_BODY_BYTES = 6 * 1024 * 1024;

export const PATH_PARAMS: Readonly<Record<string, string>> = {
  languageId: 'A languageId from GET /languages.',
  itemId: 'An itemId from GET /library.',
  clusterId: 'A clusterId from GET /clusters.',
  termId: 'A key word\'s termId.',
  materialId: 'A materialId from the language\'s settings.',
  unitId: 'A unitId from the passage list. Unit ids hold slashes: URL-encode it (a slash as %2F), or send the slashes as they are.'
};

const ONE: readonly ManageScope[] = [];
const all = (...scopes: ManageScope[]) => ({ scopes: [...ONE, ...scopes], need: 'all' as const });
const any = (...scopes: ManageScope[]) => ({ scopes: [...ONE, ...scopes], need: 'any' as const });
const LIBRARY = any('manage:templates', 'manage:flows', 'manage:reference');
const ATOMIC = 'The change is written whole or not at all.';

export const ADMIN_OPS: readonly AdminOp[] = [
  // ---- the library: content templates, review flows, reference material ----
  {
    id: 'listLibrary', tool: 'list_library', method: 'GET', path: '/library', result: 'LibraryList',
    summary: 'The organization\'s library: content templates, review flows, reference material, verse numberings and book names.',
    query: { kind: text('Only items of this kind.', { enum: [...API_LIBRARY_KINDS] }) }
  },
  {
    id: 'getLibraryItem', tool: 'get_library_item', method: 'GET', path: '/library/{itemId}', result: 'LibraryItemDetail',
    summary: 'One library item, its versions, and the document of one version.',
    query: { version: int('The version whose document to give. The current one when left out.', { minimum: 1 }) }
  },
  {
    id: 'createLibraryItem', tool: 'create_library_item', method: 'POST', path: '/library', body: 'LibraryItemInput', result: 'LibraryItemResult', write: LIBRARY, wholeOrg: true,
    summary: 'Add an item to the library with its first version. Needs the scope of its kind: manage:templates (template, versification, names), manage:flows (flow) or manage:reference (material).',
    description: `A document names its pictures, videos and audio by hash: store each with PUT /files/{sha256}.{ext} first. A document made of others (a set of guides, a dictionary, a Bible) names them by hash too: store those with POST /library/documents first. ${ATOMIC}`
  },
  {
    id: 'storeLibraryDocuments', tool: 'store_library_documents', method: 'POST', path: '/library/documents', body: 'LibraryDocumentsInput', result: 'LibraryDocumentsResult', write: LIBRARY, wholeOrg: true, noEvents: true,
    summary: 'Store many library documents at once, and get their hashes. Needs the scope of each one\'s kind, as adding an item does.',
    description: `For the parts of a set: the guides of a collection@1, the books of a helps@1, source@1 or dictionary@1. The documents show nowhere until an item's document names them (POST /library). A document may name one before it in the list. All are stored or none, and sending them again is harmless.`
  },
  {
    id: 'publishLibraryVersion', tool: 'publish_library_version', method: 'POST', path: '/library/{itemId}/versions', body: 'LibraryVersionInput', result: 'LibraryItemResult', write: LIBRARY, wholeOrg: true,
    summary: 'Publish a new version of a library item. Needs the scope of its kind.',
    description: 'Languages that use the item keep the version they chose until someone chooses the new one. A document that is already a version of the item is not published again.'
  },
  {
    id: 'updateLibraryItem', tool: 'update_library_item', method: 'PATCH', path: '/library/{itemId}', body: 'LibraryItemPatch', result: 'LibraryItemResult', write: LIBRARY, wholeOrg: true,
    summary: 'Rename a library item, share it with other organizations, put it away, or recommend it to every language. Needs the scope of its kind; recommended needs manage:reference.',
    description: `Nothing is deleted: archived takes an item out of the lists, and what uses it does not change. ${ATOMIC}`
  },

  // ---- A. languages ----
  {
    id: 'addLanguage', tool: 'add_language', method: 'POST', path: '/languages', body: 'LanguageInput', result: 'LanguageSettingsResult',
    write: all('manage:languages', 'manage:templates', 'manage:flows'), wholeOrg: true,
    summary: 'Add a language with its content template and its checks. Needs manage:languages, manage:templates and manage:flows.',
    description: 'The language is listed first, then its passages are written, at most 400 events at a time. If the answer is an error after the language was listed, send the same request again with the same Idempotency-Key: nothing is written twice.'
  },
  {
    id: 'updateLanguage', tool: 'update_language', method: 'PATCH', path: '/languages/{languageId}', body: 'LanguagePatch', result: 'LanguageSettingsResult', write: all('manage:languages'),
    summary: 'Change a language\'s name, code, country or target. Needs manage:languages.', description: ATOMIC
  },
  { id: 'listClusters', tool: 'list_clusters', method: 'GET', path: '/clusters', result: 'ClusterList', summary: 'The organization\'s clusters: names it puts on some of its languages.' },
  {
    id: 'createCluster', tool: 'create_cluster', method: 'POST', path: '/clusters', body: 'ClusterInput', result: 'ClusterResult', write: all('manage:languages'), wholeOrg: true,
    summary: 'Put languages in a new cluster. Needs manage:languages.', description: 'A name a cluster already has puts the languages in that cluster.'
  },
  {
    id: 'updateCluster', tool: 'update_cluster', method: 'PATCH', path: '/clusters/{clusterId}', body: 'ClusterPatch', result: 'ClusterResult', write: all('manage:languages'), wholeOrg: true,
    summary: 'Rename a cluster, put languages in or take them out. Needs manage:languages.'
  },

  // ---- a language's settings ----
  {
    id: 'getLanguageSettings', tool: 'get_language_settings', method: 'GET', path: '/languages/{languageId}/settings', result: 'LanguageSettings',
    summary: 'How a language is set up: its content template, review flow, checks, reference material and key word fields.'
  },
  // ---- B. content templates ----
  {
    id: 'setLanguageTemplate', tool: 'set_language_template', method: 'PUT', path: '/languages/{languageId}/template', body: 'TemplateChoice', result: 'LanguageSettingsResult', write: all('manage:templates'),
    summary: 'Choose the content template a language uses, or a newer version of it. Needs manage:templates.',
    description: 'Passages the new version adds are added, and passages it no longer has are hidden. Nothing recorded is deleted. A large template is written at most 400 events at a time: on an error, send the same request again with the same Idempotency-Key.'
  },
  {
    id: 'updateLanguageTemplate', tool: 'update_language_template', method: 'PATCH', path: '/languages/{languageId}/template', body: 'TemplatePatch', result: 'LanguageSettingsResult', write: all('manage:templates'),
    summary: 'Hide or show passages, and say what the language calls its books. Needs manage:templates.', description: ATOMIC
  },
  // ---- C. review flows ----
  {
    id: 'setLanguageFlow', tool: 'set_language_flow', method: 'PUT', path: '/languages/{languageId}/flow', body: 'FlowChoice', result: 'LanguageSettingsResult', write: all('manage:flows'),
    summary: 'Set a language\'s review flow: copy one from the library, or give the steps. Needs manage:flows.',
    description: `A flow from the library is copied: the language then owns its steps, and later versions of the library flow do not change them. ${ATOMIC}`
  },
  {
    id: 'updateLanguageChecks', tool: 'update_language_checks', method: 'PATCH', path: '/languages/{languageId}/checks', body: 'ChecksPatch', result: 'LanguageSettingsResult', write: all('manage:flows'),
    summary: 'Add or change checks, their reference material, what each step shows, and which steps a shared link may review. Needs manage:flows.',
    description: `Who is on a check is not here yet. ${ATOMIC}`
  },
  // ---- D. reference material ----
  {
    id: 'updateLanguageReference', tool: 'update_language_reference', method: 'PATCH', path: '/languages/{languageId}/reference', body: 'ReferencePatch', result: 'LanguageSettingsResult', write: all('manage:reference'),
    summary: 'Choose the language a team\'s reference material is in, and which library items the team is offered. Needs manage:reference.', description: ATOMIC
  },
  {
    id: 'getPassageReference', tool: 'get_passage_reference', method: 'GET', path: '/languages/{languageId}/reference/passages/{unitId}', result: 'PassageReferenceLinks',
    summary: 'The reference material an admin placed on one passage by hand, or hid there.'
  },
  {
    id: 'updatePassageReference', tool: 'update_passage_reference', method: 'PATCH', path: '/languages/{languageId}/reference/passages/{unitId}', body: 'PassageReferencePatch', result: 'PassageReferenceResult', write: all('manage:reference'),
    summary: 'Place reference material on one passage, or hide it there. Needs manage:reference.', description: ATOMIC
  },
  {
    id: 'addMaterial', tool: 'add_material', method: 'POST', path: '/languages/{languageId}/materials', body: 'MaterialInput', result: 'MaterialResult', write: all('manage:reference'),
    summary: 'Write reference material for a language: a note, or the questions of a check. Needs manage:reference.', description: ATOMIC
  },
  {
    id: 'updateMaterial', tool: 'update_material', method: 'PATCH', path: '/languages/{languageId}/materials/{materialId}', body: 'MaterialPatch', result: 'MaterialResult', write: all('manage:reference'),
    summary: 'Change a material\'s text, or lock it. Needs manage:reference.', description: ATOMIC
  },
  // ---- E. key words ----
  {
    id: 'listKeyWords', tool: 'list_key_words', method: 'GET', path: '/languages/{languageId}/key-words', result: 'KeyWordPage',
    summary: 'A language\'s key words in the order of their words, a page at a time, and the fields its words have.',
    query: {
      limit: int(`Key words per page; ${KEY_WORDS_PAGE} when left out.`, { minimum: 1, maximum: KEY_WORDS_PAGE_MAX }),
      after: text('The nextAfter of the page before.', { pattern: '^\\d+$' })
    }
  },
  { id: 'getKeyWord', tool: 'get_key_word', method: 'GET', path: '/languages/{languageId}/key-words/{termId}', result: 'KeyWord', summary: 'One key word of a language.' },
  {
    id: 'addKeyWord', tool: 'add_key_word', method: 'POST', path: '/languages/{languageId}/key-words', body: 'KeyWordInput', result: 'KeyWordResult', write: all('manage:key_words'),
    summary: 'Add a key word to a language. Needs manage:key_words.', description: ATOMIC
  },
  {
    id: 'updateKeyWord', tool: 'update_key_word', method: 'PATCH', path: '/languages/{languageId}/key-words/{termId}', body: 'KeyWordPatch', result: 'KeyWordResult', write: all('manage:key_words'),
    summary: 'Add ways a team says a key word, set its fields, and link it to the organization\'s shared words. Needs manage:key_words.',
    description: `A key word keeps its history: ways and notes are added, never taken away. Spoken examples are recorded in the app. ${ATOMIC}`
  },
  {
    id: 'updateKeyWordFields', tool: 'update_key_word_fields', method: 'PATCH', path: '/languages/{languageId}/key-word-fields', body: 'KeyWordFieldsPatch', result: 'KeyWordFieldsResult', write: all('manage:key_words'),
    summary: 'Add fields to a language\'s key words, change their choices, and choose which fields show. Needs manage:key_words.', description: ATOMIC
  },
  {
    id: 'listSharedKeyWords', tool: 'list_shared_key_words', method: 'GET', path: '/key-words', result: 'SharedKeyWordList',
    summary: 'The key words the organization shares with all its languages, their links, and the fields every language\'s key words have.'
  },
  {
    id: 'addSharedKeyWord', tool: 'add_shared_key_word', method: 'POST', path: '/key-words', body: 'SharedKeyWordInput', result: 'SharedKeyWordResult', write: all('manage:key_words'), wholeOrg: true,
    summary: 'Add a key word the organization shares. Needs manage:key_words.'
  },
  {
    id: 'updateSharedKeyWord', tool: 'update_shared_key_word', method: 'PATCH', path: '/key-words/{termId}', body: 'SharedKeyWordPatch', result: 'SharedKeyWordResult', write: all('manage:key_words'), wholeOrg: true,
    summary: 'Change a shared key word, put it away, and link it to shared words in other languages. Needs manage:key_words.',
    description: `A link joins two words in two languages. ${ATOMIC}`
  },
  {
    id: 'updateSharedKeyWordFields', tool: 'update_shared_key_word_fields', method: 'PATCH', path: '/key-word-fields', body: 'SharedKeyWordFieldsPatch', result: 'KeyWordFieldsResult', write: all('manage:key_words'), wholeOrg: true,
    summary: 'Add fields to every language\'s key words, change their choices, and choose which fields show. Needs manage:key_words.', description: ATOMIC
  }
];

/** The names in a path's braces, in order. */
export const pathParams = (path: string): string[] => [...path.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]!);

/** May this token use the operation at all? What it may do inside one is checked event by event. */
export function opAllowed(op: AdminOp, g: Pick<Grant, 'scopes'>): boolean {
  if (!op.write) return canReadSettings(g);
  return op.write.need === 'all' ? op.write.scopes.every((s) => g.scopes.includes(s)) : op.write.scopes.some((s) => g.scopes.includes(s));
}

const TEMPLATES = ADMIN_OPS.map((op) => ({ op, parts: op.path.split('/').filter(Boolean) }));

/** The operation a request is for, with the path's parameters, or null when it is none of these. `parts` are decoded path segments after /api/v1. */
export function matchAdminOp(method: string, parts: readonly string[]): { op: AdminOp; params: Record<string, string> } | null {
  for (const { op, parts: want } of TEMPLATES) {
    if (op.method !== method) continue;
    const rest = want[want.length - 1] === '{unitId}';
    if (rest ? parts.length < want.length : parts.length !== want.length) continue;
    const params: Record<string, string> = {};
    let fits = true;
    for (let i = 0; i < want.length && fits; i += 1) {
      const w = want[i]!;
      if (!w.startsWith('{')) fits = w === parts[i];
      else params[w.slice(1, -1)] = rest && i === want.length - 1 ? parts.slice(i).join('/') : parts[i]!;
    }
    if (fits && Object.values(params).every((v) => v !== '')) return { op, params };
  }
  return null;
}
