import { TEAM_KEY } from '../scripts/linear-client.mjs';
import { errorClassOf } from './jobRuns';
import type { Fetch } from './youtube';

/**
 * The copy of every Linear issue of the LangQuest Next team into the database
 * (docs/issues-plan.md step 1, migration 20261221233000_issues_copy.sql), run
 * by server/issuesCopy.ts. Pure: tests drive it with a Linear and a database
 * of their own.
 *
 * A run reads, from Linear's GraphQL API, the issues and the comments Linear
 * changed since the last whole run (all of them the first time), page by page;
 * an issue's links, relations and history come with it, and the rest of a long
 * list in more calls. Then it reads each file on uploads.linear.app that the
 * copied text names and the database lacks. A query must stay under Linear's
 * 10,000 points: a page of 10 issues costs about 4,000, and a page Linear
 * calls too complex is asked again at half the size.
 */

/** Issues a call. */
export const ISSUES_PAGE = 10;
/** Items of each list an issue's call brings (labels, links, relations, history); the rest come in more calls. */
export const NESTED = 20;
/** Items a call for the rest of a list, and comments a call. */
export const MORE = 100;
/** The largest file the copy keeps (ops.issue_files). */
export const FILE_MAX_BYTES = 20 * 1024 * 1024;
/** Files a run reads at most; the rest wait for the next. */
export const FILES_A_RUN = 400;
/** The next run starts this long before this one did, for clocks that differ and changes made while it read. */
export const SINCE_MARGIN_MS = 10 * 60_000;

const NAME = '{ name }';
const PAGE_INFO = 'pageInfo { hasNextPage endCursor }';
const LINK = `id url title subtitle sourceType createdAt creator ${NAME}`;
const RELATION = 'id type relatedIssue { identifier }';
const INVERSE = 'id type issue { identifier }';
const EVENT = `id createdAt actor ${NAME} botActor ${NAME} fromState ${NAME} toState ${NAME} fromAssignee ${NAME} toAssignee ${NAME}
  fromTitle toTitle fromPriority toPriority fromEstimate toEstimate fromDueDate toDueDate addedLabels ${NAME} removedLabels ${NAME}
  updatedDescription archived`;

/** The lists an issue holds that can be longer than one call brings. */
const LISTS = { attachments: LINK, relations: RELATION, inverseRelations: INVERSE, history: EVENT } as const;
type ListName = keyof typeof LISTS;

const ISSUE = `id identifier number title description priority estimate dueDate trashed createdAt updatedAt startedAt completedAt
  canceledAt archivedAt state { name type } assignee ${NAME} creator ${NAME} botActor ${NAME} parent { identifier } project ${NAME}
  labels(first: 50) { nodes { name } }
  ${Object.entries(LISTS).map(([list, fields]) => `${list}(first: ${NESTED}) { ${PAGE_INFO} nodes { ${fields} } }`).join('\n  ')}`;

export const ISSUES_QUERY = `query IssuesCopy($filter: IssueFilter, $first: Int!, $after: String) {
  issues(filter: $filter, first: $first, after: $after, includeArchived: true) { ${PAGE_INFO} nodes { ${ISSUE} } }
}`;

export const COMMENTS_QUERY = `query CommentsCopy($filter: CommentFilter, $first: Int!, $after: String) {
  comments(filter: $filter, first: $first, after: $after, includeArchived: true) {
    ${PAGE_INFO}
    nodes { id body createdAt updatedAt editedAt archivedAt issue { number } parent { id } user ${NAME} botActor ${NAME} externalUser ${NAME} }
  }
}`;

/** The call for the rest of one list of one issue. */
export const moreQuery = (list: ListName) => `query IssueMore($id: String!, $first: Int!, $after: String) {
  issue(id: $id) { ${list}(first: $first, after: $after) { ${PAGE_INFO} nodes { ${LISTS[list]} } } }
}`;

interface Named { name?: string | null }
interface Page<T> { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: T[] }
export interface LinearLink { id: string; url: string; title?: string | null; subtitle?: string | null; sourceType?: string | null; createdAt: string; creator?: Named | null }
export interface LinearRelation { id: string; type: string; relatedIssue?: { identifier: string } | null }
export interface LinearInverse { id: string; type: string; issue?: { identifier: string } | null }
export interface LinearEvent {
  id: string; createdAt: string; actor?: Named | null; botActor?: Named | null; fromState?: Named | null; toState?: Named | null;
  fromAssignee?: Named | null; toAssignee?: Named | null; fromTitle?: string | null; toTitle?: string | null;
  fromPriority?: number | null; toPriority?: number | null; fromEstimate?: number | null; toEstimate?: number | null;
  fromDueDate?: string | null; toDueDate?: string | null; addedLabels?: Named[] | null; removedLabels?: Named[] | null;
  updatedDescription?: boolean | null; archived?: boolean | null;
}
export interface LinearIssue {
  id: string; identifier: string; number: number; title: string; description?: string | null; priority?: number | null;
  estimate?: number | null; dueDate?: string | null; trashed?: boolean | null; createdAt: string; updatedAt: string;
  startedAt?: string | null; completedAt?: string | null; canceledAt?: string | null; archivedAt?: string | null;
  state: { name: string; type: string }; assignee?: Named | null; creator?: Named | null; botActor?: Named | null;
  parent?: { identifier: string } | null; project?: Named | null; labels?: { nodes: Named[] } | null;
  attachments: Page<LinearLink>; relations: Page<LinearRelation>; inverseRelations: Page<LinearInverse>; history: Page<LinearEvent>;
}
export interface LinearComment {
  id: string; body?: string | null; createdAt: string; updatedAt: string; editedAt?: string | null; archivedAt?: string | null;
  issue?: { number: number } | null; parent?: { id: string } | null; user?: Named | null; botActor?: Named | null; externalUser?: Named | null;
}

/** The rows the database's doors take (public.ops_issues_copy, public.ops_issue_comments_copy). */
export interface IssueRow {
  number: number; linear_id: string; title: string; description: string; state: string; state_type: string; priority: number;
  estimate: number | null; assignee: string | null; creator: string | null; labels: string[]; parent: string | null;
  linear_project: string | null; due_date: string | null; trashed: boolean; created_at: string; updated_at: string;
  started_at: string | null; completed_at: string | null; canceled_at: string | null; archived_at: string | null;
  links: { id: string; url: string; title: string | null; subtitle: string | null; source: string | null; author: string | null; created_at: string }[];
  relations: { id: string; from_issue: string; to_issue: string; type: string }[];
  events: {
    id: string; at: string; actor: string | null; from_state: string | null; to_state: string | null; from_assignee: string | null;
    to_assignee: string | null; from_title: string | null; to_title: string | null; from_priority: number | null; to_priority: number | null;
    from_estimate: number | null; to_estimate: number | null; from_due_date: string | null; to_due_date: string | null;
    added_labels: string[]; removed_labels: string[]; description_changed: boolean; archived: boolean;
  }[];
}
export interface CommentRow {
  id: string; issue: number; parent: string | null; author: string | null; body: string; created_at: string; updated_at: string;
  edited_at: string | null; archived_at: string | null;
}

const nameOf = (...who: (Named | null | undefined)[]) => who.find((w) => w?.name)?.name?.slice(0, 200) ?? null;
const names = (list: Named[] | null | undefined) => (list ?? []).map((l) => l.name).filter((n): n is string => !!n);
const priority = (p: number | null | undefined) => (p == null ? null : Math.min(4, Math.max(0, Math.round(p))));

export function issueRow(n: LinearIssue): IssueRow {
  return {
    number: n.number, linear_id: n.id, title: n.title || n.identifier, description: n.description ?? '',
    state: n.state.name, state_type: n.state.type, priority: priority(n.priority) ?? 0, estimate: n.estimate ?? null,
    assignee: nameOf(n.assignee), creator: nameOf(n.creator, n.botActor), labels: names(n.labels?.nodes),
    parent: n.parent?.identifier ?? null, linear_project: n.project?.name?.slice(0, 300) ?? null, due_date: n.dueDate ?? null,
    trashed: !!n.trashed, created_at: n.createdAt, updated_at: n.updatedAt, started_at: n.startedAt ?? null,
    completed_at: n.completedAt ?? null, canceled_at: n.canceledAt ?? null, archived_at: n.archivedAt ?? null,
    links: n.attachments.nodes.map((l) => ({
      id: l.id, url: l.url, title: l.title ?? null, subtitle: l.subtitle ?? null, source: l.sourceType ?? null,
      author: nameOf(l.creator), created_at: l.createdAt
    })),
    relations: [
      ...n.relations.nodes.filter((r) => r.relatedIssue).map((r) => ({ id: r.id, from_issue: n.identifier, to_issue: r.relatedIssue!.identifier, type: r.type })),
      ...n.inverseRelations.nodes.filter((r) => r.issue).map((r) => ({ id: r.id, from_issue: r.issue!.identifier, to_issue: n.identifier, type: r.type }))
    ],
    events: n.history.nodes.map((e) => ({
      id: e.id, at: e.createdAt, actor: nameOf(e.actor, e.botActor), from_state: e.fromState?.name ?? null, to_state: e.toState?.name ?? null,
      from_assignee: nameOf(e.fromAssignee), to_assignee: nameOf(e.toAssignee), from_title: e.fromTitle ?? null, to_title: e.toTitle ?? null,
      from_priority: priority(e.fromPriority), to_priority: priority(e.toPriority), from_estimate: e.fromEstimate ?? null,
      to_estimate: e.toEstimate ?? null, from_due_date: e.fromDueDate ?? null, to_due_date: e.toDueDate ?? null,
      added_labels: names(e.addedLabels), removed_labels: names(e.removedLabels), description_changed: !!e.updatedDescription,
      archived: !!e.archived
    }))
  };
}

/** A comment's row, or null for one on no issue (a comment Linear keeps on one of its documents). */
export function commentRow(c: LinearComment): CommentRow | null {
  if (!c.issue) return null;
  return {
    id: c.id, issue: c.issue.number, parent: c.parent?.id ?? null, author: nameOf(c.user, c.botActor, c.externalUser),
    body: c.body ?? '', created_at: c.createdAt, updated_at: c.updatedAt, edited_at: c.editedAt ?? null, archived_at: c.archivedAt ?? null
  };
}

/** What the run did, counted as it goes, so a run cut short still reports it. Numbers only. */
export interface CopyReport {
  issues: number; comments: number; commentsWaiting: number; calls: number; smaller: number;
  files: number; filesTooBig: number; filesGone: number; filesFailed: number;
  /** 1 when the run read every issue and comment and moved where the next starts. */
  whole: number;
  firstError: string | null;
}
export const freshReport = (): CopyReport => ({
  issues: 0, comments: 0, commentsWaiting: 0, calls: 0, smaller: 0, files: 0, filesTooBig: 0, filesGone: 0, filesFailed: 0, whole: 0, firstError: null
});

/** A file read from uploads.linear.app. */
export type FileGot = { result: 'kept'; type: string; bytes: Uint8Array } | { result: 'too_big'; type: string; size: number } | { result: 'gone' };

export interface CopyDeps {
  /** One Linear GraphQL call: its `data`, or it throws (scripts/linear-client.mjs). */
  gql<T>(query: string, variables: Record<string, unknown>): Promise<T>;
  /** One file on uploads.linear.app by its path; throws when Linear did not answer it. */
  file(path: string): Promise<FileGot>;
  db: {
    since(): Promise<string | null>;
    issues(rows: IssueRow[]): Promise<number>;
    comments(rows: CommentRow[]): Promise<number>;
    filesWanted(limit: number): Promise<string[]>;
    putFile(path: string, got: FileGot): Promise<void>;
    done(since: string, n: Record<string, number>): Promise<void>;
  };
  stopping(): boolean;
  now(): number;
}

/** Linear refused a query as too costly (its 10,000 points). */
export const tooComplex = (e: unknown) => {
  const x = e as { code?: unknown; message?: unknown } | null;
  return /complex/i.test(String(x?.code ?? '')) || /complex/i.test(String(x?.message ?? ''));
};

/** A call that Linear may find too costly: asked again at half the size, down to one item. */
async function sized<T>(d: CopyDeps, r: CopyReport, size: { first: number }, call: (first: number) => Promise<T>): Promise<T> {
  for (;;) {
    try {
      r.calls++;
      return await call(size.first);
    } catch (e) {
      if (!tooComplex(e) || size.first <= 1) throw e;
      size.first = Math.max(1, Math.floor(size.first / 2));
      r.smaller++;
    }
  }
}

/** The rest of one list of one issue, added to the list the issue's call brought. */
async function more<K extends ListName>(d: CopyDeps, r: CopyReport, issueId: string, list: K, page: Page<unknown>): Promise<void> {
  const size = { first: MORE };
  let after = page.pageInfo.endCursor;
  let next = page.pageInfo.hasNextPage;
  while (next) {
    const got = await sized(d, r, size, (first) => d.gql<{ issue: Record<K, Page<unknown>> }>(moreQuery(list), { id: issueId, first, after }));
    const rest = got.issue[list];
    page.nodes.push(...rest.nodes);
    next = rest.pageInfo.hasNextPage;
    after = rest.pageInfo.endCursor;
  }
}

/** Every page of issues the filter gives; each issue whole before its page goes to the database. */
async function copyIssues(d: CopyDeps, r: CopyReport, filter: Record<string, unknown>): Promise<boolean> {
  const size = { first: ISSUES_PAGE };
  let after: string | null = null;
  for (;;) {
    if (d.stopping()) return false;
    const page = (await sized(d, r, size, (first) => d.gql<{ issues: Page<LinearIssue> }>(ISSUES_QUERY, { filter, first, after }))).issues;
    for (const issue of page.nodes) {
      for (const list of Object.keys(LISTS) as ListName[]) await more(d, r, issue.id, list, issue[list] as Page<unknown>);
    }
    if (page.nodes.length) r.issues += await d.db.issues(page.nodes.map(issueRow));
    if (!page.pageInfo.hasNextPage) return true;
    after = page.pageInfo.endCursor;
  }
}

async function copyComments(d: CopyDeps, r: CopyReport, filter: Record<string, unknown>): Promise<boolean> {
  const size = { first: MORE };
  let after: string | null = null;
  for (;;) {
    if (d.stopping()) return false;
    const page = (await sized(d, r, size, (first) => d.gql<{ comments: Page<LinearComment> }>(COMMENTS_QUERY, { filter, first, after }))).comments;
    const rows = page.nodes.map(commentRow).filter((c): c is CommentRow => !!c);
    if (rows.length) {
      const kept = await d.db.comments(rows);
      r.comments += kept;
      r.commentsWaiting += rows.length - kept;
    }
    if (!page.pageInfo.hasNextPage) return true;
    after = page.pageInfo.endCursor;
  }
}

async function copyFiles(d: CopyDeps, r: CopyReport): Promise<void> {
  for (const path of await d.db.filesWanted(FILES_A_RUN)) {
    if (d.stopping()) return;
    try {
      const got = await d.file(path);
      await d.db.putFile(path, got);
      if (got.result === 'kept') r.files++;
      else if (got.result === 'too_big') r.filesTooBig++;
      else r.filesGone++;
    } catch (e) {
      r.filesFailed++;
      r.firstError ??= errorClassOf(e);
    }
  }
}

export const reportNumbers = (r: CopyReport): Record<string, number> => ({
  issues: r.issues, comments: r.comments, comments_waiting: r.commentsWaiting, calls: r.calls, smaller: r.smaller,
  files: r.files, files_too_big: r.filesTooBig, files_gone: r.filesGone, files_failed: r.filesFailed, whole: r.whole
});

/**
 * One run: the issues and comments changed since the last whole run, then
 * where the next starts, then the files the copy still lacks. A comment on an
 * issue made while the run read waits for the next run, which reads both.
 */
export async function copyLinear(d: CopyDeps, r: CopyReport): Promise<void> {
  const started = d.now();
  const since = await d.db.since();
  const changed = since ? { updatedAt: { gte: since } } : {};
  const issuesDone = await copyIssues(d, r, { team: { key: { eq: TEAM_KEY } }, ...changed });
  const commentsDone = issuesDone && await copyComments(d, r, { issue: { team: { key: { eq: TEAM_KEY } } }, ...changed });
  if (issuesDone && commentsDone) {
    r.whole = 1;
    await d.db.done(new Date(started - SINCE_MARGIN_MS).toISOString(), reportNumbers(r));
  }
  await copyFiles(d, r);
}

/** The paths on uploads.linear.app a text names (ops_issue_files_wanted finds the same in the database). */
export function uploadPaths(text: string): string[] {
  return [...new Set([...text.matchAll(/https:\/\/uploads\.linear\.app\/([A-Za-z0-9._~%/-]+)/g)].map((m) => m[1]!).filter((p) => p.length <= 300))];
}

const CONTENT_TYPE = /^[a-z0-9.+-]{1,60}\/[a-z0-9.+-]{1,120}$/i;

/**
 * Reading a file on uploads.linear.app with the API key (Linear's files need
 * it in the Authorization header): kept up to `max` bytes, too big past it
 * (from its length, without reading it), gone when Linear answers 404 or 410.
 * Any other answer throws, and the next run tries again.
 */
export function linearFiles(fetcher: Fetch, key: string, max = FILE_MAX_BYTES) {
  return async (path: string): Promise<FileGot> => {
    const res = await fetcher(`https://uploads.linear.app/${path}`, { headers: { authorization: key } });
    if (res.status === 404 || res.status === 410) {
      await res.body?.cancel();
      return { result: 'gone' };
    }
    if (!res.ok) {
      await res.body?.cancel();
      throw Object.assign(new Error(`linear_file ${res.status}`), { status: res.status });
    }
    const raw = (res.headers.get('content-type') ?? '').split(';')[0]!.trim();
    const type = CONTENT_TYPE.test(raw) ? raw.toLowerCase() : 'application/octet-stream';
    const length = Number(res.headers.get('content-length') ?? NaN);
    if (Number.isFinite(length) && length > max) {
      await res.body?.cancel();
      return { result: 'too_big', type, size: length };
    }
    const bytes = new Uint8Array(await res.arrayBuffer());
    return bytes.byteLength > max ? { result: 'too_big', type, size: bytes.byteLength } : { result: 'kept', type, bytes };
  };
}
