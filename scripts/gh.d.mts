// Types for scripts/gh.mjs, which is plain Node so that workflows run it before `npm ci`.
export declare function oidcToken(audience: string, opts?: {
  workflow?: string; keepMs?: number; env?: Record<string, string | undefined>;
  fetchImpl?: (url: string, init: { headers: Record<string, string> }) => Promise<Response>; now?: () => number;
}): Promise<string>;
