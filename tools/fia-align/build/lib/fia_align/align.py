"""Align verse units to chapter audio with MMS_FA + our CTC Viterbi.

Target sequence: ``* w1 * w2 * ... *`` -- a star (wildcard, probability 1)
before the text and after every word absorbs intros, headings, music and
pauses that are not in the text.

Verse boundaries are placed inside the gap between the last character of
one verse and the first character of the next: the verse starts at the
gap's midpoint or ``LEAD_SEC`` before its first character, whichever is
earlier (never before the gap).  The first verse starts ``LEAD_SEC`` before
its first character.  Each segment ends where the next starts; the last
ends at the end of the audio.  (On FRAPDVA Luke 1-6 manual corrections this
cut the median start error from 0.197 s to 0.145 s and p90 from 0.557 s to
0.463 s versus the old fixed -0.5 s shift.)
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import List, Optional, Sequence

import numpy as np

from . import model as mms
from .romanize import Romanized, check_coverage, romanize
from .text import Unit
from .viterbi import align_states, token_spans

LEAD_SEC = 0.3


@dataclass
class Segment:
    verse_start: int
    verse_end: int
    start_ms: int
    end_ms: int
    score: Optional[float]


@dataclass
class AlignResult:
    segments: List[Segment]
    intro_end_ms: int
    duration_ms: int
    char_counts: List[int]  # romanized letters per segment (for the check)
    used_uroman: bool


def merge_empty_units(units: Sequence[Unit], roman: Sequence[Romanized]):
    """Fold units with no alignable letters into a neighbour (previous, else next)."""
    merged: List[List] = []  # [verse_start, verse_end, romanized text]
    pending_start = None
    for u, r in zip(units, roman):
        if not r.text:
            if merged:
                merged[-1][1] = max(merged[-1][1], u.verse_end)
            elif pending_start is None:
                pending_start = u.verse_start
            continue
        vs = u.verse_start if pending_start is None else min(pending_start, u.verse_start)
        pending_start = None
        merged.append([vs, u.verse_end, r.text])
    if not merged:
        raise ValueError("no verse has alignable text")
    return merged


def letter_count(s: str) -> int:
    return sum(1 for c in s if "a" <= c <= "z")


def build_targets(texts: Sequence[str]):
    """Token ids plus, per unit, the (first, last) target position of its letters."""
    d = mms.DICTIONARY
    star = d[mms.STAR]
    tokens = [star]
    ranges = []
    for text in texts:
        first = None
        for word in text.split():
            for ch in word:
                if ch in d and ch != mms.STAR and d[ch] != mms.BLANK:
                    if first is None:
                        first = len(tokens)
                    tokens.append(d[ch])
            tokens.append(star)
        last = len(tokens) - 2
        ranges.append((first, last))
    return tokens, ranges


def place_boundaries(first_frames, last_end_frames, frame_sec: float, lead_sec: float = LEAD_SEC):
    """Start time (s) of every unit from its first char frame and the previous unit's end."""
    starts = []
    for k, ff in enumerate(first_frames):
        first = ff * frame_sec
        if k == 0:
            starts.append(max(0.0, first - lead_sec))
            continue
        gap_start = last_end_frames[k - 1] * frame_sec
        mid = (gap_start + first) / 2.0
        starts.append(max(gap_start, min(mid, first - lead_sec)))
    return starts


def align_units(
    units: Sequence[Unit],
    emissions: np.ndarray,
    num_samples: int,
    lang: Optional[str] = None,
    lead_sec: float = LEAD_SEC,
) -> AlignResult:
    roman = [romanize(u.text, lang) for u in units]
    check_coverage(roman, "verse text")
    merged = merge_empty_units(units, roman)
    texts = [m[2] for m in merged]
    tokens, ranges = build_targets(texts)

    states = align_states(emissions, tokens, blank=mms.BLANK)
    spans = token_spans(emissions, states, tokens)  # one per target position

    first_frames, last_end_frames, scores = [], [], []
    for first, last in ranges:
        unit_spans = [spans[p] for p in range(first, last + 1) if tokens[p] != mms.DICTIONARY[mms.STAR]]
        first_frames.append(unit_spans[0].start)
        last_end_frames.append(unit_spans[-1].end)
        scores.append(float(np.mean([s.score for s in unit_spans])))

    frame_sec = mms.FRAME_SEC
    duration_ms = int(round(num_samples * 1000 / mms.SAMPLE_RATE))
    starts = place_boundaries(first_frames, last_end_frames, frame_sec, lead_sec)
    start_ms = [int(round(s * 1000)) for s in starts]
    segments = []
    for i, m in enumerate(merged):
        end = start_ms[i + 1] if i + 1 < len(merged) else duration_ms
        segments.append(Segment(m[0], m[1], start_ms[i], max(end, start_ms[i]), round(scores[i], 3)))
    return AlignResult(
        segments=segments,
        intro_end_ms=start_ms[0],
        duration_ms=duration_ms,
        char_counts=[letter_count(t) for t in texts],
        used_uroman=any(r.used_uroman for r in roman),
    )


def align_audio(units: Sequence[Unit], wave: np.ndarray, lang: Optional[str] = None, device=None) -> AlignResult:
    emissions = mms.compute_emissions(wave, device=device)
    return align_units(units, emissions, wave.size, lang=lang)
