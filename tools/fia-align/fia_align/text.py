"""Verse units: the text side of an alignment.

A unit is a verse range with its text.  A bridge ("38-39") is one unit.
Units come from DBP ``text_plain`` rows or from a local text file.
"""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable, List, Sequence


@dataclass
class Unit:
    verse_start: int
    verse_end: int
    text: str

    def label(self) -> str:
        if self.verse_end == self.verse_start:
            return str(self.verse_start)
        return f"{self.verse_start}-{self.verse_end}"


def canonical_json(obj) -> str:
    """Keys sorted, no whitespace, UTF-8 (not ASCII-escaped)."""
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def clean_text(text: str) -> str:
    text = re.sub(r"<[^>]+>", " ", text or "")
    return re.sub(r"\s+", " ", text).strip()


def _int(v) -> int:
    m = re.match(r"\s*(\d+)", str(v))
    if not m:
        raise ValueError(f"not a verse number: {v!r}")
    return int(m.group(1))


def units_from_dbp(rows: Iterable[dict]) -> List[Unit]:
    """Convert ``/bibles/filesets/{text}/{book}/{ch}`` rows to units.

    Rows sharing a verse number are joined; ``verse_end`` > ``verse_start``
    makes a bridge.  Verses inside an earlier bridge are dropped.
    """
    by_start = {}
    for r in rows:
        if r.get("verse_start") in (None, ""):
            continue
        vs = _int(r["verse_start"])
        try:
            ve = _int(r.get("verse_end") or vs)
        except ValueError:
            ve = vs
        ve = max(ve, vs)
        text = clean_text(str(r.get("verse_text") or ""))
        if vs in by_start:
            u = by_start[vs]
            u.verse_end = max(u.verse_end, ve)
            u.text = (u.text + " " + text).strip()
        else:
            by_start[vs] = Unit(vs, ve, text)
    units: List[Unit] = []
    for vs in sorted(by_start):
        u = by_start[vs]
        if units and vs <= units[-1].verse_end:
            prev = units[-1]
            prev.verse_end = max(prev.verse_end, u.verse_end)
            prev.text = (prev.text + " " + u.text).strip()
            continue
        units.append(u)
    return units


_LINE = re.compile(r"^\s*(?:\\v\s+)?(\d+)(?:\s*[-–]\s*(\d+))?(?:[\t ]+|[.:)]\s*)(.*)$")


def parse_text_file(path: Path) -> List[Unit]:
    """Read a local text file.

    * ``.json``: ``[{"verseStart": 1, "verseEnd": 1, "text": "..."}]`` (or
      ``{"verses": [...]}``; ``verse``/``v`` accepted for ``verseStart``).
    * otherwise lines like ``12 text``, ``12-13 text``, ``\\v 12 text``;
      unnumbered lines continue the previous verse.  A file with no numbered
      lines at all is treated as one unit per non-empty line, numbered 1..n
      (useful for recordings that are not Bible verses).
    """
    path = Path(path)
    raw = path.read_text(encoding="utf-8-sig")
    if path.suffix.lower() == ".json":
        data = json.loads(raw)
        if isinstance(data, dict):
            data = data.get("verses") or data.get("units") or data.get("segments") or []
        units = []
        for i, item in enumerate(data, 1):
            vs = item.get("verseStart", item.get("verse", item.get("v", i)))
            ve = item.get("verseEnd", vs)
            units.append(Unit(int(vs), max(int(ve), int(vs)), clean_text(str(item.get("text", "")))))
        return sorted(units, key=lambda u: u.verse_start)

    lines = [ln.rstrip() for ln in raw.splitlines()]
    numbered = [ln for ln in lines if _LINE.match(ln)]
    if not numbered:
        return [Unit(i, i, clean_text(ln)) for i, ln in enumerate((x for x in lines if x.strip()), 1)]
    units: List[Unit] = []
    for ln in lines:
        if not ln.strip():
            continue
        m = _LINE.match(ln)
        if m:
            vs = int(m.group(1))
            ve = int(m.group(2)) if m.group(2) else vs
            units.append(Unit(vs, max(vs, ve), clean_text(m.group(3))))
        elif units:
            units[-1].text = clean_text(units[-1].text + " " + ln)
    return units


def text_hash_payload(units: Sequence[Unit]) -> str:
    return canonical_json([{"text": u.text, "verseEnd": u.verse_end, "verseStart": u.verse_start} for u in units])


def text_sha256(units: Sequence[Unit]) -> str:
    return hashlib.sha256(text_hash_payload(units).encode("utf-8")).hexdigest()
