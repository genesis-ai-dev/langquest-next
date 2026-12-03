/**
 * Access tokens for apps and agents (docs/agent-api.md, decisions.md 70).
 * A token belongs to one person in one organization. It can never do more
 * than that person can do right now: every request checks their current
 * privileges, then narrows them by the token's scopes and languages.
 */

/**
 * What a token may do. `read` includes `read:published`. The `manage:` scopes
 * change what an admin changes in the app, one scope for each area
 * (docs/decisions/2026-12-01-a-token-can-do-an-admins-work.md).
 */
export const SCOPES = [
  'read:published', 'read', 'review', 'release', 'external_values',
  'manage:languages', 'manage:templates', 'manage:flows', 'manage:reference', 'manage:key_words'
] as const;
export type Scope = (typeof SCOPES)[number];

/** The scopes that change an organization's or a language's settings. */
export const MANAGE_SCOPES = ['manage:languages', 'manage:templates', 'manage:flows', 'manage:reference', 'manage:key_words'] as const satisfies readonly Scope[];
export type ManageScope = (typeof MANAGE_SCOPES)[number];

export const isManageScope = (s: string): s is ManageScope => (MANAGE_SCOPES as readonly string[]).includes(s);

/**
 * A token that holds a `manage:` scope ends: after this many days when the
 * person names no end, and never later than `ADMIN_TOKEN_MAX_DAYS`. The
 * database refuses one without an end date (migration 20261201010000).
 */
export const ADMIN_TOKEN_DAYS = 90;
export const ADMIN_TOKEN_MAX_DAYS = 365;

export const SCOPE_TEXT: Record<Scope, string> = {
  'read:published': 'Read the approved version of each passage and play its audio',
  read: 'Read every passage shared for review, with its versions and reviews',
  review: 'Record reviews as you: listener feedback, or a review step in the flow, with a comment or a voice note',
  release: 'Say where a version is published (live in an app or on a site), or taken down',
  external_values: 'Save the app\'s own data in LangQuest. LangQuest stores and retrieves it for you but does not use it',
  'manage:languages': 'Add languages, change a language\'s name, code, country and target, and put languages in clusters, as you',
  'manage:templates': 'Make and change content templates, and choose the content template of a language, as you',
  'manage:flows': 'Make and change review flows, and change the checks of a language, as you',
  'manage:reference': 'Add and change reference material, and choose what each language\'s team is offered, as you',
  'manage:key_words': 'Add and change key words, their fields, the organization\'s shared key words and the links between words, as you'
};

/** May this token read the external values of the languages it reaches (decisions.md 79)? A token that writes them may read them back. */
export const canReadValues = (g: Pick<Grant, 'scopes'>): boolean => canRead(g, true) || g.scopes.includes('external_values');

/** The prefix every token and device code starts with, so a leaked one is easy to spot and scan for. */
export const TOKEN_PREFIX = 'lqp_';

/** What a request carries once its token checks out. */
export interface Grant {
  tokenId: string;
  orgId: string;
  /** The person who made or approved the token; events are written as them. */
  profileId: string;
  scopes: Scope[];
  /** Null: every language the person may view. */
  languageIds: string[] | null;
}

/** Known scopes only, without repeats, in catalog order; null when any is unknown or none is given. */
export function parseScopes(input: unknown): Scope[] | null {
  if (!Array.isArray(input) || input.length === 0) return null;
  if (!input.every((s) => typeof s === 'string' && (SCOPES as readonly string[]).includes(s))) return null;
  return SCOPES.filter((s) => input.includes(s));
}

export const canRead = (g: Pick<Grant, 'scopes'>, all = false): boolean =>
  g.scopes.includes('read') || (!all && g.scopes.includes('read:published'));

/** May this token read settings, the library and key words? With `read`, or any scope that changes them. */
export const canReadSettings = (g: Pick<Grant, 'scopes'>): boolean => g.scopes.includes('read') || g.scopes.some(isManageScope);

export const coversLanguage = (g: Pick<Grant, 'languageIds'>, languageId: string): boolean =>
  g.languageIds === null || g.languageIds.includes(languageId);

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** 256 random bits. */
export function newSecret(): string {
  return TOKEN_PREFIX + base64url(crypto.getRandomValues(new Uint8Array(32)));
}

/** A review link's code: 128 random bits, short enough for a WhatsApp message. Only its hash is stored. */
export function newLinkCode(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(16)));
}

/** Consonants only, so a code never spells a word, and nothing that reads like a digit. */
const CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ';

/** What a person types or confirms on the connect page: `BCDF-GHJK`. */
export function newUserCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const chars = [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]!);
  return `${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`;
}

export function normalizeUserCode(input: string): string | null {
  const s = input.toUpperCase().replace(/[^A-Z]/g, '');
  if (s.length !== 8 || [...s].some((c) => !CODE_ALPHABET.includes(c))) return null;
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

export async function sha256Hex(input: string | Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', typeof input === 'string' ? new TextEncoder().encode(input) : input);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Only the hash is stored, as for invites: a database leak hands out no working tokens. */
export const hashSecret = (secret: string) => sha256Hex(secret);
