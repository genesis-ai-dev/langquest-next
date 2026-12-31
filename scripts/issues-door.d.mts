// Types for scripts/issues-door.mjs, which is plain Node so that workflows run it before `npm ci`.
export declare const ISSUES_API: string;
export declare const ISSUES_AUDIENCE: string;
export declare function issueUrl(issue: string): string;
export declare const ISSUE_STATES: string[];
export declare const ISSUE_STATE_KINDS: { name: string; type: string; position: number }[];
export declare function fieldsOf(input: Record<string, unknown>): IssueFields;
export declare function changeOf(input: Record<string, unknown>): IssueChange;
export declare class IssuesError extends Error {
  constructor(message: string, status: number);
  readonly status: number;
}
export interface DoorIssue {
  issue: string; number: number; title: string; state: string; stateType: string; closed: boolean; priority: number;
  assignee: string | null; creator: string | null; labels: string[]; parent: string | null; createdAt: string; updatedAt: string;
  startedAt: string | null; closedAt: string | null; description?: string;
  /** From get: each comment whole; from list with `comments`: author, body and time. */
  comments?: { id?: string; author: string | null; body: string; at: string; parent?: string | null }[];
  /** From get: each link; from list with `links`: the addresses. */
  links?: ({ url: string; title: string | null; source: string | null; at: string } | string)[];
  relations?: { from: string; to: string; type: string }[];
}
export interface IssueFilter {
  issues?: string[]; states?: string[]; open?: boolean; openOrSince?: string; label?: string; title?: string; titleStarts?: string; since?: string;
  /** Adds the text; the comments, oldest first; the links' addresses. */
  full?: boolean; comments?: boolean; links?: boolean; limit?: number;
}
export interface IssueFields { title: string; description?: string; state?: string; priority?: number; assignee?: string | null; labels?: string[]; parent?: string | null }
/** `top`: the words above "What the watch saw"; the rest of the text stays as it is. */
export interface IssueChange { state?: string; title?: string; top?: string; priority?: number; assignee?: string | null; labelsAdd?: string[]; labelsRemove?: string[]; parent?: string | null }
export declare function issuesDoor(opts?: { workflow?: string; as?: string | null; fetchImpl?: typeof fetch; env?: Record<string, string | undefined>; token?: string | null; deployKey?: string | null }): {
  get(issue: string): Promise<DoorIssue | null>;
  list(filter?: IssueFilter): Promise<DoorIssue[]>;
  create(issue: IssueFields): Promise<{ issue: string; number: number }>;
  update(issue: string, change: IssueChange): Promise<DoorIssue | null>;
  comment(issue: string, body: string): Promise<string | null>;
  link(issue: string, url: string, title?: string): Promise<string | null>;
  relate(from: string, to: string, type: 'blocks' | 'duplicate' | 'related' | 'similar'): Promise<string>;
  file(name: string, type: string, bytes: Uint8Array): Promise<string>;
};
