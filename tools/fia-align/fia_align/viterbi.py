"""CTC Viterbi forced alignment in numpy.

Replaces ``torchaudio.functional.forced_align`` (deprecated in torchaudio 2.8,
removed in 2.9).  Same algorithm and the same tie-breaking as the torchaudio
CPU kernel, so on the same emissions it returns the same frame path:

* the target sequence is expanded with blanks: ``- t1 - t2 - ... - tL -``
  (``S = 2L + 1`` states);
* at every frame a state can stay, advance by one, or skip the blank between
  two *different* non-blank tokens;
* the path must end in the last token or the trailing blank.

Memory: the backpointer table is ``T x S`` int8, which for a long chapter
(20 min audio, ~15k characters) is gigabytes.  We keep only the forward
scores at every ``block`` frames and recompute one block of backpointers at
a time during backtracking, so memory is ``O((T / block + block) * S)``.

A "star" token (wildcard, MMS_FA ``*``) is simply another token id whose
emission column the caller provides; nothing here treats it specially.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import List, Sequence, Tuple

import numpy as np

NEG_INF = -np.inf


class AudioTooShort(ValueError):
    """The audio has fewer frames than the text has tokens: it cannot hold the whole text (a recording
    cut short at the source, or text that is not what the audio reads)."""


@dataclass
class TokenSpan:
    """One target token's frames: ``[start, end)``; ``score`` = mean prob."""

    token: int
    start: int
    end: int
    score: float


def _num_repeats(targets: Sequence[int]) -> int:
    return sum(1 for a, b in zip(targets[:-1], targets[1:]) if a == b)


def _step(prev: np.ndarray, skip_ok: np.ndarray, emit: np.ndarray, bp_out=None) -> np.ndarray:
    """One trellis step. Tie-breaking matches torchaudio: stay > advance > skip."""
    x1 = np.empty_like(prev)
    x1[0] = NEG_INF
    x1[1:] = prev[:-1]
    x2 = np.full_like(prev, NEG_INF)
    x2[2:] = prev[:-2]
    x2[~skip_ok] = NEG_INF

    best = prev.copy()
    take1 = x1 > best
    best[take1] = x1[take1]
    take2 = x2 > best
    best[take2] = x2[take2]
    if bp_out is not None:
        bp_out[:] = 0
        bp_out[take1] = 1
        bp_out[take2] = 2
    return best + emit


def align_states(
    log_probs: np.ndarray,
    targets: Sequence[int],
    blank: int = 0,
    block: int = 256,
) -> np.ndarray:
    """Return the Viterbi state path (length T) over the blank-expanded targets.

    State ``s`` is a blank when even, and target position ``s // 2`` when odd.
    ``log_probs`` is ``(T, C)`` log-probabilities (float32 recommended).
    """
    em = np.asarray(log_probs)
    if em.ndim != 2:
        raise ValueError("log_probs must be (T, C)")
    T = em.shape[0]
    L = len(targets)
    if L == 0:
        raise ValueError("targets must not be empty")
    if any(t == blank for t in targets):
        raise ValueError("targets must not contain the blank id")
    if T < L + _num_repeats(targets):
        raise AudioTooShort(
            f"audio too short for text: {T} frames < {L} tokens + "
            f"{_num_repeats(targets)} repeats"
        )

    S = 2 * L + 1
    ext = np.full(S, blank, dtype=np.int64)
    ext[1::2] = np.asarray(targets, dtype=np.int64)
    skip_ok = np.zeros(S, dtype=bool)
    # odd state s (> 1) may skip the blank before it if its token differs from the previous token
    odd = np.arange(3, S, 2)
    skip_ok[odd] = ext[odd] != ext[odd - 2]

    dtype = em.dtype if np.issubdtype(em.dtype, np.floating) else np.float32

    alpha = np.full(S, NEG_INF, dtype=dtype)
    alpha[0] = em[0, blank]
    alpha[1] = em[0, ext[1]]

    # Forward pass, keeping alpha at the start of every block.
    checkpoints = [alpha.copy()]  # checkpoints[k] = alpha at frame k*block
    t = 0
    while t < T - 1:
        t1 = min(t + block, T - 1)
        em_block = em[t + 1 : t1 + 1][:, ext]
        for i in range(em_block.shape[0]):
            alpha = _step(alpha, skip_ok, em_block[i])
        t = t1
        if t < T - 1:
            checkpoints.append(alpha.copy())

    state = S - 1 if (S == 1 or alpha[S - 1] > alpha[S - 2]) else S - 2

    # Backtrack block by block, recomputing backpointers from each checkpoint.
    path = np.empty(T, dtype=np.int64)
    path[T - 1] = state
    for k in range(len(checkpoints) - 1, -1, -1):
        t0 = k * block
        t1 = min(t0 + block, T - 1)
        if t1 <= t0:
            continue
        em_block = em[t0 + 1 : t1 + 1][:, ext]
        bps = np.empty((t1 - t0, S), dtype=np.int8)
        a = checkpoints[k]
        for i in range(t1 - t0):
            a = _step(a, skip_ok, em_block[i], bps[i])
        for tt in range(t1, t0, -1):
            path[tt] = state
            state -= int(bps[tt - t0 - 1, state])
        path[t0] = state
    return path


def forced_align(
    log_probs: np.ndarray, targets: Sequence[int], blank: int = 0, block: int = 256
) -> Tuple[np.ndarray, np.ndarray]:
    """Drop-in for ``torchaudio.functional.forced_align`` on one utterance.

    Returns ``(tokens, scores)``: the token id at every frame (blank where the
    path is in a blank state) and that frame's log-probability.
    """
    em = np.asarray(log_probs)
    states = align_states(em, targets, blank=blank, block=block)
    tgt = np.asarray(targets, dtype=np.int64)
    tokens = np.where(states % 2 == 0, blank, tgt[np.maximum(states - 1, 0) // 2])
    scores = em[np.arange(em.shape[0]), tokens]
    return tokens, scores


def token_spans(log_probs: np.ndarray, states: np.ndarray, targets: Sequence[int]) -> List[TokenSpan]:
    """One span per target position, from a state path (see ``align_states``).

    Unlike merging repeated token ids, this keeps two identical neighbouring
    targets apart because it works on target positions.
    """
    em = np.asarray(log_probs)
    T = len(states)
    tgt = list(targets)
    spans: List[TokenSpan] = []
    t = 0
    while t < T:
        s = int(states[t])
        if s % 2 == 0:
            t += 1
            continue
        start = t
        while t < T and states[t] == s:
            t += 1
        pos = s // 2
        tok = tgt[pos]
        probs = np.exp(em[start:t, tok].astype(np.float64))
        spans.append(TokenSpan(token=tok, start=start, end=t, score=float(probs.mean())))
    if len(spans) != len(tgt):
        raise AssertionError("every target position must be visited exactly once")
    return spans


def merge_tokens(tokens: np.ndarray, scores: np.ndarray, blank: int = 0) -> List[TokenSpan]:
    """Equivalent of ``torchaudio.functional.merge_tokens`` (scores are log-probs)."""
    out: List[TokenSpan] = []
    T = len(tokens)
    t = 0
    while t < T:
        tok = int(tokens[t])
        start = t
        while t < T and tokens[t] == tok:
            t += 1
        if tok != blank:
            out.append(TokenSpan(tok, start, t, float(np.exp(scores[start:t]).mean())))
    return out
