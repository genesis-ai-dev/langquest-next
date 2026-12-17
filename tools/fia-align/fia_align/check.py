"""Automated sanity check: Caleb's "proportion test" made numeric.

For a correct alignment, each verse takes roughly the same share of the
chapter's audio (after the intro) as its share of the chapter's text.  We
compare the cumulative share of romanized letters with the cumulative share
of audio time at every verse boundary:

    dev_i = | chars(1..i) / chars(all)  -  (end_i - intro) / (duration - intro) |

and report the max and mean over boundaries.  A chapter passes when both are
under thresholds calibrated on known-good alignments (FRAPDVA Luke after
manual correction, FONBSB, FRALSN, YORDPI, YORYOR Luke; FCBH timings) --
see README "Automated check" for the numbers.

Per-verse flags (informational, they do not fail the chapter by themselves):

* ``low-score``  mean CTC probability of the verse's letters < LOW_SCORE
* ``too-fast`` / ``too-slow``  letters per second above FAST_FLAG or below
  SLOW_FLAG times the chapter median

A verse whose rate is beyond FAST_FAIL / SLOW_FAIL times the median gets an
``implausible-duration`` flag and fails the chapter: on 120 known-good Luke
chapters every verse was within 0.46x-1.63x of its chapter's median rate,
while text/audio mismatches produce verses at 0.12x (43 s for 46 letters)
and collapsed alignments produce verses at 10x and more.
"""

from __future__ import annotations

from statistics import median
from typing import List, Optional, Sequence

# Calibrated thresholds (see README "Automated check").
MAX_DEVIATION = 0.08
MEAN_DEVIATION = 0.04
LOW_SCORE = 0.5
FAST_FLAG = 2.0
SLOW_FLAG = 0.4
FAST_FAIL = 2.5
SLOW_FAIL = 0.25


def proportion_check(
    segments: Sequence[dict],
    char_counts: Sequence[int],
    duration_ms: int,
    intro_end_ms: int,
    max_deviation: float = MAX_DEVIATION,
    mean_deviation: float = MEAN_DEVIATION,
) -> dict:
    """``segments``: dicts with startMs/endMs/verseStart/score (timing@1 shape)."""
    n = len(segments)
    if n != len(char_counts):
        raise ValueError("one char count per segment required")
    total_chars = float(sum(char_counts))
    span = float(duration_ms - intro_end_ms)
    flags: List[dict] = []
    if n == 0 or total_chars <= 0 or span <= 0:
        return {"ok": False, "maxDeviation": 1.0, "meanDeviation": 1.0,
                "flags": [{"verseStart": segments[0]["verseStart"] if n else 0, "reason": "empty"}]}

    devs = []
    cum_chars = 0.0
    for i in range(n - 1):
        cum_chars += char_counts[i]
        t_share = cum_chars / total_chars
        a_share = (segments[i]["endMs"] - intro_end_ms) / span
        devs.append(abs(t_share - a_share))
    max_dev = max(devs) if devs else 0.0
    mean_dev = sum(devs) / len(devs) if devs else 0.0

    rates = []
    for seg, c in zip(segments, char_counts):
        dur = (seg["endMs"] - seg["startMs"]) / 1000.0
        rates.append(c / dur if dur > 0 else float("inf"))
    finite = [r for r in rates if r != float("inf")]
    med = median(finite) if finite else 0.0

    implausible = False
    for i, (seg, c) in enumerate(zip(segments, char_counts)):
        score = seg.get("score")
        if score is not None and score < LOW_SCORE:
            flags.append({"verseStart": seg["verseStart"], "reason": "low-score"})
        if med <= 0 or c <= 0:
            continue
        ratio = rates[i] / med
        last = i == n - 1  # the last verse also carries trailing music/silence
        if ratio > FAST_FAIL or (not last and ratio < SLOW_FAIL):
            implausible = True
            flags.append({"verseStart": seg["verseStart"], "reason": "implausible-duration"})
        elif ratio > FAST_FLAG:
            flags.append({"verseStart": seg["verseStart"], "reason": "too-fast"})
        elif not last and ratio < SLOW_FLAG:
            flags.append({"verseStart": seg["verseStart"], "reason": "too-slow"})

    ok = max_dev <= max_deviation and mean_dev <= mean_deviation and not implausible
    return {
        "ok": bool(ok),
        "maxDeviation": round(max_dev, 4),
        "meanDeviation": round(mean_dev, 4),
        "flags": flags,
    }


def chars_for_segments(segments: Sequence[dict], unit_chars: dict) -> List[int]:
    """Sum per-verse letter counts (``{verse_start: letters}``) into segment ranges."""
    out = []
    for seg in segments:
        out.append(sum(c for v, c in unit_chars.items() if seg["verseStart"] <= v <= seg["verseEnd"]))
    return out
