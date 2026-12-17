"""Chapter / book / bible runs, from Bible Brain or local files."""

from __future__ import annotations

import shutil
import sys
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable, Dict, List, Optional

from . import dbp
from .align import AlignResult, align_audio, letter_count
from .check import proportion_check
from .model import CheckpointMismatch
from .romanize import NORMALIZATION_VERSION, RomanizationError, check_coverage, normalization_id, romanize
from .text import Unit, parse_text_file, text_sha256, units_from_dbp
from .timing import build_timing, fcbh_to_segments, segment_dict, sha256_bytes, sha256_file


def log(msg: str) -> None:
    print(msg, file=sys.stderr, flush=True)


class AlignError(RuntimeError):
    pass


# ── shared helpers ─────────────────────────────────────────────────

def unit_letter_counts(units: List[Unit], lang: Optional[str] = None) -> Dict[int, int]:
    """Romanized letters per unit, keyed by verse_start (for checking non-CTC timings)."""
    return {u.verse_start: letter_count(romanize(u.text, lang).text) for u in units}


def _check_segments(segments: List[dict], units: Optional[List[Unit]], duration_ms: int, lang=None) -> dict:
    if not units:
        return {"ok": False, "maxDeviation": None, "meanDeviation": None,
                "flags": [{"verseStart": segments[0]["verseStart"] if segments else 0, "reason": "no-text"}]}
    counts = unit_letter_counts(units, lang)
    chars = [sum(c for v, c in counts.items() if s["verseStart"] <= v <= s["verseEnd"]) for s in segments]
    return proportion_check(segments, chars, duration_ms, segments[0]["startMs"])


def _ctc_doc(res: AlignResult, *, book, chapter, versification, audio, text) -> dict:
    segs = [segment_dict(s.verse_start, s.verse_end, s.start_ms, s.end_ms, s.score) for s in res.segments]
    check = proportion_check(segs, res.char_counts, res.duration_ms, res.intro_end_ms)
    return build_timing(
        book=book, chapter=chapter, versification=versification, audio=audio, text=text,
        segments=segs, source="ctc", normalization=normalization_id(res.used_uroman),
        check=check, duration_ms=res.duration_ms,
    )


def _decode(path: Path):
    from .model import decode_audio, probe_codec

    wave = decode_audio(path)
    return wave, probe_codec(path)


def _duration_ms(num_samples: int) -> int:
    from .model import SAMPLE_RATE

    return int(round(num_samples * 1000 / SAMPLE_RATE))


# ── local files ────────────────────────────────────────────────────

def run_local(
    text_file: Path,
    audio_file: Path,
    book: str,
    chapter: int,
    versification: str = "eng",
    lang: Optional[str] = None,
    device=None,
) -> dict:
    units = parse_text_file(Path(text_file))
    if not units:
        raise AlignError(f"{text_file}: no text")
    wave, codec = _decode(Path(audio_file))
    res = align_audio(units, wave, lang=lang, device=device)
    audio = {
        "sha256": sha256_file(Path(audio_file)),
        "durationMs": res.duration_ms,
        "bytes": Path(audio_file).stat().st_size,
        "codec": codec,
        "source": {"provider": "file", "name": Path(audio_file).name},
    }
    text = {"sha256": text_sha256(units), "source": {"provider": "file", "name": Path(text_file).name}}
    return _ctc_doc(res, book=book, chapter=chapter, versification=versification, audio=audio, text=text)


# ── Bible Brain ────────────────────────────────────────────────────

@dataclass
class BibleBrainRun:
    """Aligns chapters of one audio fileset; caches API metadata between chapters."""

    client: dbp.BibleBrain
    bible_id: str
    audio_fileset: str
    text_fileset: Optional[str] = None
    versification: str = "eng"
    keep_audio: Optional[Path] = None  # local research only; default deletes audio after each chapter
    use_fcbh: bool = True
    fcbh_fallback: bool = True  # if FCBH timings fail the check, try CTC and keep it if it passes
    lang: Optional[str] = None
    device: object = None
    _text_by_testament: Dict[str, Optional[str]] = field(default_factory=dict)

    def __post_init__(self):
        self.bible_id = self.bible_id.upper()
        self.audio_fileset = self.audio_fileset.upper() if "-" not in self.audio_fileset else self.audio_fileset
        self.fs = self.client.fileset(self.bible_id, self.audio_fileset)
        dbp.check_audio_fileset(self.fs)
        if self.lang is None:
            self.lang = self.client.bible(self.bible_id).get("iso")

    # text -------------------------------------------------------------
    def text_fileset_for(self, book: str) -> str:
        if self.text_fileset:
            return self.text_fileset
        testament = dbp.book_testament(self.client.books(self.bible_id), book)
        if testament not in self._text_by_testament:
            self._text_by_testament[testament] = dbp.choose_text_fileset(
                self.client.filesets(self.bible_id), self.fs, testament)
        tf = self._text_by_testament[testament]
        if not tf:
            raise AlignError(f"{self.bible_id} has no text_plain fileset covering {testament}; "
                             "text must come from the Bible Brain API (no scraping)")
        return tf

    def units(self, book: str, chapter: int):
        tf = self.text_fileset_for(book)
        return tf, units_from_dbp(self.client.text_rows(tf, book, chapter))

    # chapters ---------------------------------------------------------
    def chapters(self, book: str) -> List[int]:
        for b in self.client.books(self.bible_id):
            if b.get("book_id") == book:
                return sorted(int(c) for c in b.get("chapters") or [])
        raise dbp.NotAvailable(f"{self.bible_id} has no book {book}", 404)

    def books(self) -> List[str]:
        size = (self.fs.get("size") or "").upper()
        out = []
        for b in self.client.books(self.bible_id):
            t = (b.get("testament") or dbp.book_testament([], b.get("book_id", ""))).upper()
            if size in ("", "P") or dbp.size_covers(size, t):
                out.append(b["book_id"])
        return out

    def chapter(self, book: str, chapter: int) -> dict:
        book = book.upper()
        audio_src = {"provider": "biblebrain", "bibleId": self.bible_id, "filesetId": self.audio_fileset}
        tf, units = self.units(book, chapter)
        text = {"sha256": text_sha256(units), "source": {"provider": "biblebrain", "filesetId": tf}}
        check_coverage([romanize(u.text, self.lang) for u in units], f"{tf} {book} {chapter}")

        fcbh_fs = self.client.fcbh_fileset_for(self.audio_fileset) if self.use_fcbh else None
        fcbh_rows = self.client.timestamps(fcbh_fs, book, chapter) if fcbh_fs else []

        try:
            row = self.client.download_row(self.audio_fileset, book, chapter)
        except dbp.DownloadForbidden:
            if not fcbh_rows:
                raise
            # FCBH timings need no offline audio; we just cannot hash the bytes.
            srow = self.client.stream_row(self.audio_fileset, book, chapter)
            duration_ms = int(round(float(srow.get("duration") or 0) * 1000))
            audio = {"sha256": None, "durationMs": duration_ms, "bytes": srow.get("filesize_in_bytes"),
                     "codec": self.fs.get("codec") or "unknown", "source": audio_src}
            return self._fcbh_doc(fcbh_rows, units, book, chapter, audio, text, duration_ms)

        tmpdir = Path(tempfile.mkdtemp(prefix="fia-align-"))
        try:
            ext = ".webm" if "opus" in (self.fs.get("codec") or "") else ".mp3"
            path = tmpdir / f"{self.audio_fileset}_{book}_{chapter:03d}{ext}"
            data = self.client.fetch_media(row["path"])
            path.write_bytes(data)
            wave, codec = _decode(path)
            duration_ms = _duration_ms(wave.size)
            audio = {"sha256": sha256_bytes(data), "durationMs": duration_ms, "bytes": len(data),
                     "codec": codec, "source": audio_src}
            if fcbh_rows:
                doc = self._fcbh_doc(fcbh_rows, units, book, chapter, audio, text, duration_ms)
                if doc["check"]["ok"] or not self.fcbh_fallback:
                    return doc
                log(f"  {book} {chapter}: FCBH timings fail the check ({doc['check']['maxDeviation']}); trying CTC")
                ctc = self._align(units, wave, book, chapter, audio, text)
                if ctc["check"]["ok"]:
                    return ctc
                return doc
            return self._align(units, wave, book, chapter, audio, text)
        finally:
            if self.keep_audio:
                Path(self.keep_audio).mkdir(parents=True, exist_ok=True)
                for p in tmpdir.iterdir():
                    shutil.move(str(p), str(Path(self.keep_audio) / p.name))
            shutil.rmtree(tmpdir, ignore_errors=True)

    def _align(self, units, wave, book, chapter, audio, text) -> dict:
        res = align_audio(units, wave, lang=self.lang, device=self.device)
        return _ctc_doc(res, book=book, chapter=chapter, versification=self.versification, audio=audio, text=text)

    def _fcbh_doc(self, rows, units, book, chapter, audio, text, duration_ms) -> dict:
        segs = fcbh_to_segments(rows, duration_ms, units)
        if not segs:
            raise AlignError(f"FCBH timestamps for {book} {chapter} are empty")
        check = _check_segments(segs, units, duration_ms, self.lang)
        return build_timing(
            book=book, chapter=chapter, versification=self.versification, audio=audio, text=text,
            segments=segs, source="fcbh", normalization=NORMALIZATION_VERSION, check=check,
            duration_ms=duration_ms,
        )


def chapter_filename(book: str, chapter: int) -> str:
    return f"{book.upper()}_{int(chapter):03d}.json"


def run_book(run: BibleBrainRun, book: str, out_dir: Optional[Path] = None, force: bool = False,
             on_chapter: Optional[Callable[[str, int, Optional[dict], Optional[str]], None]] = None,
             chapters: Optional[List[int]] = None) -> List[dict]:
    """Align every chapter of ``book``. Writes ``out_dir/BOOK_CCC.json`` when given.

    ``on_chapter(book, chapter, doc_or_None, error_or_None)`` is called after each chapter.
    A 403 from /download aborts (the whole fileset is refused).
    """
    from .timing import read_timing, write_timing

    docs = []
    chapter_list = chapters or run.chapters(book)
    for i, ch in enumerate(chapter_list):
        dest = Path(out_dir) / chapter_filename(book, ch) if out_dir else None
        if dest and dest.is_file() and not force:
            doc = read_timing(dest)
            log(f"  {book} {ch}: exists, skipping")
            docs.append(doc)
            if on_chapter:
                on_chapter(book, ch, doc, None)
            continue
        try:
            doc = run.chapter(book, ch)
        except (dbp.DownloadForbidden, RomanizationError, CheckpointMismatch):
            raise  # applies to the whole fileset / text / model: stop loudly
        except dbp.NotAvailable as e:
            if i == 0 and not chapters:
                log(f"  {book}: not in {run.audio_fileset} ({e}); skipping book")
                if on_chapter:
                    on_chapter(book, ch, None, f"book not available: {e}")
                return docs
            log(f"  {book} {ch}: FAILED: {e}")
            if on_chapter:
                on_chapter(book, ch, None, str(e))
            continue
        except (AlignError, dbp.BibleBrainError, ValueError, RuntimeError) as e:
            log(f"  {book} {ch}: FAILED: {e}")
            if on_chapter:
                on_chapter(book, ch, None, str(e))
            continue
        c = doc["check"]
        log(f"  {book} {ch}: {doc['source']} {len(doc['segments'])} segments, check "
            f"{'ok' if c['ok'] else 'FAIL'} (max {c['maxDeviation']}, mean {c['meanDeviation']}, "
            f"{len(c['flags'])} flags)")
        if dest:
            write_timing(doc, dest)
        docs.append(doc)
        if on_chapter:
            on_chapter(book, ch, doc, None)
    return docs
