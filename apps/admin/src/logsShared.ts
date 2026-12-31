/**
 * What the log gate's readers share (logs.ts, logsApis.ts): limits, the
 * error a reader throws, fetching, and taking personal data out of a line.
 */

/** Lines one answer holds at most; the newest are kept, where the failure usually is. */
export const LOGS_MAX_LINES = 2_000;
const LOGS_MAX_LINE = 2_000;
export const LOGS_MAX_MINUTES = 24 * 60;

/** `first`: the lines are the first of the answer (`head`), not the newest (`tail`). */
export interface LogAnswer { lines: string[]; truncated: boolean; note?: string; first?: boolean }

export class Refused extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
const IPV6 = /\b(?:[0-9a-f]{1,4}:){4,7}[0-9a-f]{1,4}\b|\b(?:[0-9a-f]{1,4}:){2,6}:(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4})*)?(?![\w:])/gi;
const PHONE = /\+\d[\d ().-]{6,}\d/g;

/** Fields that name or reach a person: their value is replaced wherever it sits in an answer. */
const PERSONAL = 'author_?name|reviewer_?nickname|nick_?name|first_?name|last_?name|given_?name|family_?name|middle_?name|full_?name|display_?name|shared_?name|sender_?name'
  + '|preferred_?username|user_?(?:name|email|phone)|login_?name|e_?mail|email_?address|phone(?:_?number)?|ip_?address|client_?ip|avatar(?:_?url)?|picture|actor_?(?:name|username)';
export const PERSONAL_KEYS = new RegExp(`^(?:${PERSONAL})$`, 'i');
/** The same fields inside a line that holds JSON, whose quotes may be escaped once or more. */
const PERSONAL_IN_JSON = new RegExp(`(\\\\*")(${PERSONAL})\\1(\\s*:\\s*)\\1(?:(?!(?<!\\\\)\\1).)*(?:\\1|$)`, 'gi');

/**
 * A line with personal data taken out: emails, IP addresses and
 * international phone numbers. Ids, codes, hashes and times stay. Both
 * logins get this on the provider APIs (logsApis.ts), and `redact` on log
 * lines.
 */
export function maskPersonal(line: string): string {
  return line.replace(EMAIL, '[email]').replace(IPV4, '[ip]').replace(IPV6, '[ip]').replace(PHONE, '[number]');
}

/** A statement in a log line: its values in quotes can be a person's words. */
const STATEMENT = /\b(insert\s+into|update\s+\S+\s+set|delete\s+from|select\s|with\s+\S+\s+as|call\s|values\s*\()/i;
function valuesOut(line: string): string {
  const out = line
    .replace(/(Failing row contains )\(.*/i, '$1([hidden])')
    .replace(/(\bKey \([^)]*\)=)\((?:[^()]|\([^()]*\))*\)/gi, '$1([hidden])')
    .replace(/(invalid (?:input|byte)[^:"]*: *\\*")(?:[^"\\]|\\.)*/gi, '$1[hidden]')
    .replace(/(\$\d+ = )'(?:[^']|'')*(?:'|$)/g, "$1'[hidden]'");
  return STATEMENT.test(out) ? out.replace(/'(?:[^']|'')*(?:'|$)/g, "'[hidden]'") : out;
}

/**
 * A log line for Claude: personal data out (`maskPersonal`), a person's name
 * in the sign-in log's JSON, and the values of a query in the database's log
 * (a row it refused, a parameter, a text in quotes in a statement), which can
 * be what a person wrote. What could open something goes too: bearer tokens
 * and JWTs, `key=` and the like, and long hex or base64 runs that are not a
 * uuid. Ids (uuids), codes and times stay, as Claude reads them in the
 * database.
 */
export function redact(line: string): string {
  return valuesOut(line)
    .replace(PERSONAL_IN_JSON, '$1$2$1$3$1[hidden]$1')
    .replace(EMAIL, '[email]')
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[jwt]')
    .replace(/\bbearer\s+[^\s"',}]+/gi, 'Bearer [hidden]')
    .replace(/\b(token|key|secret|password|apikey|authorization)(["']?\s*[:=]\s*["']?)[^\s"',}&]+/gi, '$1$2[hidden]')
    // A code that signs someone in, but not the database's own (42501) or an answer's (404).
    .replace(/\b([Cc]ode|CODE)(["']?\s*[:=]\s*["']?)(?!(?:[0-9PXHF][0-9A-Z]{4}|[1-5][0-9]{2})(?![\w-]))[^\s"',}&]+/g, '$1$2[hidden]')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|(?=[A-Za-z0-9+_-]*\d)(?=[A-Za-z0-9+_-]*[A-Za-z])[A-Za-z0-9+_-]{32,}={0,2}/g, (m) => (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(m) ? m : '[long value]'))
    .replace(IPV4, '[ip]').replace(IPV6, '[ip]')
    .replace(PHONE, '[number]');
}

/**
 * A review link's code (`/r/<code>`, `/api/v1/links/<code>`), also where the
 * address sits escaped in another one. A code is 22 characters; from 12 on it
 * is hidden, so one that a long line cut short is no help to guess the rest.
 */
const LINK_CODE = /((?:\/|%2F)(?:r|links)(?:\/|%2F))[\w%-]{12,}/gi;

/**
 * Text with the codes of review links taken out. The code alone opens a
 * translator's recording (apps/web/worker/agent/links.ts), and neither login
 * reads people's work, so the log gate gives every answer through this
 * (docs/decisions/2026-12-16-claude-reads-no-work-of-people.md).
 */
export const hideLinkCodes = (text: string): string => text.replace(LINK_CODE, '$1[code]');

/** The newest LOGS_MAX_LINES lines, each cut to LOGS_MAX_LINE characters. */
export function tail(lines: string[], note?: string): LogAnswer {
  const cut = lines.length > LOGS_MAX_LINES;
  const kept = (cut ? lines.slice(-LOGS_MAX_LINES) : lines).map((l) => (l.length > LOGS_MAX_LINE ? `${l.slice(0, LOGS_MAX_LINE)}…` : l));
  return { lines: kept, truncated: cut, ...(note ? { note } : {}) };
}

/** The first LOGS_MAX_LINES lines: for an API's answer, which reads from the top. */
export function head(lines: string[], note?: string): LogAnswer {
  const cut = lines.length > LOGS_MAX_LINES;
  const kept = (cut ? lines.slice(0, LOGS_MAX_LINES) : lines).map((l) => (l.length > LOGS_MAX_LINE ? `${l.slice(0, LOGS_MAX_LINE)}…` : l));
  return { lines: kept, truncated: cut, first: true, ...(note ? { note } : {}) };
}

export const str = (v: unknown, name: string, pattern: RegExp): string => {
  if (typeof v !== 'string' || !pattern.test(v)) throw new Refused(`${name} is missing or not well formed`);
  return v;
};
export const num = (v: unknown, fallback: number, max: number): number => {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : fallback;
  return Math.max(1, Math.min(n, max));
};
export const need = (token: string | undefined, name: string, what: string): string => {
  if (!token) throw new Refused(`The admin Worker has no ${name}, so it cannot read ${what} (docs/admin.md).`, 503);
  return token;
};
export const ISO = (ms: number) => new Date(ms).toISOString();

/**
 * The status the log gate answers when a provider refuses a read. A read of
 * something that is not there or not well formed (a GitHub run or job id
 * that does not exist, a job log GitHub no longer keeps, a query the
 * provider rejects) is the reader's mistake, so it keeps the provider's 4xx.
 * A refused key (401, 403), a rate limit (429) or a failure of the provider
 * (5xx) is the gate's trouble: 502. The Worker counts every 5xx of the ops
 * dashboard as a server error, and an agent's read of a missing run was 7
 * of them a day (LAN-327).
 */
export function upstreamStatus(status: number): number {
  return [400, 404, 410, 422].includes(status) ? status : 502;
}

export async function getJson<T>(fetcher: typeof fetch, url: string, init: RequestInit, what: string): Promise<T> {
  const res = await fetcher(url, { ...init, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) {
    const hint = res.status === 401 || res.status === 403 ? ' (the token is refused or lacks a permission)' : '';
    const detail = (await res.text().catch(() => '')).slice(0, 300).replace(/\s+/g, ' ');
    throw new Refused(`${what}: HTTP ${res.status}${hint}${detail ? `: ${maskPersonal(detail)}` : ''}`, upstreamStatus(res.status));
  }
  return (await res.json()) as T;
}
