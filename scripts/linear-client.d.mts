// Types for scripts/linear-client.mjs, which is plain Node so that workflows run it before `npm ci`.
export declare const TEAM_KEY: 'LAN';
export declare const LINEAR_GRAPHQL: string;
export declare class LinearError extends Error {
  constructor(message: string, opts?: { code?: string | null; status?: number });
  readonly code: string | null;
  readonly status: number;
}
export type LinearFetch = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<Response>;
export declare function linearGql(key: string, fetchImpl?: LinearFetch): <T = unknown>(query: string, variables?: Record<string, unknown>) => Promise<T>;
