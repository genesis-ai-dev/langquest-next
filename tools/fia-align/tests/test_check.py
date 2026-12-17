from fia_align.check import proportion_check


def segs_from(starts, duration, scores=None):
    out = []
    for i, s in enumerate(starts):
        e = starts[i + 1] if i + 1 < len(starts) else duration
        out.append({"verseStart": i + 1, "verseEnd": i + 1, "startMs": s, "endMs": e,
                    "score": None if scores is None else scores[i]})
    return out


def test_proportional_alignment_passes():
    chars = [50, 100, 75, 25, 60, 90]
    intro, rate = 4000, 80  # ms per letter
    starts, t = [], intro
    for c in chars:
        starts.append(t)
        t += c * rate
    r = proportion_check(segs_from(starts, t), chars, t, intro)
    assert r["ok"] and r["maxDeviation"] == 0 and r["flags"] == []


def test_collapsed_verses_fail():
    chars = [80] * 12
    starts = [1000 + i * 6000 for i in range(12)]
    starts[5:9] = [31000, 31020, 31040, 31060]  # four verses squeezed into 80 ms
    r = proportion_check(segs_from(starts, 73000), chars, 73000, 1000)
    assert not r["ok"]
    assert any(f["reason"] == "implausible-duration" for f in r["flags"])


def test_global_drift_fails_on_deviation():
    chars = [100] * 10
    # every verse in the first half is twice as long as in the second half
    starts, t = [], 0
    for i in range(10):
        starts.append(t)
        t += 10000 if i < 5 else 5000
    r = proportion_check(segs_from(starts, t), chars, t, 0)
    assert r["maxDeviation"] > 0.15 and not r["ok"]


def test_short_first_verse_like_esv_gen_1_1_is_flagged():
    chars = [44, 80, 90, 70, 85, 75]
    durs = [1200, 6000, 6800, 5200, 6400, 5600]
    starts, t = [], 0
    for d in durs:
        starts.append(t)
        t += d
    r = proportion_check(segs_from(starts, t), chars, t, 0)
    assert {"verseStart": 1, "reason": "implausible-duration"} in r["flags"]


def test_low_score_flag_is_informational():
    chars = [50, 50]
    r = proportion_check(segs_from([0, 5000], 10000, [0.3, 0.9]), chars, 10000, 0)
    assert r["ok"] and r["flags"] == [{"verseStart": 1, "reason": "low-score"}]
