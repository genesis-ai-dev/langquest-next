"""The ``timing@1`` document: building, FCBH conversion, comparison."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from statistics import median
from typing import Dict, Iterable, List, Optional, Sequence

from . import __version__
from .check import proportion_check
from .text import Unit, canonical_json

FORMAT = "timing@1"
ALIGNER_NAME = "fia-align"


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def segment_dict(verse_start: int, verse_end: int, start_ms: int, end_ms: int, score: Optional[float]) -> dict:
    return {"verseStart": int(verse_start), "verseEnd": int(verse_end), "startMs": int(start_ms),
            "endMs": int(end_ms), "score": None if score is None else round(float(score), 3)}


def make_end_to_end(segments: List[dict], duration_ms: int) -> List[dict]:
    """Sort by start, then set every endMs to the next startMs (last = duration)."""
    segs = [segment_dict(s["verseStart"], s["verseEnd"], min(max(0, int(s["startMs"])), int(duration_ms)), 0,
                         s.get("score")) for s in segments]
    segs.sort(key=lambda s: (s["startMs"], s["verseStart"]))
    for i, s in enumerate(segs):
        s["endMs"] = segs[i + 1]["startMs"] if i + 1 < len(segs) else int(duration_ms)
    return segs


def build_timing(
    *,
    book: str,
    chapter: int,
    versification: str,
    audio: dict,
    text: dict,
    segments: List[dict],
    source: str,
    normalization: str,
    check: dict,
    duration_ms: int,
) -> dict:
    segments = make_end_to_end(segments, duration_ms)
    return {
        "format": FORMAT,
        "book": book.upper(),
        "chapter": int(chapter),
        "versification": versification,
        "audio": audio,
        "text": text,
        "introEndMs": segments[0]["startMs"] if segments else 0,
        "segments": segments,
        "source": source,
        "aligner": {"name": ALIGNER_NAME, "version": __version__, "model": "MMS_FA",
                    "normalization": normalization},
        "check": check,
    }


def dumps(doc: dict) -> str:
    return canonical_json(doc)


def write_timing(doc: dict, path: Path) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(dumps(doc), encoding="utf-8")
    tmp.replace(path)


def read_timing(path: Path) -> dict:
    doc = json.loads(Path(path).read_text(encoding="utf-8"))
    if doc.get("format") != FORMAT:
        raise ValueError(f"{path}: not a {FORMAT} document")
    return doc


def recheck(segments: List[dict], unit_chars: Dict[int, int], duration_ms: int) -> dict:
    from .check import chars_for_segments

    chars = chars_for_segments(segments, unit_chars)
    intro = segments[0]["startMs"] if segments else 0
    return proportion_check(segments, chars, duration_ms, intro)


# ── FCBH timestamps ────────────────────────────────────────────────

def _verse_num(v) -> Optional[int]:
    s = str(v).strip()
    digits = ""
    for c in s:
        if c.isdigit():
            digits += c
        else:
            break
    return int(digits) if digits else None


def fcbh_to_segments(rows: Iterable[dict], duration_ms: int, units: Optional[Sequence[Unit]] = None) -> List[dict]:
    """Convert ``/timestamps/{fs}/{book}/{ch}`` rows to end-to-end segments.

    Each row is a verse start time in seconds; verse "0" covers the intro, so
    the first real verse's start is ``introEndMs``.  With ``units`` (the text's
    verse ranges) rows are mapped onto them, so a bridge "38-39" becomes one
    segment; verses with no row are folded into the previous segment.
    """
    starts: Dict[int, int] = {}
    for r in rows:
        v = _verse_num(r.get("verse_start"))
        ts = r.get("timestamp")
        if v is None or v == 0 or ts is None:
            continue
        ms = int(round(float(ts) * 1000))
        if v not in starts:
            starts[v] = ms
    if not starts:
        return []

    if units:
        ranges = [(u.verse_start, u.verse_end) for u in units]
        # rows for verses beyond the text (or before it) still need a home
        last_text = ranges[-1][1]
        extra = sorted(v for v in starts if v > last_text)
        if extra:
            ranges[-1] = (ranges[-1][0], max(extra))
    else:
        vs = sorted(starts)
        ranges = [(v, (vs[i + 1] - 1) if i + 1 < len(vs) else v) for i, v in enumerate(vs)]

    segs: List[dict] = []
    for a, b in ranges:
        times = [starts[v] for v in range(a, b + 1) if v in starts]
        if not times:
            if segs:
                segs[-1]["verseEnd"] = b
            continue
        t = times[0]
        if segs and t < segs[-1]["startMs"]:
            # non-monotonic row: keep order, fold into the previous segment
            segs[-1]["verseEnd"] = b
            continue
        segs.append(segment_dict(a, b, t, t, None))
    if segs and units and segs[0]["verseStart"] > units[0].verse_start:
        segs[0]["verseStart"] = units[0].verse_start
    return make_end_to_end(segs, duration_ms)


# ── comparison ─────────────────────────────────────────────────────

def compare(a: dict, b: dict) -> dict:
    """Boundary differences (seconds) between two timing docs, by verseStart."""
    sa = {s["verseStart"]: s["startMs"] for s in a["segments"]}
    sb = {s["verseStart"]: s["startMs"] for s in b["segments"]}
    common = sorted(set(sa) & set(sb))
    first = min(common) if common else None
    diffs = [abs(sa[v] - sb[v]) / 1000.0 for v in common if v != first]
    signed = [(sa[v] - sb[v]) / 1000.0 for v in common if v != first]
    if not diffs:
        return {"n": 0}
    d = sorted(diffs)
    return {
        "n": len(d),
        "median": round(median(d), 3),
        "p90": round(d[min(len(d) - 1, int(0.9 * len(d)))], 3),
        "max": round(d[-1], 3),
        "meanSigned": round(sum(signed) / len(signed), 3),
        "introEnd": round((sa[first] - sb[first]) / 1000.0, 3) if first is not None else None,
    }
