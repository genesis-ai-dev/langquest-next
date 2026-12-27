import {
  buildIndexes, derivePassage, kindOf, languageInfo, LISTENER_KIND, outsideReview, privilegesFor, recordedCard, stepAllowsLinks,
  unitLabel, type AnyEvent, type LanguageState, type OrgState, type PassageState
} from '@langquest-next/core';
import { sha256Hex } from './tokens';
import type { VoiceNote } from './voice';
import { parseNotes, partVersesOf, voiceNotesOf, type NoteInput } from './reviewNotes';
import { positionIn, type LanguageRecords } from '../languageRecords';
import { fileUploadedAt, isRefusal, pathOf, refuse, type AudioCard, type Refusal, type Signer } from './viewReads';
import { checked, envelope, fresh, MAX_VOICE_NOTES, optStr, parseVoiceNotes, pickReview, str, withNotes } from './viewWrites';
/**
 * Review links (decisions.md 70 and 77): who may share one, what its page
 * shows, and the review a browser sends through it, recorded as whoever
 * shared it. Core says what the review holds (outsideWrites.ts).
 */

/** A link someone shared to review one version for one kind (migration 20261008140000). */
export interface ReviewLink {
  id: string;
  orgId: string;
  languageId: string;
  unitId: string;
  takeId: string;
  kindId: string;
  /** Does a review through it count toward the step, or is it listener feedback? Chosen by the sharer. */
  counts: boolean;
  label: string | null;
  createdBy: string;
  /** The token it was shared with, if any: revoking the token closes it (decisions.md 77). */
  tokenId: string | null;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
}

export interface LinkSpec {
  languageId: string;
  unitId: string;
  /** The version to hear; the latest when left out. */
  takeId?: string;
  kindId: string;
  counts: boolean;
  label?: string;
}

/** Reviews one link takes, and one browser on it, before it stops: one group, not the internet. */
export const LINK_MAX_REVIEWS = 500;
/**
 * Voice notes one link takes in its whole life: one for each answer it
 * takes. The hourly budget (org.ts) slows an upload burst; this ends it, so
 * a leaked link cannot fill the file storage, nor add entries to the
 * language's log that every phone pulls, for the up to 90 days it lasts.
 * Kept with the link (review_links.voice_notes), not in the object's memory.
 */
export const LINK_MAX_VOICE_NOTES = LINK_MAX_REVIEWS;
const LINK_MAX_PER_BROWSER = 10;
/** Open links one person may have shared in an organization at once, so a leaked token cannot spray them. */
export const LINK_MAX_OPEN = 200;

/** Does any step that holds this kind take reviews through shared links (`stepAllowsLinks`)? */
function kindTakesLinks(state: LanguageState, s: PassageState, kindId: string): boolean {
  return s.flow.steps.some((st) => st.kindIds.includes(kindId) && stepAllowsLinks(state, st));
}

/**
 * Is a link open: not revoked, not expired, and its sharer can still record
 * what it takes (review or translate)? A sharer who left, or lost the role,
 * closes every link they shared, for listening as well as answering.
 */
export function linkIsOpen(link: ReviewLink, org: OrgState, now: number): boolean {
  if (link.revokedAt || Date.parse(link.expiresAt) <= now) return false;
  const privs = privilegesFor(org, link.createdBy, link.languageId);
  return privs.has('review') || privs.has('translate');
}

/** May this person take back someone else's link? Whoever runs the work in the language (assign_work). */
export function mayRevokeLinks(org: OrgState, profileId: string, languageId: string): boolean {
  return privilegesFor(org, profileId, languageId).has('assign_work');
}

/**
 * May this person share this link? They need to be able to ask for reviews
 * (send_to_reviewers or assign_work), and to be able to record a review
 * given by link (review or translate: it is recorded as them). The step must
 * allow links; a link that does not count is listener feedback and may go
 * out for any version.
 */
export function checkLinkSpec(org: OrgState, state: LanguageState, profileId: string, spec: LinkSpec): { takeId: string } | Refusal {
  if (!languageInfo(org, spec.languageId)) return refuse(404, 'no_language', 'There is no such language.');
  const privs = privilegesFor(org, profileId, spec.languageId);
  if (!(privs.has('send_to_reviewers') || privs.has('assign_work')) || !(privs.has('review') || privs.has('translate'))) {
    return refuse(403, 'privilege', 'Your role cannot send work to reviewers in this language.');
  }
  const idx = buildIndexes(state);
  if (!idx.passages.includes(spec.unitId)) return refuse(404, 'no_passage', 'There is no passage with that id in this language.');
  const s = derivePassage(state, spec.unitId, idx);
  const takeId = spec.takeId ?? s.latest?.takeId;
  if (!takeId || !s.versions.some((v) => v.takeId === takeId)) return refuse(409, 'no_version', 'Share a version that was sent for review.');
  if (spec.counts) {
    const step = s.flow.steps.find((st) => st.kindIds.includes(spec.kindId));
    if (!step) return refuse(400, 'no_kind', "That kind is not in this language's flow; share it as feedback instead.");
    if (!stepAllowsLinks(state, step)) return refuse(403, 'links_off', 'This step is not reviewed by shared links. Share it as feedback, or ask a coordinator to allow links for the step.');
  }
  return { takeId };
}

export interface LinkView {
  label: string | null;
  passage: { label: string; path: string[] };
  language: string;
  kind: { id: string; name: string; description: string };
  counts: boolean;
  version: number;
  /** Each part, with the verses it holds (`partVersesOf`) when there are any. */
  audio: (Omit<AudioCard, 'v2UploadedAt' | 'origin'> & { verses?: string[] })[];
  expiresAt: string;
  open: boolean;
}

/** What the review page shows: the version's audio and what is being asked, nothing else of the language. */
export async function linkView(link: ReviewLink, org: OrgState, state: LanguageState, sign: Signer, now: number): Promise<LinkView | Refusal> {
  const s = derivePassage(state, link.unitId);
  const v = s.versions.find((x) => x.takeId === link.takeId);
  if (!v) return refuse(404, 'gone', 'This passage is no longer here.');
  const open = linkIsOpen(link, org, now);
  const audio: LinkView['audio'] = [];
  const verses = partVersesOf(state, link.unitId, v.cardHashes);
  // A closed link plays nothing: revoking it is how a sharer takes the audio back.
  for (const [i, hash] of (open ? v.cardHashes : []).entries()) {
    const card = recordedCard(state, hash);
    const format = card?.format ?? 'wav';
    const l = await sign(`${link.orgId}/${link.languageId}/${hash}.${format}`);
    audio.push({
      hash, format, durationMs: card?.durationMs ?? 0, url: l.url, expiresAt: new Date(l.expiresAt).toISOString(), uploadedAt: fileUploadedAt(state, hash),
      ...(verses[i]?.length ? { verses: verses[i] } : {})
    });
  }
  const kind = kindOf(state, link.kindId);
  return {
    label: link.label, passage: { label: unitLabel(state, link.unitId) ?? link.unitId, path: pathOf(state, link.unitId) },
    language: languageInfo(org, link.languageId)?.name ?? link.languageId,
    kind: { id: kind.id, name: kind.name, description: kind.description }, counts: link.counts, version: v.n, audio,
    expiresAt: link.expiresAt, open
  };
}

export interface LinkReviewInput {
  outcome: 'looks_good' | 'needs_changes';
  /** Any name; a label for the team, remembered by the browser. */
  name: string;
  comment?: string;
  voiceNotes?: VoiceNote[];
  /** Notes on a part (a moment, one of its verses) or the whole passage, as the review page writes them. */
  notes?: NoteInput[];
  /** Random, kept by the browser: tells one person's answers apart on a shared link. */
  browserId: string;
  /** Random per press of Send, so a retry records once and a changed mind records again. */
  submissionId: string;
}

export function parseLinkReview(body: unknown): LinkReviewInput | Refusal {
  const b = (body ?? {}) as Record<string, unknown>;
  if (b['outcome'] !== 'looks_good' && b['outcome'] !== 'needs_changes') return refuse(400, 'bad_request', 'Choose looks good or needs changes.');
  if (!str(b['name'], 80)) return refuse(400, 'bad_request', 'Type your name (at most 80 characters).');
  if (!str(b['browserId'], 64) || !str(b['submissionId'], 64)) return refuse(400, 'bad_request', 'browserId and submissionId are required.');
  if (!optStr(b['comment'], 4000)) return refuse(400, 'bad_request', 'A comment can be at most 4000 characters.');
  const voiceNotes = parseVoiceNotes(b['voiceNotes']);
  if (voiceNotes === null) return refuse(400, 'bad_request', `Send at most ${MAX_VOICE_NOTES} voice notes, each uploaded here.`);
  const notes = parseNotes(b['notes']);
  if (typeof notes === 'string') return refuse(400, 'bad_request', notes);
  const clips = voiceNotesOf(voiceNotes, notes);
  if (new Set(clips.map((n) => n.hash)).size !== clips.length) return refuse(400, 'bad_request', 'Each voice note goes with the review once.');
  return {
    outcome: b['outcome'], name: (b['name'] as string).trim(), browserId: b['browserId'] as string, submissionId: b['submissionId'] as string,
    ...(b['comment'] !== undefined ? { comment: b['comment'] as string } : {}), ...(voiceNotes?.length ? { voiceNotes } : {}), ...(notes?.length ? { notes } : {})
  };
}

/**
 * A review through a shared link, recorded as whoever shared it (decisions.md
 * 70), of the link's kind when it counts and as listener feedback when not.
 * Its id carries the link, the browser and the press of Send: the latest
 * answer from a browser is the one that stands, and the counts below come
 * from the log itself, so they survive the object's evictions.
 */
export async function linkReviewEvent(link: ReviewLink, org: OrgState, records: LanguageRecords, input: LinkReviewInput, now: number): Promise<AnyEvent[] | Refusal> {
  if (!linkIsOpen(link, org, now)) return refuse(410, 'closed', 'This review link has closed. Ask whoever sent it for a new one.');
  if (positionIn(records.passages, link.unitId) < 0) return refuse(404, 'gone', 'This passage is no longer here.');
  // Every review on the link is of its version, so the link's passage holds them all.
  const state = await records.view([link.unitId]);
  const s = derivePassage(state, link.unitId);
  if (!s.versions.some((v) => v.takeId === link.takeId)) return refuse(404, 'gone', 'This passage is no longer here.');
  if (!(await fresh(records, voiceNotesOf(input.voiceNotes, input.notes), now))) return refuse(400, 'bad_request', 'A voice note was not uploaded here. Record it again.');
  const linkKey = link.id.replace(/-/g, '').slice(0, 12);
  const browser = (await sha256Hex(`${link.id}\n${input.browserId}`)).slice(0, 12);
  const prefix = `link-${linkKey}-`;
  const onLink = Object.keys(state.kindReviews ?? {}).filter((id) => id.startsWith(prefix));
  if (onLink.length >= LINK_MAX_REVIEWS) return refuse(429, 'full', 'This review link has taken all the reviews it can. Ask whoever sent it for a new one.');
  if (onLink.filter((id) => id.startsWith(`${prefix}${browser}-`)).length >= LINK_MAX_PER_BROWSER) return refuse(429, 'full', 'You have sent as many answers on this link as it takes.');
  const reviewId = `${prefix}${browser}-${(await sha256Hex(input.submissionId)).slice(0, 16)}`;
  // A counting link whose step stopped taking links since it was shared records feedback instead.
  const kindId = link.counts && kindTakesLinks(state, s, link.kindId) ? link.kindId : LISTENER_KIND;
  const spec = outsideReview({ reviewId, takeId: link.takeId, kindId, outcome: input.outcome, givenBy: input.name, ...pickReview(input) });
  const review = checked(envelope(link.orgId, link.languageId, link.createdBy, `api-link-${linkKey}`, now, spec.type, `api-${reviewId}`, spec.payload));
  if (isRefusal(review)) return review;
  return withNotes(review, {
    state, version: s.versions.find((v) => v.takeId === link.takeId)!, notes: input.notes ?? [], unitId: link.unitId, kindId, reviewId,
    orgId: link.orgId, languageId: link.languageId, actorId: link.createdBy, deviceId: `api-link-${linkKey}`, now
  });
}
