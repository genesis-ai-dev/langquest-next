import {
  approvedVersion, buildIndexes, decodeHlc, derivePassage, encodeHlc, LISTENER_KIND, outsideReview, validateEvent, versionRelease,
  type AnyEvent, type LanguageState, type OrgState
} from '@langquest-next/core';
import { canRead, sha256Hex, type Grant } from './tokens';
import { parseVoiceNote, type VoiceNote } from './voice';
import { noteEvents, parseNotes, voiceNotesOf, type NoteInput } from './reviewNotes';
import { positionIn, type LanguageRecords } from '../languageRecords';
import { heard, isRefusal, languageAccess, refuse, type Refusal } from './viewReads';

/**
 * What a token may write to a passage: a review, given by link as the
 * token's person, and a release on a channel (decisions.md 77). Core says
 * what each event holds (outsideWrites.ts); this checks who may, names its
 * id and stamps it. The request's body is read at the top (parseReview,
 * parseRelease), the events made below.
 */

export type { VoiceNote } from './voice';

/** Clips one review may carry: enough for a careful listener, not a channel for files. */
export const MAX_VOICE_NOTES = 10;

export interface ReviewInput {
  /** A kind in the language's flow, or `listener` (the default): feedback that never clears a step. */
  kindId?: string;
  outcome: 'looks_good' | 'needs_changes';
  comment?: string;
  voiceNotes?: VoiceNote[];
  /** Notes, each on a part (a moment, a part, one of its verses), a key word, a study step or the whole passage. */
  notes?: NoteInput[];
  /** The caller's own id for whoever gave it (a listener, a device). Only a hash reaches the log. */
  reviewerId: string;
  /** Shown to the team as who gave it. */
  reviewerName?: string;
  /** The version heard; the token's `version` when left out. */
  takeId?: string;
  /** Separates one reviewer's answers to one version; without it, one answer per reviewer, version, kind and outcome. */
  submissionId?: string;
}

export interface ReleaseInput {
  /** The version; the approved one when left out. */
  takeId?: string;
  channel: string;
  live: boolean;
  url?: string;
}

export interface WriteContext {
  grant: Grant;
  org: OrgState;
  records: LanguageRecords;
  languageId: string;
  unitId: string;
  now: number;
}

export const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
export const optStr = (v: unknown, max: number) => v === undefined || str(v, max);

/** `voiceNotes`: what PUT …/voice-notes returned, each with `atMs` if it is about a moment. Undefined when none; null when malformed. */
export function parseVoiceNotes(v: unknown): VoiceNote[] | null | undefined {
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.length > MAX_VOICE_NOTES) return null;
  const out = v.map(parseVoiceNote);
  return out.some((n) => n === null) || new Set(out.map((n) => n!.hash)).size !== out.length ? null : (out as VoiceNote[]);
}

export function parseReview(body: unknown): ReviewInput | Refusal {
  const b = (body ?? {}) as Record<string, unknown>;
  if (b['outcome'] !== 'looks_good' && b['outcome'] !== 'needs_changes') return refuse(400, 'bad_request', 'outcome must be "looks_good" or "needs_changes".');
  if (!str(b['reviewerId'], 200)) return refuse(400, 'bad_request', 'reviewerId is required: your id for whoever gave it, such as a listener or device (at most 200 characters).');
  for (const [k, max] of [['kindId', 100], ['takeId', 200], ['comment', 4000], ['reviewerName', 120], ['submissionId', 64]] as const) {
    if (!optStr(b[k], max)) return refuse(400, 'bad_request', `${k} must be non-empty text of at most ${max} characters.`);
  }
  const voiceNotes = parseVoiceNotes(b['voiceNotes']);
  if (voiceNotes === null) return refuse(400, 'bad_request', `voiceNotes is a list of at most ${MAX_VOICE_NOTES}, each what PUT …/voice-notes returned, with atMs (a whole number) if it is about a moment.`);
  const notes = parseNotes(b['notes']);
  if (typeof notes === 'string') return refuse(400, 'bad_request', notes);
  const clips = voiceNotesOf(voiceNotes, notes);
  if (new Set(clips.map((n) => n.hash)).size !== clips.length) return refuse(400, 'bad_request', 'Each voice note goes with the review once: in voiceNotes or in one note.');
  const pick = (k: string) => (b[k] !== undefined ? { [k]: b[k] as string } : {});
  return {
    outcome: b['outcome'], reviewerId: b['reviewerId'] as string,
    ...pick('kindId'), ...pick('takeId'), ...pick('comment'), ...pick('reviewerName'), ...pick('submissionId'),
    ...(voiceNotes?.length ? { voiceNotes } : {}), ...(notes?.length ? { notes } : {})
  };
}

export function parseRelease(body: unknown): ReleaseInput | Refusal {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b['live'] !== 'boolean') return refuse(400, 'bad_request', 'live must be true or false.');
  if (!str(b['channel'], 60)) return refuse(400, 'bad_request', 'channel names where it is published, such as "Every Language app" (at most 60 characters).');
  if (!optStr(b['takeId'], 200)) return refuse(400, 'bad_request', 'takeId must be a version id.');
  if (b['url'] !== undefined && !(typeof b['url'] === 'string' && /^https:\/\/\S{1,2000}$/.test(b['url']))) return refuse(400, 'bad_request', 'url must be an https link.');
  return { live: b['live'], channel: (b['channel'] as string).trim(), ...(b['takeId'] !== undefined ? { takeId: b['takeId'] as string } : {}), ...(b['url'] !== undefined ? { url: b['url'] as string } : {}) };
}

export function checked(event: AnyEvent): AnyEvent | Refusal {
  const invalid = validateEvent(event);
  return invalid ? refuse(400, 'invalid', invalid) : event;
}

/** The kinds a review may be of here: `listener`, or a kind in the language's flow. */
function reviewableKinds(state: LanguageState, unitId: string): Set<string> {
  const s = derivePassage(state, unitId);
  return new Set([LISTENER_KIND, ...s.flow.steps.flatMap((st) => st.kindIds)]);
}

/** How long after its upload a voice note may still be attached to an answer. */
const VOICE_NOTE_FRESH_MS = 6 * 60 * 60 * 1000;

/**
 * A voice note is new audio from an upload. Naming a card or note already in
 * the language would hand out a link to it, and so would naming audio that
 * was there before and has since been taken out of the record: a redaction
 * drops the event, not the file. So a note must not be referenced, and the
 * server must have stored it no more than a few hours ago (its BlobStored
 * is stamped with the server's clock, and a re-upload of the same bytes
 * keeps the first one, decisions.md 77). A note not folded in yet is new.
 */
export async function fresh(records: LanguageRecords, notes: VoiceNote[] | undefined, now: number): Promise<boolean> {
  if (!notes?.length) return true;
  const { named, stored } = await records.files(notes.map((n) => n.hash));
  return !notes.some((n) => {
    const at = stored.get(n.hash);
    return named.has(n.hash) || (at !== undefined && decodeHlc(at).wallMs < now - VOICE_NOTE_FRESH_MS);
  });
}

/** What a review sent from outside says besides its verdict: its comment as sent, and its voice notes. */
export const pickReview = (input: { comment?: string; voiceNotes?: VoiceNote[] }) =>
  ({ ...(input.comment !== undefined ? { comment: input.comment } : {}), ...(input.voiceNotes ? { voiceNotes: input.voiceNotes } : {}) });

export const deviceOf = (id: string) => `api-${id}`;

export function envelope(orgId: string, languageId: string, actorId: string, device: string, now: number, type: AnyEvent['type'], id: string, payload: unknown): AnyEvent {
  return { id, type, orgId, streamId: languageId, actorId, deviceId: device, hlc: encodeHlc(now, 0, device), payload } as AnyEvent;
}

/**
 * A review sent with a token: recorded as its person, given by link, from a
 * device of the token's own. Its id comes from the token, version, reviewer,
 * kind and outcome (or submissionId), so a double tap or a retry records it
 * once and one reviewer cannot pile up answers on a version.
 */
export async function reviewEvent(ctx: WriteContext, input: ReviewInput): Promise<AnyEvent[] | Refusal> {
  const { grant, org, records, languageId, unitId } = ctx;
  if (!grant.scopes.includes('review')) return refuse(403, 'scope', 'This token was not given the "review" scope.');
  const can = languageAccess(grant, org, languageId);
  if (!can) return refuse(404, 'no_language', 'This token cannot open that language.');
  if (!can.review) return refuse(403, 'privilege', 'The account behind this token cannot review or translate in this language.');
  if (positionIn(records.passages, unitId) < 0) return refuse(404, 'no_passage', 'There is no passage with that id in this language.');
  const state = await records.view([unitId]);
  const idx = buildIndexes(state);
  if (!idx.passages.includes(unitId)) return refuse(404, 'no_passage', 'There is no passage with that id in this language.');
  const s = derivePassage(state, unitId, idx);
  // What a token cannot read, it cannot answer either: a published-only token hears the approved version.
  const own = heard(grant, s);
  if (!own) return canRead(grant, true) ? refuse(409, 'no_version', 'This passage has no version shared for review yet.') : refuse(404, 'no_passage', 'There is no approved passage with that id in this language.');
  const takeId = input.takeId ?? own.takeId;
  if (!s.versions.some((v) => v.takeId === takeId)) return refuse(404, 'no_version', 'That takeId is not a version of this passage.');
  if (!canRead(grant, true) && takeId !== own.takeId) return refuse(404, 'no_version', 'This token hears only the approved version.');
  const kindId = input.kindId ?? LISTENER_KIND;
  // A review from outside is given by link: where its step takes no links it is kept but completes nothing (passage.ts, decisions.md 77).
  if (!reviewableKinds(state, unitId).has(kindId)) return refuse(400, 'no_kind', `kindId must be "${LISTENER_KIND}" or a kind in this language's flow.`);
  if (!(await fresh(records, voiceNotesOf(input.voiceNotes, input.notes), ctx.now))) return refuse(400, 'bad_request', 'voiceNotes must be ones you just uploaded.');
  const reviewer = (await sha256Hex(`${grant.tokenId}\n${input.reviewerId}`)).slice(0, 16);
  const reviewId = `${kindId === LISTENER_KIND ? LISTENER_KIND : 'review'}-${(await sha256Hex([grant.tokenId, takeId, reviewer, kindId, input.submissionId ?? input.outcome].join('\n'))).slice(0, 32)}`;
  const givenBy = input.reviewerName?.trim() || `Listener ${reviewer.slice(0, 6)}`;
  const spec = outsideReview({ reviewId, takeId, kindId, outcome: input.outcome, givenBy, ...pickReview(input) });
  const review = checked(envelope(grant.orgId, languageId, grant.profileId, deviceOf(grant.tokenId), ctx.now, spec.type, `api-${reviewId}`, spec.payload));
  if (isRefusal(review)) return review;
  return withNotes(review, {
    state, version: s.versions.find((v) => v.takeId === takeId)!, notes: input.notes ?? [], unitId, kindId, reviewId,
    orgId: grant.orgId, languageId, actorId: grant.profileId, deviceId: deviceOf(grant.tokenId), now: ctx.now
  });
}

/** The review, then its notes' events, each checked as the server will; or why one cannot go. */
export function withNotes(review: AnyEvent, o: Parameters<typeof noteEvents>[0]): AnyEvent[] | Refusal {
  const notes = noteEvents(o);
  if (typeof notes === 'string') return refuse(400, 'bad_request', notes);
  const out = [review];
  for (const e of notes) {
    const ok = checked(e);
    if (isRefusal(ok)) return ok;
    out.push(ok);
  }
  return out;
}

/** Live or taken down on a channel. Going live needs the approved version; anything may be taken down. */
export async function releaseEvent(ctx: WriteContext, input: ReleaseInput): Promise<AnyEvent | Refusal> {
  const { grant, org, records, languageId, unitId } = ctx;
  if (!grant.scopes.includes('release')) return refuse(403, 'scope', 'This token was not given the "release" scope.');
  const can = languageAccess(grant, org, languageId);
  if (!can) return refuse(404, 'no_language', 'This token cannot open that language.');
  if (!can.release) return refuse(403, 'privilege', 'The account behind this token cannot assign work in this language, which reporting releases needs.');
  if (positionIn(records.passages, unitId) < 0) return refuse(404, 'no_passage', 'There is no passage with that id in this language.');
  const state = await records.view([unitId]);
  const idx = buildIndexes(state);
  if (!idx.passages.includes(unitId)) return refuse(404, 'no_passage', 'There is no passage with that id in this language.');
  const s = derivePassage(state, unitId, idx);
  const approved = approvedVersion(s);
  const takeId = input.takeId ?? approved?.takeId;
  if (!takeId) return refuse(409, 'not_approved', 'This passage has no approved version to release.');
  if (!s.versions.some((v) => v.takeId === takeId)) return refuse(404, 'no_version', 'That takeId is not a version of this passage.');
  if (input.live && takeId !== approved?.takeId) return refuse(409, 'not_approved', 'Only the approved version can go live.');
  const id = `api-release-${(await sha256Hex([grant.tokenId, takeId, input.channel, String(input.live), String(ctx.now)].join('\n'))).slice(0, 32)}`;
  const spec = versionRelease({ takeId, channel: input.channel, live: input.live, ...(input.url !== undefined ? { url: input.url } : {}) });
  return checked(envelope(grant.orgId, languageId, grant.profileId, deviceOf(grant.tokenId), ctx.now, spec.type, id, spec.payload));
}
