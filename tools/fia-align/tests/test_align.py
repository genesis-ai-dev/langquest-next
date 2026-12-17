import numpy as np
import pytest

from fia_align import model as mms
from fia_align.align import align_units, build_targets, merge_empty_units, place_boundaries
from fia_align.romanize import RomanizationError, romanize
from fia_align.text import Unit


def synthetic_emissions(T, letters_at):
    """letters_at: {frame: char}. Letters are likely only at their frame; star is free."""
    em = np.full((T, len(mms.LABELS) + 1), -12.0, np.float32)
    em[:, mms.BLANK] = -1.0
    em[:, mms.DICTIONARY["*"]] = 0.0
    for f, ch in letters_at.items():
        em[f, mms.DICTIONARY[ch]] = -0.01
    return em


def place(word, frame, out):
    for i, ch in enumerate(word):
        out[frame + i] = ch


def test_bridge_is_one_segment_and_segments_are_end_to_end():
    letters = {}
    place("ab", 50, letters)
    place("cd", 60, letters)
    place("ef", 100, letters)
    place("gh", 150, letters)
    T = 250
    n = (T - 1) * mms.FRAME_SAMPLES + mms.RECEPTIVE_SAMPLES
    units = [Unit(1, 1, "Ab, cd."), Unit(2, 3, "ef"), Unit(4, 4, "gh!")]
    res = align_units(units, synthetic_emissions(T, letters), n)
    segs = [(s.verse_start, s.verse_end, s.start_ms, s.end_ms) for s in res.segments]
    assert segs == [(1, 1, 700, 1620), (2, 3, 1620, 2520), (4, 4, 2520, 5005)]
    assert res.intro_end_ms == 700 and res.duration_ms == 5005
    assert res.char_counts == [4, 2, 2]
    assert all(s.score > 0.9 for s in res.segments)


def test_boundary_midpoint_vs_lead():
    fs = 0.02
    # long gap: midpoint (earlier than first - lead) wins
    assert place_boundaries([100, 200], [110, 0], fs, 0.3)[1] == pytest.approx((2.2 + 4.0) / 2)
    # short gap (0.4 s): first - lead is earlier than the midpoint
    assert place_boundaries([100, 200], [180, 0], fs, 0.3)[1] == pytest.approx(3.7)
    # gap shorter than the lead: clamp to the gap start
    assert place_boundaries([100, 200], [195, 0], fs, 0.3)[1] == pytest.approx(3.9)
    # first verse: lead before the first letter, never negative
    assert place_boundaries([5], [0], fs, 0.3)[0] == 0.0


def test_empty_units_fold_into_neighbours():
    units = [Unit(1, 1, "-"), Unit(2, 2, "abc"), Unit(3, 3, "12"), Unit(4, 4, "de")]
    merged = merge_empty_units(units, [romanize(u.text) for u in units])
    assert [(m[0], m[1]) for m in merged] == [(1, 3), (4, 4)]


def test_targets_track_unit_letter_ranges():
    tokens, ranges = build_targets(["ab c", "d"])
    star = mms.DICTIONARY["*"]
    assert tokens == [star, mms.DICTIONARY["a"], mms.DICTIONARY["b"], star, mms.DICTIONARY["c"], star,
                      mms.DICTIONARY["d"], star]
    assert ranges == [(1, 4), (6, 6)]


def test_unromanizable_text_raises(monkeypatch):
    from fia_align import romanize as R

    monkeypatch.setattr(R, "_UROMAN", False)
    em = synthetic_emissions(100, {})
    with pytest.raises(RomanizationError):
        align_units([Unit(1, 1, "שלום עולם")], em, 100 * 320 + 80)
