// The review being made, in one place: everything said, answered, chosen and
// recorded, and where you are in it (reviewDraft.ts ReviewState). The draft
// on this phone (decision 127) holds it, so the screen has no second copy:
// what the draft keeps of it, and what comes back when the same review is
// opened again, are `reviewDraftOf` and `reviewStateOf`.
import type { PassageState } from '@langquest-next/core';
import { useCallback, useMemo } from 'react';
import { useDraft, type Draft } from '../drafts/useDraft';
import { versionFor } from './capture';
import { emptyReview, isStoredReview, reviewDraftOf, reviewStateOf, type ReviewDraft, type ReviewState } from './reviewDraft';

/** Changes part of the review; what the change does not name stays. */
export type ChangeReview = (change: Partial<ReviewState> | ((s: ReviewState) => Partial<ReviewState>)) => void;

/**
 * `key` is the draft's, or null while the passage loads. `opened` is the
 * version the screen was opened on, and `asked` the one it shows without
 * one: the request's, else the one a back translation is made from.
 */
export function useReviewState(key: string | null, p: PassageState | undefined, opened: string | undefined, asked: string | undefined): {
  said: ReviewState; change: ChangeReview; draft: Draft<ReviewState>; about: PassageState['versions'][number] | undefined;
} {
  const empty = useMemo(() => emptyReview(opened), [opened]);
  const aboutOf = (s: ReviewState) => (p ? versionFor(p, s.takeId ?? asked) : undefined);
  const draft = useDraft<ReviewState, ReviewDraft | null>(key, empty, isStoredReview, {
    keep: (s) => reviewDraftOf(s, aboutOf(s)?.takeId, opened),
    open: (d) => (d && p ? reviewStateOf(d, p.versions.map((x) => x.takeId), opened, versionFor(p, opened)?.takeId) : null)
  });
  const { set } = draft;
  const change = useCallback<ChangeReview>((next) => set((s) => ({ ...s, ...(typeof next === 'function' ? next(s) : next) })), [set]);
  return { said: draft.value, change, draft, about: aboutOf(draft.value) };
}
