// Types for scripts/issues-door.mjs, which is plain Node so that workflows run it before `npm ci`.
export declare const ISSUES_API: string;
export declare const ISSUES_AUDIENCE: string;
export declare function issueUrl(issue: string): string;
export declare class IssuesError extends Error {
  constructor(message: string, status: number);
  readonly status: number;
}
export interface DoorIssue {
  issue: string; number: number; title: string; state: string; stateType: string; closed: boolean; priority: number;
  assignee: string | null; creator: string | null; labels: string[]; parent: string | null; createdAt: string; updatedAt: string;
  startedAt: string | null; closedAt: string | null; description?: string;
  comments?: { id: string; author: string | null; body: string; at: string; parent: string | null }[];
  links?: { url: string; title: string | null; source: string | null; at: string }[];
  relations?: { from: string; to: string; type: string }[];
}
export interface IssueFilter { issues?: string[]; states?: string[]; open?: boolean; label?: string; title?: string; since?: string; full?: boolean; limit?: number }
export interface IssueFields { title: string; description?: string; state?: string; priority?: number; assignee?: string | null; labels?: string[]; parent?: string | null }
export interface IssueChange { state?: string; title?: string; description?: string; priority?: number; assignee?: string | null; labelsAdd?: string[]; labelsRemove?: string[]; parent?: string | null }
export declare function issuesDoor(opts?: { workflow?: string; as?: string | null; fetchImpl?: typeof fetch; env?: Record<string, string | undefined>; token?: string | null }): {
  get(issue: string): Promise<DoorIssue | null>;
  list(filter?: IssueFilter): Promise<DoorIssue[]>;
  create(issue: IssueFields): Promise<{ issue: string; number: number }>;
  update(issue: string, change: IssueChange): Promise<DoorIssue | null>;
  comment(issue: string, body: string): Promise<string | null>;
  link(issue: string, url: string, title?: string): Promise<string | null>;
  relate(from: string, to: string, type: 'blocks' | 'duplicate' | 'related' | 'similar'): Promise<string>;
};
