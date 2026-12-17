import json

from fia_align.text import Unit
from fia_align.timing import build_timing, compare, dumps, fcbh_to_segments, make_end_to_end

FCBH_ROWS = [
    {"book": "MRK", "chapter": "1", "verse_start": "0", "timestamp": 0},
    {"book": "MRK", "chapter": "1", "verse_start": "1", "timestamp": 3.35},
    {"book": "MRK", "chapter": "1", "verse_start": "2", "timestamp": 7.92},
    {"book": "MRK", "chapter": "1", "verse_start": "3", "timestamp": 16.34},
    {"book": "MRK", "chapter": "1", "verse_start": "4", "timestamp": 22.59},
]


def test_fcbh_rows_to_segments():
    segs = fcbh_to_segments(FCBH_ROWS, 30000)
    assert [(s["verseStart"], s["verseEnd"], s["startMs"], s["endMs"]) for s in segs] == [
        (1, 1, 3350, 7920), (2, 2, 7920, 16340), (3, 3, 16340, 22590), (4, 4, 22590, 30000)]
    assert all(s["score"] is None for s in segs)


def test_fcbh_mapped_onto_text_bridges_and_missing_rows():
    units = [Unit(1, 1, "a"), Unit(2, 3, "b"), Unit(4, 4, "c"), Unit(5, 5, "d")]
    segs = fcbh_to_segments(FCBH_ROWS, 30000, units)  # no row for verse 5
    assert [(s["verseStart"], s["verseEnd"], s["startMs"]) for s in segs] == [(1, 1, 3350), (2, 3, 7920), (4, 5, 22590)]
    assert segs[-1]["endMs"] == 30000


def test_fcbh_gap_in_numbering_without_text():
    rows = [{"verse_start": "1", "timestamp": 1}, {"verse_start": "3", "timestamp": 5}]
    segs = fcbh_to_segments(rows, 9000)
    assert [(s["verseStart"], s["verseEnd"]) for s in segs] == [(1, 2), (3, 3)]


def doc():
    return build_timing(
        book="gen", chapter=1, versification="eng",
        audio={"sha256": "ab", "durationMs": 20000, "bytes": 10, "codec": "mp3",
               "source": {"provider": "biblebrain", "bibleId": "ENGESV", "filesetId": "ENGESVO1DA"}},
        text={"sha256": "cd", "source": {"provider": "biblebrain", "filesetId": "ENGESVO_ET"}},
        segments=[{"verseStart": 2, "verseEnd": 2, "startMs": 9000, "endMs": 0, "score": 0.9},
                  {"verseStart": 1, "verseEnd": 1, "startMs": 4100, "endMs": 0, "score": 0.83456}],
        source="ctc", normalization="fia-rom-1",
        check={"ok": True, "maxDeviation": 0.01, "meanDeviation": 0.005, "flags": []}, duration_ms=20000)


def test_timing_document_shape():
    d = doc()
    assert set(d) == {"format", "book", "chapter", "versification", "audio", "text", "introEndMs",
                      "segments", "source", "aligner", "check"}
    assert d["format"] == "timing@1" and d["book"] == "GEN" and d["introEndMs"] == 4100
    assert [(s["verseStart"], s["startMs"], s["endMs"]) for s in d["segments"]] == [(1, 4100, 9000), (2, 9000, 20000)]
    assert d["segments"][0]["score"] == 0.835
    assert d["aligner"] == {"name": "fia-align", "version": "1.0.0", "model": "MMS_FA", "normalization": "fia-rom-1"}


def test_canonical_form():
    s = dumps(doc())
    assert ": " not in s and ", " not in s and "\n" not in s
    assert s == json.dumps(json.loads(s), sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    assert s.startswith('{"aligner":')


def test_end_to_end_clamps_to_duration():
    segs = make_end_to_end([{"verseStart": 1, "verseEnd": 1, "startMs": 500, "endMs": 0, "score": None},
                            {"verseStart": 2, "verseEnd": 2, "startMs": 99999, "endMs": 0, "score": None}], 1000)
    assert segs[-1]["startMs"] == 1000 and segs[-1]["endMs"] == 1000 and segs[0]["endMs"] == 1000


def test_compare():
    a = {"segments": [{"verseStart": v, "startMs": t} for v, t in [(1, 1000), (2, 5000), (3, 9000)]]}
    b = {"segments": [{"verseStart": v, "startMs": t} for v, t in [(1, 1500), (2, 5100), (3, 8700)]]}
    c = compare(a, b)
    assert c["n"] == 2 and c["median"] == 0.2 and c["introEnd"] == -0.5
