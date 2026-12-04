import {
  checkHelpSpecs, checkShowsSpecs, clusterName, commands, deriveFlow, deriveKinds, emptyLanguageState, indexesOf, isTemplateDoc, KEY_TERM_FIELD_ID,
  KEY_TERM_STATUSES, keyTermFieldsFor, keyTermView, kindOfDoc, languageInfo, languageLinksOf, languageRemoval, libraryItemView, materialView, mayViewLanguage, orgClusters, privilegesFor, RECORD_STEP,
  RESERVED_KEY_TERM_FIELD_IDS, selectBookNamesSpec, selectTemplateSpecs, sharedKeyTerm, sharedLinksOf, stepAllowsLinks, templateBooks, templateUnits, unitPrefixOf, validateDoc, withDeps, YES_NO,
  type EventSpec, type FlowDoc, type KeyTermFieldKind, type KeyTermFieldLanguageSay, type LanguageState, type LibraryDoc, type LibraryItemView, type NamesDoc,
  type OrgState, type VersificationDoc
} from '@langquest-next/core';
import { LIBRARY_KIND_SCOPE, type ApiLibraryKind } from './adminScopes';
import { KEY_WORDS_PAGE, KEY_WORDS_PAGE_MAX } from './adminSchemas';
import {
  clusterOut, clustersOut, fieldsOut, isApiKind, keyWordOf, keyWordsPage, libraryDetailOut, libraryItemOut, libraryOut, materialOut, passageLinksOut, settingsOut,
  sharedKeyWordOf, sharedKeyWordsOut
} from './adminView';
import { coversLanguage, type Grant, type ManageScope } from './tokens';

/**
 * What each admin operation does (adminOps.ts): read the fold, and say
 * which events bring it to what was asked. The events are the ones the app
 * writes for the same change, made by core's own commands wherever it has
 * one, so a change through the API and a change in the app cannot mean
 * different things. Nothing here writes: admin.ts stamps and appends what
 * these return.
 *
 * A change names only what differs from the fold, so asking twice for the
 * same thing writes nothing the second time.
 */

/** The API's answer when it will not do what was asked. */
export class Refused extends Error {
  constructor(readonly status: number, readonly code: string, readonly error: string) {
    super(error);
  }
}
export const refuse = (status: number, code: string, error: string): never => {
  throw new Refused(status, code, error);
};

/** An event to write: the stream it goes on, and what it says. admin.ts gives it an id and a clock. */
export interface Draft { streamId: string; type: string; payload: unknown }

export const ORG = '_org';

export interface Ctx {
  grant: Grant;
  org: OrgState;
  /** `by:<the token's person>:api-<seed>`: ids made from it name their author, and a retry makes the same ones. */
  commandId: string;
  /** 20 hex characters, the same for a retry with the same Idempotency-Key. */
  seed: string;
  params: Record<string, string>;
  query: Record<string, string>;
  body: Record<string, unknown>;
  /** What a language the token reaches shares (404 otherwise). */
  language(languageId: string): Promise<LanguageState>;
  /** The same language with one passage's records whole. */
  passage(languageId: string, unitId: string): Promise<LanguageState>;
  /** Library documents the organization holds, by hash. */
  docs(hashes: readonly string[]): Promise<Map<string, LibraryDoc>>;
  /** Store a document for the organization; its hash. */
  put(doc: LibraryDoc): Promise<string>;
}

/** The folds after the change was written. */
export type After = Pick<Ctx, 'org' | 'language' | 'passage' | 'grant'>;

export interface Outcome { drafts: Draft[]; view(after: After): Promise<unknown> | unknown }

const org = (type: string, payload: unknown): Draft => ({ streamId: ORG, type, payload });
const inLanguage = (languageId: string) => (s: EventSpec | { type: string; payload: unknown }): Draft => ({ streamId: languageId, type: s.type, payload: s.payload });
const cmd = (state: LanguageState) => commands(state, indexesOf(state));
const same = (a: readonly string[] | undefined, b: readonly string[] | undefined) => (a === undefined) === (b === undefined) && (a ?? []).join('\n') === (b ?? []).join('\n');
const slug = (s: string, max: number, fallback: string) =>
  s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max).replace(/-+$/, '') || fallback;

function need(c: Ctx, scope: ManageScope): void {
  if (!c.grant.scopes.includes(scope)) refuse(403, 'scope', `This needs the ${scope} scope, which this token was not given.`);
}

// ---- the library ------------------------------------------------------------------------

const KIND_WORDS: Record<ApiLibraryKind, string> = {
  template: 'a content template', flow: 'a review flow', material: 'reference material', versification: 'a verse numbering', names: 'book names'
};

function itemOf(c: Ctx, itemId: string, kind?: ApiLibraryKind): LibraryItemView & { kind: ApiLibraryKind } {
  const v = libraryItemView(c.org.library, itemId);
  if (!v || !isApiKind(v.kind)) return refuse(404, 'no_item', `The library has no item "${itemId}".`);
  if (kind && v.kind !== kind) return refuse(400, 'wrong_kind', `"${itemId}" is ${KIND_WORDS[v.kind]}, not ${KIND_WORDS[kind]}.`);
  return v as LibraryItemView & { kind: ApiLibraryKind };
}

function versionHash(v: LibraryItemView, n?: number): string {
  const hash = n === undefined ? v.current : v.versions.find((x) => x.n === n)?.docHash ?? null;
  if (hash) return hash;
  return n === undefined ? refuse(409, 'no_version', `"${v.itemId}" has no version yet.`) : refuse(404, 'no_version', `"${v.itemId}" has no version ${n}.`);
}

async function docOf(c: Ctx, hash: string, what: string): Promise<LibraryDoc> {
  return (await c.docs([hash])).get(hash) ?? refuse(409, 'no_document', `The document of ${what} could not be read: the organization does not hold it.`);
}

/** A document someone sent, checked as the app checks one before it publishes, with `deps` filled in. */
function sentDoc(input: unknown, kind: ApiLibraryKind): LibraryDoc {
  if (typeof (input as { format?: unknown }).format !== 'string') return refuse(400, 'bad_document', '"document" needs a format, such as template@2.');
  let doc: LibraryDoc;
  try {
    doc = withDeps(input as LibraryDoc);
  } catch {
    return refuse(400, 'bad_document', '"document" is not in a form LangQuest reads.');
  }
  const bad = validateDoc(doc);
  if (bad) return refuse(400, 'bad_document', `"document" is not valid: ${bad}.`);
  const is = kindOfDoc(doc);
  if (is !== kind) return refuse(400, 'wrong_kind', `"document" is ${isApiKind(is) ? KIND_WORDS[is] : `of the kind ${is}`}, not ${KIND_WORDS[kind]}.`);
  return doc;
}

const ownItem = (v: LibraryItemView, what: string) => {
  if (v.source === 'subscription') refuse(409, 'follows', `"${v.itemId}" follows another organization, so ${what} cannot change here.`);
};

const itemView = (itemId: string) => (after: After) => {
  const v = libraryItemView(after.org.library, itemId);
  return { item: v ? libraryItemOut(after.org, v) : null };
};

async function listLibrary(c: Ctx): Promise<Outcome> {
  const kind = c.query['kind'];
  if (kind !== undefined && !isApiKind(kind)) refuse(400, 'bad_request', `"kind" must be one of ${Object.keys(KIND_WORDS).join(', ')}.`);
  return { drafts: [], view: (a) => ({ items: libraryOut(a.org, kind as ApiLibraryKind | undefined) }) };
}

async function getLibraryItem(c: Ctx): Promise<Outcome> {
  const v = itemOf(c, c.params['itemId']!);
  const n = c.query['version'];
  if (n !== undefined && !/^[1-9]\d{0,8}$/.test(n)) refuse(400, 'bad_request', '"version" must be a whole number, 1 or more.');
  const hash = n === undefined ? v.current : versionHash(v, Number(n));
  const document = hash ? (await c.docs([hash])).get(hash) ?? null : null;
  return { drafts: [], view: (a) => libraryDetailOut(a.org, v, hash, document) };
}

async function createLibraryItem(c: Ctx): Promise<Outcome> {
  const b = c.body as { kind: ApiLibraryKind; name: string; description?: string; document: unknown; note?: string };
  need(c, LIBRARY_KIND_SCOPE[b.kind]!);
  const doc = sentDoc(b.document, b.kind);
  const itemId = `${slug(b.name, 32, 'item')}.${c.seed.slice(0, 8)}`;
  const docHash = await c.put(doc);
  const now = libraryItemView(c.org.library, itemId);
  const drafts: Draft[] = [];
  if (!now) drafts.push(org('v1.LibraryItemDefined', { itemId, kind: b.kind, name: b.name.trim(), description: (b.description ?? '').trim() }));
  if (!now?.versions.some((x) => x.docHash === docHash)) drafts.push(org('v1.LibraryVersionPublished', { itemId, kind: b.kind, docHash, ...(b.note ? { note: b.note } : {}) }));
  return { drafts, view: itemView(itemId) };
}

async function publishLibraryVersion(c: Ctx): Promise<Outcome> {
  const b = c.body as { document: unknown; note?: string; ifCurrent?: string };
  const v = itemOf(c, c.params['itemId']!);
  need(c, LIBRARY_KIND_SCOPE[v.kind]!);
  ownItem(v, 'its versions');
  if (b.ifCurrent !== undefined && b.ifCurrent !== v.current) refuse(409, 'not_current', `"${v.itemId}" has a newer version than the one you changed. Read it again, then publish.`);
  const doc = sentDoc(b.document, v.kind);
  const docHash = await c.put(doc);
  const drafts = v.versions.some((x) => x.docHash === docHash) ? []
    : [org('v1.LibraryVersionPublished', { itemId: v.itemId, kind: v.kind, docHash, ...(b.note ? { note: b.note } : {}) })];
  return { drafts, view: itemView(v.itemId) };
}

async function updateLibraryItem(c: Ctx): Promise<Outcome> {
  const b = c.body as { name?: string; description?: string; shared?: boolean; subscribable?: boolean; archived?: boolean; recommended?: boolean };
  const v = itemOf(c, c.params['itemId']!);
  const drafts: Draft[] = [];
  const name = b.name?.trim() ?? v.name;
  const description = b.description?.trim() ?? v.description;
  if (name !== v.name || description !== v.description) {
    ownItem(v, 'its name');
    drafts.push(org('v1.LibraryItemDefined', { itemId: v.itemId, kind: v.kind, name, description }));
  }
  if (b.shared !== undefined || b.subscribable !== undefined) {
    // Following needs sharing: what other organizations cannot see, they cannot follow.
    const subscribable = b.subscribable ?? (b.shared === false ? false : v.subscribable);
    const shared = b.shared ?? (subscribable ? true : v.shared);
    if (subscribable && !shared) refuse(400, 'bad_request', 'An item other organizations follow is shared: "subscribable" cannot be true while "shared" is false.');
    if (shared !== v.shared || subscribable !== v.subscribable) {
      ownItem(v, 'how it is shared');
      drafts.push(org('v1.LibrarySharingSet', { itemId: v.itemId, kind: v.kind, shared, subscribable }));
    }
  }
  if (b.archived !== undefined && b.archived !== v.archived) drafts.push(org('v1.LibraryItemArchived', { itemId: v.itemId, kind: v.kind, archived: b.archived }));
  if (b.recommended !== undefined && b.recommended !== (c.org.recommendations[v.itemId]?.value === true)) {
    if (v.kind !== 'material') refuse(400, 'wrong_kind', 'Only reference material is recommended to languages.');
    drafts.push(org('v1.ReferenceRecommended', { itemId: v.itemId, recommended: b.recommended }));
  }
  return { drafts, view: itemView(v.itemId) };
}

// ---- A. languages ------------------------------------------------------------------------

const settingsView = (languageId: string) => async (a: After) => ({ settings: settingsOut(a.grant, a.org, languageId, await a.language(languageId)) });

interface TemplateChoice { itemId: string; version?: number; books?: string[] }
interface FlowChoice { itemId?: string; version?: number; steps?: { stepId?: string; kindIds: string[]; checkpoint?: boolean }[]; name?: string }

/** Use a version of a library content template in a language, as the app's "Use this template" does (core selectTemplateSpecs). */
async function templateDrafts(c: Ctx, languageId: string, state: LanguageState, choice: TemplateChoice): Promise<Draft[]> {
  const item = itemOf(c, choice.itemId, 'template');
  const docHash = versionHash(item, choice.version);
  const doc = await docOf(c, docHash, `"${item.itemId}"`);
  if (!isTemplateDoc(doc)) return refuse(409, 'no_document', `"${item.itemId}" does not hold a content template.`);
  const versification = doc.bible ? await docOf(c, doc.bible.versification, `the verse numbering of "${item.itemId}"`) as VersificationDoc : null;
  if (choice.books) {
    const has = new Set(templateBooks(doc).map((bk) => bk.book));
    const missing = choice.books.filter((bk) => !has.has(bk));
    if (missing.length) refuse(400, 'bad_request', `"books" names ${missing.join(', ')}, which this content template does not have.`);
  }
  const books = choice.books ? [...choice.books].sort() : undefined;
  const specs = selectTemplateSpecs(state, { commandId: `${c.commandId}-t`, itemId: item.itemId, docHash, doc, versification, ...(books ? { books } : {}) });
  const sel = state.template?.value;
  const chosen = !!sel && sel.itemId === item.itemId && sel.docHash === docHash && same(sel.books ? [...sel.books].sort() : undefined, books);
  return specs.filter((s) => !(chosen && s.type === 'v1.TemplateSelected')).map(inLanguage(languageId));
}

/** Set a language's flow: a library flow copied in (decisions.md 91), or the steps themselves (core copyFlow, saveFlowSteps). */
async function flowDrafts(c: Ctx, languageId: string, state: LanguageState, choice: FlowChoice): Promise<Draft[]> {
  if (choice.itemId !== undefined && choice.steps !== undefined) refuse(400, 'bad_request', 'Give "itemId" or "steps", not both.');
  if (choice.itemId !== undefined) {
    const item = itemOf(c, choice.itemId, 'flow');
    const doc = await docOf(c, versionHash(item, choice.version), `"${item.itemId}"`);
    if (doc.format !== 'flow@1') return refuse(409, 'no_document', `"${item.itemId}" does not hold a review flow.`);
    const flow = doc as FlowDoc;
    return cmd(state).copyFlow({ commandId: `${c.commandId}-f`, name: choice.name?.trim() || item.name, kinds: flow.kinds, steps: flow.steps }).map(inLanguage(languageId));
  }
  if (choice.steps === undefined) return refuse(400, 'bad_request', 'Give "itemId" (a review flow in the library) or "steps".');
  if (choice.version !== undefined) refuse(400, 'bad_request', '"version" goes with "itemId".');
  const kinds = new Set(deriveKinds(state).map((k) => k.id));
  const unknown = [...new Set(choice.steps.flatMap((s) => s.kindIds))].filter((k) => !kinds.has(k));
  if (unknown.length) refuse(400, 'no_check', `This language has no check "${unknown.join('", "')}". Add it first (PATCH …/checks, "kinds").`);
  const now = deriveFlow(state);
  const name = choice.name?.trim();
  const steps = choice.steps.map((s) => ({ ...(s.stepId !== undefined ? { stepId: s.stepId } : {}), kindIds: s.kindIds, checkpoint: s.checkpoint ?? false }));
  const asIs = now.flowId !== null && state.flow?.value.flowId === 'custom' && (name === undefined || name === now.name) && steps.length === now.steps.length
    && steps.every((s, i) => s.stepId === now.steps[i]!.id && same(s.kindIds, now.steps[i]!.kindIds) && s.checkpoint === now.steps[i]!.checkpoint);
  if (asIs) return [];
  return cmd(state).saveFlowSteps({ commandId: `${c.commandId}-f`, steps, ...(name ? { name } : {}) }).map(inLanguage(languageId));
}

async function addLanguage(c: Ctx): Promise<Outcome> {
  const b = c.body as { name: string; code: string; languoidId?: string; readsIn?: string; template: TemplateChoice; flow?: FlowChoice };
  const code = b.code.trim().toLowerCase();
  const name = b.name.trim();
  if (!code || !name) refuse(400, 'bad_request', 'A language needs a name and a code.');
  // Its id is its stream's id, readable in logs as the app makes them: "L-din-3f9a2c".
  const languageId = `L-${code.replace(/[^a-z0-9]+/g, '') || 'lang'}-${c.seed.slice(0, 6)}`;
  // Listed already: this is the same request again, so only what it still lacks is written.
  const listed = !!languageInfo(c.org, languageId);
  const state = listed ? await c.language(languageId) : emptyLanguageState();
  const drafts: Draft[] = [];
  if (!listed) {
    drafts.push(org('v1.LanguageAdded', { languageId, name, code, sourceCode: b.readsIn ?? 'eng' }));
    if (b.languoidId) drafts.push(org('v1.LanguageCodeSet', { languageId, code, languoidId: b.languoidId.toLowerCase() }));
  }
  drafts.push(...await templateDrafts(c, languageId, state, b.template));
  if (!state.flow) drafts.push(...await flowDrafts(c, languageId, state, b.flow ?? { steps: [] }));
  return { drafts, view: settingsView(languageId) };
}

async function updateLanguage(c: Ctx): Promise<Outcome> {
  const b = c.body as { name?: string; code?: string; languoidId?: string | null; country?: string; target?: { scope: string; startDate: string; targetDate: string }; removed?: boolean };
  const languageId = c.params['languageId']!;
  await c.language(languageId);
  const info = languageInfo(c.org, languageId)!;
  const drafts: Draft[] = [];
  const name = b.name?.trim();
  if (name !== undefined && name !== info.name) drafts.push(org('v1.LanguageRenamed', { languageId, name }));
  const code = b.code?.trim().toLowerCase() ?? info.code;
  const languoidId = b.languoidId === undefined ? info.languoidId : b.languoidId === null ? null : b.languoidId.toLowerCase();
  if (code !== info.code || languoidId !== info.languoidId) drafts.push(org('v1.LanguageCodeSet', { languageId, code, languoidId }));
  if (b.country !== undefined && b.country !== info.country) drafts.push(org('v1.LanguageCountrySet', { languageId, country: b.country }));
  const t = b.target;
  if (t && (t.scope !== info.target?.scope || t.startDate !== info.target.startDate || t.targetDate !== info.target.targetDate)) {
    drafts.push(org('v1.LanguageTargetSet', { languageId, scope: t.scope, startDate: t.startDate, targetDate: t.targetDate }));
  }
  // Removed or restored, as the bin on the language's page (docs/decisions/2026-12-03-an-admin-removes-a-language.md).
  if (b.removed !== undefined && b.removed !== !!languageRemoval(c.org, languageId)) drafts.push(org('v1.LanguageRemoved', { languageId, removed: b.removed }));
  return { drafts, view: settingsView(languageId) };
}

/** The events that bring a cluster to what was asked: its name when new or changed, and a tag on or off for each language that differs (decision 108). */
function clusterDrafts(o: OrgState, change: { clusterId: string; name?: string; add?: readonly string[]; remove?: readonly string[] }): Draft[] {
  const drafts: Draft[] = [];
  const isIn = (languageId: string) => o.clusters?.[change.clusterId]?.languages[languageId]?.value === true;
  for (const languageId of [...(change.add ?? []), ...(change.remove ?? [])]) {
    if (!languageInfo(o, languageId)) refuse(404, 'no_language', `The organization has no language "${languageId}".`);
  }
  const name = change.name?.trim();
  if (name && name !== clusterName(o, change.clusterId)) drafts.push(org('v1.ClusterNamed', { clusterId: change.clusterId, name }));
  for (const languageId of new Set(change.add ?? [])) if (!isIn(languageId)) drafts.push(org('v1.LanguageClusterSet', { languageId, clusterId: change.clusterId, inCluster: true }));
  for (const languageId of new Set(change.remove ?? [])) if (isIn(languageId)) drafts.push(org('v1.LanguageClusterSet', { languageId, clusterId: change.clusterId, inCluster: false }));
  return drafts;
}

/** A cluster names only the languages the token reaches, as GET /languages lists only those. */
const reached = (a: After) => <C extends { languageIds: string[] }>(c: C): C =>
  ({ ...c, languageIds: c.languageIds.filter((id) => coversLanguage(a.grant, id) && mayViewLanguage(a.org, a.grant.profileId, id)) });

const clusterView = (clusterId: string) => (a: After) => {
  const found = orgClusters(a.org).find((x) => x.clusterId === clusterId);
  return { cluster: found ? reached(a)(clusterOut(found)) : null };
};

async function listClusters(): Promise<Outcome> {
  return { drafts: [], view: (a) => ({ clusters: clustersOut(a.org).map(reached(a)) }) };
}

async function createCluster(c: Ctx): Promise<Outcome> {
  const b = c.body as { name: string; languageIds: string[] };
  const key = b.name.trim().toLocaleLowerCase();
  if (!key) refuse(400, 'bad_request', '"name" must not be empty.');
  // A cluster with this name already, ignoring case: making it again joins that one, as in the app.
  // It keeps the name it has: "nile" joins "Nile" and does not rename it (PATCH renames a cluster).
  const existing = orgClusters(c.org).find((x) => x.name.trim().toLocaleLowerCase() === key)?.clusterId;
  const clusterId = existing ?? `cl-${slug(b.name, 24, 'cluster')}-${c.seed.slice(0, 8)}`;
  const change = existing === undefined ? { clusterId, name: b.name, add: b.languageIds } : { clusterId, add: b.languageIds };
  return { drafts: clusterDrafts(c.org, change), view: clusterView(clusterId) };
}

async function updateCluster(c: Ctx): Promise<Outcome> {
  const b = c.body as { name?: string; add?: string[]; remove?: string[] };
  const clusterId = c.params['clusterId']!;
  if (clusterName(c.org, clusterId) === undefined) refuse(404, 'no_cluster', `The organization has no cluster "${clusterId}".`);
  return { drafts: clusterDrafts(c.org, { clusterId, ...b }), view: clusterView(clusterId) };
}

// ---- a language's settings -----------------------------------------------------------------

async function getLanguageSettings(c: Ctx): Promise<Outcome> {
  const languageId = c.params['languageId']!;
  await c.language(languageId);
  return { drafts: [], view: async (a) => settingsOut(a.grant, a.org, languageId, await a.language(languageId)) };
}

// ---- B. content templates ------------------------------------------------------------------

async function setLanguageTemplate(c: Ctx): Promise<Outcome> {
  const languageId = c.params['languageId']!;
  return { drafts: await templateDrafts(c, languageId, await c.language(languageId), c.body as unknown as TemplateChoice), view: settingsView(languageId) };
}

/** The ids of the units the version of the content template a language uses has. */
async function versionUnits(c: Ctx, sel: NonNullable<LanguageState['template']>['value']): Promise<Set<string>> {
  const doc = await docOf(c, sel.docHash, 'the content template in use');
  if (!isTemplateDoc(doc)) return refuse(409, 'no_document', 'The content template in use could not be read.');
  const versification = doc.bible ? await docOf(c, doc.bible.versification, 'the verse numbering of the content template in use') as VersificationDoc : null;
  return new Set(templateUnits(doc, sel.unitPrefix, versification).map((u) => u.unitId));
}

async function updateLanguageTemplate(c: Ctx): Promise<Outcome> {
  const b = c.body as { hide?: string[]; show?: string[]; bookNames?: { book: string; name: string }[]; bookNamesFrom?: { itemId: string; version?: number } };
  const languageId = c.params['languageId']!;
  const state = await c.language(languageId);
  const to = inLanguage(languageId);
  const drafts: Draft[] = [];
  for (const unitId of [...(b.hide ?? []), ...(b.show ?? [])]) if (!state.units[unitId]) refuse(404, 'no_passage', `This language has no passage or book "${unitId}".`);
  // A book takes its passages with it, as it does when a version of the template drops the book: the app
  // hides each unit, and a hidden book with shown passages is a state it never makes.
  const children = new Map<string, string[]>();
  for (const id of Object.keys(state.units).sort()) {
    const parent = state.units[id]!.parentUnitId;
    if (parent) children.set(parent, [...(children.get(parent) ?? []), id]);
  }
  const within = (unitId: string): string[] => [unitId, ...(children.get(unitId) ?? []).flatMap(within)];
  const hide = new Set((b.hide ?? []).flatMap(within));
  // A book comes back with the passages its template's version has: ones a newer version dropped stay hidden.
  const show = new Set<string>();
  const sel = state.template?.value;
  let has: Set<string> | undefined;
  for (const unitId of b.show ?? []) {
    show.add(unitId);
    for (const id of within(unitId).slice(1)) {
      // A passage someone made by hand is of no template: it comes back with its book.
      if (sel && unitPrefixOf(id) === sel.unitPrefix) has ??= await versionUnits(c, sel);
      if (!sel || unitPrefixOf(id) !== sel.unitPrefix || has!.has(id)) show.add(id);
    }
  }
  const both = [...hide].filter((id) => show.has(id));
  if (both.length) refuse(400, 'bad_request', `"hide" and "show" both name ${both.join(', ')}.`);
  for (const [unitIds, hidden] of [[hide, true], [show, false]] as const) {
    for (const unitId of unitIds) {
      if ((state.hiddenUnits[unitId]?.value === true) !== hidden) drafts.push(to({ type: 'v1.UnitHidden', payload: { unitId, hidden } }));
    }
  }
  for (const n of b.bookNames ?? []) {
    const name = n.name.trim();
    if (!name) refuse(400, 'bad_request', 'A book\'s name must not be empty.');
    if (state.bookNames?.[n.book]?.value !== name) drafts.push(to({ type: 'v1.BookNameSet', payload: { book: n.book, name } }));
  }
  if (b.bookNamesFrom) {
    const item = itemOf(c, b.bookNamesFrom.itemId, 'names');
    const docHash = versionHash(item, b.bookNamesFrom.version);
    const now = state.bookNamesFrom?.value;
    if (!(now && now.itemId === item.itemId && now.docHash === docHash)) {
      const doc = await docOf(c, docHash, `"${item.itemId}"`);
      if (doc.format !== 'names@1') return refuse(409, 'no_document', `"${item.itemId}" does not hold book names.`);
      drafts.push(to(selectBookNamesSpec({ commandId: `${c.commandId}-n`, itemId: item.itemId, docHash, doc: doc as NamesDoc })));
    }
  }
  return { drafts, view: settingsView(languageId) };
}

// ---- C. review flows and checks -------------------------------------------------------------

async function setLanguageFlow(c: Ctx): Promise<Outcome> {
  const languageId = c.params['languageId']!;
  return { drafts: await flowDrafts(c, languageId, await c.language(languageId), c.body as FlowChoice), view: settingsView(languageId) };
}

async function updateLanguageChecks(c: Ctx): Promise<Outcome> {
  const b = c.body as {
    kinds?: { kindId: string; name: string; description?: string; usualReviewer?: string; withholdsContext?: boolean }[];
    helps?: { kindId: string; itemId?: string; materialId?: string; linked: boolean }[];
    shows?: { kindId: string; what: Parameters<typeof checkShowsSpecs>[1]['what']; shown: boolean; from?: string }[];
    stepLinks?: { stepId: string; allowed: boolean }[];
  };
  const languageId = c.params['languageId']!;
  const state = await c.language(languageId);
  const to = inLanguage(languageId);
  const drafts: Draft[] = [];
  const known = new Map(deriveKinds(state).map((k) => [k.id, k]));
  // A check this request adds can take its helps and what it shows in the same request.
  const named = new Set([...known.keys(), ...(b.kinds ?? []).map((k) => k.kindId)]);
  const check = (kindId: string, orRecord = false) => {
    if (!named.has(kindId) && !(orRecord && kindId === RECORD_STEP)) refuse(404, 'no_check', `This language has no check "${kindId}".`);
  };
  // The checks as this request leaves them: what a check shows when nothing says follows from whether it withholds context.
  const defined: LanguageState['reviewKinds'] = {};
  for (const [i, k] of (b.kinds ?? []).entries()) {
    if (k.kindId === RECORD_STEP) refuse(400, 'bad_request', `"${RECORD_STEP}" is the step that records a version, not a check.`);
    const was = known.get(k.kindId);
    const next = {
      kindId: k.kindId, name: k.name.trim(), description: k.description?.trim() ?? was?.description ?? '', usualReviewer: k.usualReviewer?.trim() ?? was?.usualReviewer ?? '',
      withholdsContext: k.withholdsContext ?? was?.withholdsContext ?? false
    };
    if (was && was.name === next.name && was.description === next.description && was.usualReviewer === next.usualReviewer && !!was.withholdsContext === next.withholdsContext) continue;
    defined[k.kindId] = {
      value: { id: k.kindId, name: next.name, description: next.description, usualReviewer: next.usualReviewer, ...(next.withholdsContext ? { withholdsContext: true } : {}), ...(was?.produces ? { produces: was.produces } : {}) },
      hlc: state.reviewKinds[k.kindId]?.hlc ?? ('' as LanguageState['reviewKinds'][string]['hlc']), eventId: ''
    };
    drafts.push(...cmd(state).defineKind({
      commandId: `${c.commandId}-k${i}`, kindId: next.kindId, name: next.name, description: next.description, usualReviewer: next.usualReviewer,
      ...(next.withholdsContext ? { withholdsContext: true } : {}), ...(was?.produces ? { produces: was.produces } : {})
    }).map(to));
  }
  const after: LanguageState = Object.keys(defined).length ? { ...state, reviewKinds: { ...state.reviewKinds, ...defined } } : state;
  for (const [i, h] of (b.helps ?? []).entries()) {
    check(h.kindId);
    if ((h.itemId === undefined) === (h.materialId === undefined)) refuse(400, 'bad_request', `"helps[${i}]" needs "itemId" or "materialId", one of the two.`);
    if (h.itemId !== undefined) itemOf(c, h.itemId, 'material');
    else if (!state.materials[h.materialId!]) refuse(404, 'no_material', `This language has no material "${h.materialId}".`);
    const help = h.itemId !== undefined ? { itemId: h.itemId } : { materialId: h.materialId! };
    drafts.push(...checkHelpSpecs(state, { commandId: `${c.commandId}-h${i}`, kindId: h.kindId, help, linked: h.linked }).map(to));
  }
  for (const [i, s] of (b.shows ?? []).entries()) {
    check(s.kindId, true);
    if (s.from !== undefined) {
      if (s.what !== 'notes' && s.what !== 'earlier') refuse(400, 'bad_request', `"shows[${i}].from" goes with notes and earlier only.`);
      check(s.from, true);
    }
    drafts.push(...checkShowsSpecs(after, { commandId: `${c.commandId}-s${i}`, kindId: s.kindId, what: s.what, shown: s.shown, ...(s.from !== undefined ? { from: s.from } : {}) }).map(to));
  }
  const steps = deriveFlow(state).steps;
  for (const l of b.stepLinks ?? []) {
    const step = steps.find((s) => s.id === l.stepId) ?? refuse(404, 'no_step', `This language's review flow has no step "${l.stepId}".`);
    if (stepAllowsLinks(state, step) !== l.allowed) drafts.push(to({ type: 'v1.FlowStepLinksSet', payload: { stepId: l.stepId, allowed: l.allowed } }));
  }
  return { drafts, view: settingsView(languageId) };
}

// ---- D. reference material -------------------------------------------------------------------

async function updateLanguageReference(c: Ctx): Promise<Outcome> {
  const b = c.body as { language?: string; alsoLanguages?: { add?: string[]; remove?: string[] }; items?: { itemId: string; state: 'recommended' | 'hidden' | 'inherit' }[] };
  const languageId = c.params['languageId']!;
  const state = await c.language(languageId);
  const to = inLanguage(languageId);
  const drafts: Draft[] = [];
  const reads = state.referenceLanguage?.value ?? languageInfo(c.org, languageId)!.sourceCode;
  if (b.language !== undefined && b.language !== reads) drafts.push(to({ type: 'v1.ReferenceLanguageSet', payload: { language: b.language } }));
  const added = (language: string) => state.referenceLanguagesAdded?.[language]?.value === true;
  for (const language of b.alsoLanguages?.add ?? []) if (!added(language)) drafts.push(to({ type: 'v1.ReferenceLanguageAdded', payload: { language, added: true } }));
  for (const language of b.alsoLanguages?.remove ?? []) if (added(language)) drafts.push(to({ type: 'v1.ReferenceLanguageAdded', payload: { language, added: false } }));
  for (const it of b.items ?? []) {
    itemOf(c, it.itemId, 'material');
    if ((state.languageReferences[it.itemId]?.value ?? 'inherit') !== it.state) drafts.push(to({ type: 'v1.ReferenceSet', payload: { itemId: it.itemId, state: it.state } }));
  }
  return { drafts, view: settingsView(languageId) };
}

async function passageOf(c: Ctx): Promise<{ languageId: string; unitId: string; state: LanguageState }> {
  const languageId = c.params['languageId']!;
  const unitId = c.params['unitId']!;
  if (!(await c.language(languageId)).units[unitId]) refuse(404, 'no_passage', `This language has no passage or book "${unitId}".`);
  return { languageId, unitId, state: await c.passage(languageId, unitId) };
}

async function getPassageReference(c: Ctx): Promise<Outcome> {
  const { unitId, state } = await passageOf(c);
  return { drafts: [], view: () => passageLinksOut(state, unitId) };
}

async function updatePassageReference(c: Ctx): Promise<Outcome> {
  const b = c.body as { items: { itemId: string; linked: boolean }[] };
  const { languageId, unitId, state } = await passageOf(c);
  const drafts: Draft[] = [];
  for (const it of b.items) {
    itemOf(c, it.itemId, 'material');
    if (state.passageLinks[unitId]?.[it.itemId]?.value !== it.linked) drafts.push({ streamId: languageId, type: 'v1.PassageReferenceLinked', payload: { unitId, itemId: it.itemId, linked: it.linked } });
  }
  return { drafts, view: async (a) => ({ reference: passageLinksOut(await a.passage(languageId, unitId), unitId) }) };
}

const materialResult = (languageId: string, materialId: string) => async (a: After) => {
  const m = materialView(await a.language(languageId), materialId);
  return { material: m ? materialOut(m) : null };
};

async function addMaterial(c: Ctx): Promise<Outcome> {
  const b = c.body as { kind: string; title: string; unitId?: string; kindId?: string; fields?: { fieldId: string; text: string }[] };
  const languageId = c.params['languageId']!;
  const state = await c.language(languageId);
  if (b.unitId !== undefined && !state.units[b.unitId]) refuse(404, 'no_passage', `This language has no passage or book "${b.unitId}".`);
  if (b.kindId !== undefined && !deriveKinds(state).some((k) => k.id === b.kindId)) refuse(404, 'no_check', `This language has no check "${b.kindId}".`);
  const materialId = `${b.kind}-${c.seed}`;
  // A material's scope names its check as stepId (core MaterialScope).
  const scope = { ...(b.unitId !== undefined ? { unitId: b.unitId } : {}), ...(b.kindId !== undefined ? { stepId: b.kindId } : {}) };
  const drafts = state.materials[materialId] ? []
    : cmd(state).defineMaterial({ commandId: `${c.commandId}-m`, materialId, kind: b.kind, title: b.title, scope, ...(b.fields ? { fields: b.fields } : {}) }).map(inLanguage(languageId));
  return { drafts, view: materialResult(languageId, materialId) };
}

async function updateMaterial(c: Ctx): Promise<Outcome> {
  const b = c.body as { fields?: { fieldId: string; text: string }[]; locked?: boolean };
  const languageId = c.params['languageId']!;
  const materialId = c.params['materialId']!;
  const state = await c.language(languageId);
  const m = state.materials[materialId] ?? refuse(404, 'no_material', `This language has no material "${materialId}".`);
  const to = inLanguage(languageId);
  const drafts: Draft[] = [];
  const fields = (b.fields ?? []).filter((f) => (m.fields[f.fieldId]?.value.text ?? '') !== f.text);
  // The app lets only people who manage reference material change a locked one; nothing below it holds that, so this does.
  if (fields.length && m.locked.value === true && !privilegesFor(c.org, c.grant.profileId, languageId).has('manage_reference')) {
    refuse(403, 'locked', 'This material is locked: only people who manage reference material can change it.');
  }
  if (fields.length) drafts.push(...cmd(state).setMaterialFields({ commandId: `${c.commandId}-m`, materialId, fields }).map(to));
  if (b.locked !== undefined && b.locked !== (m.locked.value === true)) drafts.push(...cmd(state).lockMaterial({ commandId: `${c.commandId}-l`, materialId, locked: b.locked }).map(to));
  return { drafts, view: materialResult(languageId, materialId) };
}

// ---- E. key words -----------------------------------------------------------------------------

async function listKeyWords(c: Ctx): Promise<Outcome> {
  const languageId = c.params['languageId']!;
  await c.language(languageId);
  const limit = c.query['limit'] === undefined ? KEY_WORDS_PAGE : Number(c.query['limit']);
  if (!Number.isInteger(limit) || limit < 1 || limit > KEY_WORDS_PAGE_MAX) refuse(400, 'bad_request', `"limit" must be a whole number from 1 to ${KEY_WORDS_PAGE_MAX}.`);
  const after = c.query['after'] === undefined ? 0 : Number(c.query['after']);
  if (!Number.isInteger(after) || after < 0) refuse(400, 'bad_request', '"after" must be the nextAfter of the page before.');
  return {
    drafts: [],
    view: async (a) => {
      const state = await a.language(languageId);
      return { ...keyWordsPage(state, after, limit), fields: fieldsOut(a.org, state) };
    }
  };
}

const noKeyWord = (termId: string) => refuse(404, 'no_key_word', `This language has no key word "${termId}".`);

async function getKeyWord(c: Ctx): Promise<Outcome> {
  const languageId = c.params['languageId']!;
  const termId = c.params['termId']!;
  const found = keyWordOf(await c.language(languageId), termId) ?? noKeyWord(termId);
  return { drafts: [], view: () => found };
}

const keyWordResult = (languageId: string, termId: string) => async (a: After) => ({ keyWord: keyWordOf(await a.language(languageId), termId) });

async function addKeyWord(c: Ctx): Promise<Outcome> {
  const b = c.body as { term: string; meaning?: string; unitIds?: string[]; way?: string; context?: string; note?: string };
  const languageId = c.params['languageId']!;
  const state = await c.language(languageId);
  for (const unitId of b.unitIds ?? []) if (!state.units[unitId]) refuse(404, 'no_passage', `This language has no passage or book "${unitId}".`);
  if (b.context !== undefined && b.way === undefined) refuse(400, 'bad_request', '"context" goes with "way".');
  const termId = `kt-${c.seed}`;
  const drafts = cmd(state).defineKeyTerm({
    commandId: `${c.commandId}-kw`, termId, term: b.term, gloss: b.meaning ?? '', unitScope: b.unitIds ?? [],
    ...(b.way !== undefined ? { rendering: b.way } : {}), ...(b.context !== undefined ? { context: b.context } : {}), note: b.note?.trim() || 'Added through the API.'
  }).map(inLanguage(languageId));
  return { drafts, view: keyWordResult(languageId, termId) };
}

async function updateKeyWord(c: Ctx): Promise<Outcome> {
  const b = c.body as {
    ways?: { way: string; context?: string; insteadOf?: string; unitIds?: string[] }[]; note?: string; values?: { fieldId: string; value: string }[];
    items?: { fieldId: string; item: string; on: boolean }[]; links?: { sharedTermId: string; linked: boolean }[]; linkNotes?: { sharedTermId: string; text: string }[];
  };
  const languageId = c.params['languageId']!;
  const termId = c.params['termId']!;
  const state = await c.language(languageId);
  const word = keyTermView(state, termId);
  if (!word || word.term === '') return noKeyWord(termId);
  const to = inLanguage(languageId);
  const drafts: Draft[] = [];
  const note = b.note?.trim();
  // A way may be said instead of an older one: the passages named get a key mark (docs/decisions/2026-12-02-key-word-change-flags.md).
  const same = (w: { way: string; context?: string }) => word.renderings.find((r) => r.rendering === w.way.trim() && r.context === (w.context?.trim() ?? ''));
  for (const w of b.ways ?? []) {
    if (w.unitIds !== undefined && w.insteadOf === undefined) refuse(400, 'bad_request', '"unitIds" goes with "insteadOf".');
    if (w.insteadOf === undefined) continue;
    if (!word.renderings.some((r) => r.renderingId === w.insteadOf) && !word.adjustments.some((a) => a.adjustmentId === w.insteadOf)) {
      refuse(404, 'no_way', `This key word has no way "${w.insteadOf}".`);
    }
    if (same(w)?.renderingId === w.insteadOf) refuse(400, 'bad_request', 'A way cannot be said instead of itself.');
    for (const unitId of w.unitIds ?? []) if (!state.units[unitId]) refuse(404, 'no_passage', `This language has no passage "${unitId}".`);
  }
  const ways = (b.ways ?? []).filter((w) => !same(w));
  for (const [i, w] of ways.entries()) {
    drafts.push(...cmd(state).adjustKeyTermRendering({
      commandId: `${c.commandId}-w${i}`, termId, rendering: w.way, ...(w.context !== undefined ? { context: w.context } : {}), note: note || 'Added through the API.',
      ...(w.insteadOf !== undefined ? { replacesWordId: w.insteadOf, unitIds: w.unitIds ?? [] } : {})
    }).map(to));
  }
  // A way already there, said instead of an older one from now on.
  for (const [i, w] of (b.ways ?? []).entries()) {
    const there = same(w);
    if (!there || w.insteadOf === undefined) continue;
    drafts.push(...cmd(state).replaceKeyWord({
      commandId: `${c.commandId}-r${i}`, termId, wordId: there.renderingId, replacedWordId: w.insteadOf, replaced: true, unitIds: w.unitIds ?? []
    }).map(to));
  }
  if (note && !(b.ways ?? []).length) drafts.push(...cmd(state).adjustKeyTermRendering({ commandId: `${c.commandId}-n`, termId, note }).map(to));

  const fields = new Map(keyTermFieldsFor(c.org.keyTermFields, state.keyTermFields ?? { defs: {}, shown: {} }).map((f) => [f.fieldId, f]));
  const fieldOf = (fieldId: string) => fields.get(fieldId) ?? refuse(404, 'no_field', `This language's key words have no field "${fieldId}".`);
  const choices = (f: ReturnType<typeof fieldOf>) => (f.fieldId === 'status' ? [...KEY_TERM_STATUSES] : f.options.map((o) => o.optionId));
  for (const [i, v] of (b.values ?? []).entries()) {
    const f = fieldOf(v.fieldId);
    const value = v.value.trim();
    if (f.kind !== 'text' && f.kind !== 'choice' && f.kind !== 'yesNo') refuse(400, 'wrong_field', `"${v.fieldId}" does not hold one value. Use "items" for a field that holds several.`);
    const allowed = f.kind === 'yesNo' ? [...YES_NO] : f.kind === 'choice' ? choices(f) : null;
    if (allowed && value !== '' && !(allowed as string[]).includes(value)) refuse(400, 'bad_request', `"${v.fieldId}" must be one of ${allowed.join(', ')}, or empty.`);
    drafts.push(...cmd(state).setKeyTermValue({ commandId: `${c.commandId}-v${i}`, termId, fieldId: v.fieldId, value }).map(to));
  }
  for (const [i, it] of (b.items ?? []).entries()) {
    const f = fieldOf(it.fieldId);
    const item = it.item.trim();
    if (f.kind !== 'choices' && f.kind !== 'words' && f.kind !== 'forms') refuse(400, 'wrong_field', `"${it.fieldId}" does not hold several items. Use "values" for a field that holds one.`);
    if (it.on && f.kind === 'choices' && !choices(f).includes(item)) refuse(400, 'bad_request', `"${it.fieldId}" must be one of ${choices(f).join(', ')}.`);
    if (it.on && f.kind === 'words' && (item === termId || !state.keyTerms[item]?.term)) refuse(404, 'no_key_word', `"${it.fieldId}" links to other key words of this language, and it has none with the id "${item}".`);
    drafts.push(...cmd(state).setKeyTermItem({ commandId: `${c.commandId}-i${i}`, termId, fieldId: it.fieldId, item, on: it.on }).map(to));
  }
  const linked = new Set(languageLinksOf(state.sharedLinks, termId).map((l) => l.termId));
  for (const [i, l] of (b.links ?? []).entries()) {
    if (l.linked && !sharedKeyTerm(c.org.sharedKeyTerms, l.sharedTermId)) refuse(404, 'no_key_word', `The organization shares no key word "${l.sharedTermId}".`);
    drafts.push(...cmd(state).linkSharedKeyTerm({ commandId: `${c.commandId}-l${i}`, termId, sharedTermId: l.sharedTermId, linked: l.linked }).map(to));
    if (l.linked) linked.add(l.sharedTermId);
    else linked.delete(l.sharedTermId);
  }
  for (const [i, n] of (b.linkNotes ?? []).entries()) {
    if (!linked.has(n.sharedTermId)) refuse(409, 'not_linked', `This key word is not linked to "${n.sharedTermId}". Link them first ("links").`);
    drafts.push(...cmd(state).noteKeyTermLink({ commandId: `${c.commandId}-ln${i}`, termId, sharedTermId: n.sharedTermId, text: n.text }).map(to));
  }
  return { drafts, view: keyWordResult(languageId, termId) };
}

interface FieldChanges<Show> {
  add?: { fieldId?: string; name: string; kind: KeyTermFieldKind; options?: { optionId?: string; label: string }[] }[];
  rename?: { fieldId: string; name: string }[];
  options?: { fieldId: string; optionId?: string; label: string; removed?: boolean }[];
  show?: Show[];
}

/** A new field's id and its choices' ids, made from the seed when the request names none, so a retry names the same ones. */
function newField(c: Ctx, i: number, a: NonNullable<FieldChanges<unknown>['add']>[number], taken: (fieldId: string) => boolean) {
  const fieldId = a.fieldId ?? `f-${c.seed.slice(0, 12)}-${i}`;
  if (!KEY_TERM_FIELD_ID.test(fieldId) || RESERVED_KEY_TERM_FIELD_IDS.includes(fieldId)) refuse(400, 'bad_request', `"${fieldId}" cannot be a field's id.`);
  if (taken(fieldId)) refuse(409, 'field_exists', `There is a field "${fieldId}" already. Use "rename" or "options" to change it.`);
  if ((a.kind === 'text' || a.kind === 'words') && a.options?.length) refuse(400, 'bad_request', `A ${a.kind} field has no choices: leave "options" out.`);
  const options = (a.options ?? []).map((o, j) => ({ optionId: o.optionId ?? `o${j + 1}`, label: o.label }));
  if (new Set(options.map((o) => o.optionId)).size !== options.length) refuse(400, 'bad_request', `The choices of "${fieldId}" repeat an id.`);
  return { fieldId, options };
}

async function updateKeyWordFields(c: Ctx): Promise<Outcome> {
  const b = c.body as FieldChanges<{ fieldId: string; state: KeyTermFieldLanguageSay }>;
  const languageId = c.params['languageId']!;
  const state = await c.language(languageId);
  const to = inLanguage(languageId);
  const drafts: Draft[] = [];
  const own = state.keyTermFields?.defs ?? {};
  const added = new Set<string>();
  for (const [i, a] of (b.add ?? []).entries()) {
    const { fieldId, options } = newField(c, i, a, (id) => !!own[id]?.kind.value || !!c.org.keyTermFields?.defs[id]?.kind.value || added.has(id));
    added.add(fieldId);
    drafts.push(...cmd(state).defineKeyTermField({ commandId: `${c.commandId}-a${i}`, fieldId, name: a.name, kind: a.kind, options }).map(to));
  }
  const ownField = (fieldId: string) => {
    if (!own[fieldId]?.kind.value) refuse(404, 'no_field', `"${fieldId}" is not a field this language added. The organization's fields change at PATCH /key-word-fields.`);
  };
  for (const [i, r] of (b.rename ?? []).entries()) {
    ownField(r.fieldId);
    drafts.push(...cmd(state).renameKeyTermField({ commandId: `${c.commandId}-r${i}`, fieldId: r.fieldId, name: r.name }).map(to));
  }
  for (const [i, o] of (b.options ?? []).entries()) {
    ownField(o.fieldId);
    const optionId = o.optionId ?? `o-${c.seed.slice(0, 8)}-${i}`;
    const was = own[o.fieldId]!.options[optionId]?.value;
    if (was && was.label === o.label.trim() && was.removed === (o.removed ?? false)) continue;
    drafts.push(...cmd(state).setKeyTermFieldOption({ commandId: `${c.commandId}-o${i}`, fieldId: o.fieldId, optionId, label: o.label, removed: o.removed ?? false }).map(to));
  }
  const fields = new Set([...keyTermFieldsFor(c.org.keyTermFields, state.keyTermFields ?? { defs: {}, shown: {} }).map((f) => f.fieldId), ...added]);
  for (const [i, s] of (b.show ?? []).entries()) {
    if (!fields.has(s.fieldId)) refuse(404, 'no_field', `This language's key words have no field "${s.fieldId}".`);
    if ((state.keyTermFields?.shown[s.fieldId]?.value ?? 'inherit') === s.state) continue;
    drafts.push(...cmd(state).showKeyTermField({ commandId: `${c.commandId}-s${i}`, fieldId: s.fieldId, state: s.state }).map(to));
  }
  return { drafts, view: async (a) => ({ fields: fieldsOut(a.org, await a.language(languageId)) }) };
}

async function listSharedKeyWords(): Promise<Outcome> {
  return { drafts: [], view: (a) => ({ keyWords: sharedKeyWordsOut(a.org), fields: fieldsOut(a.org, null) }) };
}

const sharedResult = (termId: string) => (a: After) => ({ keyWord: sharedKeyWordOf(a.org, termId) });

async function addSharedKeyWord(c: Ctx): Promise<Outcome> {
  const b = c.body as { language: string; term: string; meaning?: string };
  const term = b.term.trim();
  if (!term) refuse(400, 'bad_request', '"term" must not be empty.');
  const termId = `sk-${c.seed}`;
  const drafts = sharedKeyTerm(c.org.sharedKeyTerms, termId) ? [] : [org('v1.OrgKeyTermDefined', { termId, language: b.language, term, gloss: (b.meaning ?? '').trim() })];
  return { drafts, view: sharedResult(termId) };
}

async function updateSharedKeyWord(c: Ctx): Promise<Outcome> {
  const b = c.body as { term?: string; meaning?: string; archived?: boolean; links?: { termId: string; linked: boolean }[]; linkNotes?: { termId: string; text: string }[] };
  const termId = c.params['termId']!;
  const word = sharedKeyTerm(c.org.sharedKeyTerms, termId) ?? refuse(404, 'no_key_word', `The organization shares no key word "${termId}".`);
  const drafts: Draft[] = [];
  const term = b.term?.trim() ?? word.term;
  const gloss = b.meaning?.trim() ?? word.gloss;
  // A word that is only said keeps an empty term (docs/decisions/2026-12-03-shared-key-words-are-recorded.md).
  if (!term && !word.recording) refuse(400, 'bad_request', '"term" must not be empty.');
  if (term !== word.term || gloss !== word.gloss) drafts.push(org('v1.OrgKeyTermDefined', { termId, language: word.language, term, gloss }));
  if (b.archived !== undefined && b.archived !== word.archived) drafts.push(org('v1.OrgKeyTermArchived', { termId, archived: b.archived }));
  const linked = new Set(sharedLinksOf(c.org.sharedKeyTerms, termId).map((l) => l.termId));
  for (const l of b.links ?? []) {
    if (l.linked) {
      const other = sharedKeyTerm(c.org.sharedKeyTerms, l.termId) ?? refuse(404, 'no_key_word', `The organization shares no key word "${l.termId}".`);
      // A link joins two words in two languages (docs/decisions/2026-11-30-shared-key-words.md).
      if (other.termId === termId || other.language === word.language) refuse(400, 'same_language', 'A link joins two shared words in two languages.');
    }
    if (linked.has(l.termId) !== l.linked) drafts.push(org('v1.OrgKeyTermLinked', { termId, otherTermId: l.termId, linked: l.linked }));
    if (l.linked) linked.add(l.termId);
    else linked.delete(l.termId);
  }
  for (const [i, n] of (b.linkNotes ?? []).entries()) {
    if (!linked.has(n.termId)) refuse(409, 'not_linked', `This shared word is not linked to "${n.termId}". Link them first ("links").`);
    drafts.push(org('v1.OrgKeyTermLinkNoted', { noteId: `${c.commandId}-n${i}`, termId, otherTermId: n.termId, text: n.text.trim() }));
  }
  return { drafts, view: sharedResult(termId) };
}

async function updateSharedKeyWordFields(c: Ctx): Promise<Outcome> {
  const b = c.body as FieldChanges<{ fieldId: string; shown: boolean }>;
  const drafts: Draft[] = [];
  const defs = c.org.keyTermFields?.defs ?? {};
  const added = new Set<string>();
  for (const [i, a] of (b.add ?? []).entries()) {
    const { fieldId, options } = newField(c, i, a, (id) => !!defs[id]?.kind.value || added.has(id));
    const name = a.name.trim();
    if (!name) refuse(400, 'bad_request', 'Name the field.');
    added.add(fieldId);
    drafts.push(org('v1.OrgKeyTermFieldDefined', { fieldId, name, kind: a.kind }));
    for (const o of options.filter((x) => x.label.trim())) drafts.push(org('v1.OrgKeyTermFieldOptionSet', { fieldId, optionId: o.optionId, label: o.label.trim(), removed: false }));
  }
  const def = (fieldId: string) => {
    const d = defs[fieldId];
    return d && d.kind.value !== '' ? d : refuse(404, 'no_field', `"${fieldId}" is not a field the organization added.`);
  };
  for (const r of b.rename ?? []) {
    const d = def(r.fieldId);
    const name = r.name.trim();
    if (!name) refuse(400, 'bad_request', 'Name the field.');
    if (name !== d.name.value) drafts.push(org('v1.OrgKeyTermFieldDefined', { fieldId: r.fieldId, name, kind: d.kind.value }));
  }
  for (const [i, o] of (b.options ?? []).entries()) {
    const d = def(o.fieldId);
    const optionId = o.optionId ?? `o-${c.seed.slice(0, 8)}-${i}`;
    const label = o.label.trim();
    if (!label) refuse(400, 'bad_request', 'Name the choice.');
    const was = d.options[optionId]?.value;
    if (was && was.label === label && was.removed === (o.removed ?? false)) continue;
    drafts.push(org('v1.OrgKeyTermFieldOptionSet', { fieldId: o.fieldId, optionId, label, removed: o.removed ?? false }));
  }
  const fields = new Map(keyTermFieldsFor(c.org.keyTermFields, null).map((f) => [f.fieldId, f]));
  for (const s of b.show ?? []) {
    const f = fields.get(s.fieldId);
    if (!f && !added.has(s.fieldId)) refuse(404, 'no_field', `The organization's key words have no field "${s.fieldId}".`);
    if ((f?.orgShown ?? true) !== s.shown) drafts.push(org('v1.OrgKeyTermFieldShown', { fieldId: s.fieldId, shown: s.shown }));
  }
  return { drafts, view: (a) => ({ fields: fieldsOut(a.org, null) }) };
}

/** What runs each operation of adminOps.ts, by its id. */
export const HANDLERS: Readonly<Record<string, (c: Ctx) => Promise<Outcome>>> = {
  listLibrary, getLibraryItem, createLibraryItem, publishLibraryVersion, updateLibraryItem,
  addLanguage, updateLanguage, listClusters, createCluster, updateCluster,
  getLanguageSettings, setLanguageTemplate, updateLanguageTemplate, setLanguageFlow, updateLanguageChecks,
  updateLanguageReference, getPassageReference, updatePassageReference, addMaterial, updateMaterial,
  listKeyWords, getKeyWord, addKeyWord, updateKeyWord, updateKeyWordFields,
  listSharedKeyWords, addSharedKeyWord, updateSharedKeyWord, updateSharedKeyWordFields
};
