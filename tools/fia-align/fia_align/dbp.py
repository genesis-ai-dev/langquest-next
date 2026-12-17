"""Bible Brain (DBP v4) client.

License rules enforced here (Bible Brain license section 4):

* audio is fetched only through ``/download/{fileset}/{book}/{chapter}``; a
  403 there means the fileset may not be taken offline, and we refuse it;
* text comes only from ``text_plain`` filesets through the API;
* HLS stream filesets (``audio_stream``, ``audio_drama_stream``) are rejected.

The API key and signed media URLs are never logged or put in exceptions.
"""

from __future__ import annotations

import json
import os
import time
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

BASE = "https://4.dbt.io/api"
KEY_NAMES = ("BIBLE_BRAIN_ACCESS_KEY", "DBP_API_KEY", "BIBLEBRAIN_API_KEY")
USER_AGENT = "fia-align (+https://github.com/genesis-ai-dev/langquest-next)"


class BibleBrainError(RuntimeError):
    def __init__(self, msg: str, status: int = 0):
        super().__init__(msg)
        self.status = status


class DownloadForbidden(BibleBrainError):
    """The fileset is not licensed for offline use with this key."""


class NotAvailable(BibleBrainError):
    """The book/chapter does not exist in this fileset."""


def load_key(env_file: Optional[Path] = None) -> str:
    """Key from the environment, else from ``env_file`` / ``./.env``. Never printed."""
    for name in KEY_NAMES:
        v = os.environ.get(name, "").strip()
        if v:
            return v
    path = Path(env_file) if env_file else Path.cwd() / ".env"
    if path.is_file():
        for line in path.read_text().splitlines():
            line = line.strip()
            for name in KEY_NAMES:
                if line.startswith(name + "="):
                    return line.split("=", 1)[1].strip().strip('"').strip("'")
    return ""


AUDIO_TYPES = ("audio", "audio_drama")
STREAM_TYPES = ("audio_stream", "audio_drama_stream", "video_stream")


def size_covers(size: str, testament: str) -> bool:
    size = (size or "").upper()
    if size == "C":
        return True
    return testament.upper() in size


class BibleBrain:
    def __init__(self, key: str, base: Optional[str] = None, timeout: float = 120.0, retries: int = 3):
        if not key:
            raise BibleBrainError("no Bible Brain API key (set BIBLE_BRAIN_ACCESS_KEY)")
        self._key = key
        self.base = (base or os.environ.get("FIA_BIBLEBRAIN_BASE") or BASE).rstrip("/")
        self.timeout = timeout
        self.retries = retries
        self._cache: Dict[str, Any] = {}

    # ── transport ──────────────────────────────────────────────────

    def get(self, path: str, **query) -> Any:
        params = {"v": 4, **{k: v for k, v in query.items() if v is not None}, "key": self._key}
        url = f"{self.base}{path}?{urlencode(params)}"
        last: Optional[Exception] = None
        for attempt in range(self.retries):
            try:
                req = Request(url, headers={"Accept": "application/json", "User-Agent": USER_AGENT})
                with urlopen(req, timeout=self.timeout) as resp:
                    return json.loads(resp.read().decode("utf-8"))
            except HTTPError as e:
                if e.code in (429, 500, 502, 503, 504) and attempt + 1 < self.retries:
                    time.sleep(2 ** attempt)
                    continue
                cls = DownloadForbidden if e.code == 403 else NotAvailable if e.code == 404 else BibleBrainError
                raise cls(f"Bible Brain GET {path} -> HTTP {e.code}", e.code) from None
            except (URLError, TimeoutError, ValueError) as e:
                last = e
                if attempt + 1 < self.retries:
                    time.sleep(2 ** attempt)
        reason = getattr(last, "reason", last)
        raise BibleBrainError(f"Bible Brain GET {path} failed: {type(last).__name__}: {str(reason)[:120]}")

    def fetch_media(self, url: str) -> bytes:
        """Download a signed media URL (from /download). The URL is never logged."""
        last: Optional[Exception] = None
        for attempt in range(self.retries):
            try:
                req = Request(url, headers={"User-Agent": USER_AGENT, "Accept": "*/*"})
                with urlopen(req, timeout=max(self.timeout, 300)) as resp:
                    return resp.read()
            except HTTPError as e:
                last = BibleBrainError(f"media download -> HTTP {e.code}", e.code)
                if e.code < 500:
                    break
            except (URLError, TimeoutError) as e:
                last = BibleBrainError(f"media download failed: {type(e).__name__}")
            time.sleep(2 ** attempt)
        raise last or BibleBrainError("media download failed")

    def _cached(self, key: str, fn):
        if key not in self._cache:
            self._cache[key] = fn()
        return self._cache[key]

    # ── metadata ───────────────────────────────────────────────────

    def bible(self, bible_id: str) -> dict:
        def load():
            body = self.get(f"/bibles/{bible_id}")
            data = body.get("data", body) if isinstance(body, dict) else body
            if not isinstance(data, dict):
                raise BibleBrainError(f"unexpected /bibles/{bible_id} response")
            return data
        return self._cached(f"bible:{bible_id}", load)

    def filesets(self, bible_id: str) -> List[dict]:
        out, seen = [], set()
        for _group, items in (self.bible(bible_id).get("filesets") or {}).items():
            for fs in items if isinstance(items, list) else []:
                if fs.get("id") and fs["id"] not in seen:
                    seen.add(fs["id"])
                    out.append(fs)
        return out

    def fileset(self, bible_id: str, fileset_id: str) -> dict:
        for fs in self.filesets(bible_id):
            if fs["id"] == fileset_id:
                return fs
        raise BibleBrainError(f"fileset {fileset_id} is not part of bible {bible_id}")

    def books(self, bible_id: str) -> List[dict]:
        return list(self.bible(bible_id).get("books") or [])

    def timestamp_filesets(self) -> set:
        def load():
            body = self.get("/timestamps")
            rows = body.get("data", body) if isinstance(body, dict) else body
            return {r.get("fileset_id") for r in rows or [] if isinstance(r, dict)}
        return self._cached("timestamps", load)

    def fcbh_fileset_for(self, audio_fileset: str) -> Optional[str]:
        """The fileset whose FCBH timestamps apply to ``audio_fileset`` (or None)."""
        listed = self.timestamp_filesets()
        base = audio_fileset.split("-", 1)[0]  # ENGESVN1DA-opus16 -> ENGESVN1DA
        for cand in (audio_fileset, base):
            if cand in listed:
                return cand
        return None

    def timestamps(self, fileset_id: str, book: str, chapter: int) -> List[dict]:
        body = self.get(f"/timestamps/{fileset_id}/{book}/{chapter}")
        return list(body.get("data") or []) if isinstance(body, dict) else []

    def text_rows(self, text_fileset: str, book: str, chapter: int) -> List[dict]:
        body = self.get(f"/bibles/filesets/{text_fileset}/{book}/{chapter}")
        rows = list(body.get("data") or []) if isinstance(body, dict) else []
        if not rows:
            raise NotAvailable(f"{text_fileset} has no text for {book} {chapter}", 404)
        return rows

    def download_row(self, fileset_id: str, book: str, chapter: int) -> dict:
        """``/download`` metadata for one chapter: signed path, size, duration."""
        try:
            body = self.get(f"/download/{fileset_id}/{book}/{chapter}")
        except DownloadForbidden:
            raise DownloadForbidden(
                f"{fileset_id}: Bible Brain /download returned 403 -- this fileset is not licensed "
                "for offline use with this key, so it cannot be aligned (license section 4).", 403) from None
        rows = body.get("data") if isinstance(body, dict) else None
        if not rows:
            raise NotAvailable(f"{fileset_id} has no audio for {book} {chapter}", 404)
        row = rows[0]
        if not row.get("path"):
            raise NotAvailable(f"{fileset_id} {book} {chapter}: no download path", 404)
        return row

    def stream_row(self, fileset_id: str, book: str, chapter: int) -> dict:
        """Streaming metadata (duration) without taking the audio offline."""
        body = self.get(f"/bibles/filesets/{fileset_id}/{book}/{chapter}")
        rows = body.get("data") if isinstance(body, dict) else None
        if not rows:
            raise NotAvailable(f"{fileset_id} has no audio for {book} {chapter}", 404)
        return rows[0]


def check_audio_fileset(fs: dict) -> None:
    t = (fs.get("type") or "").lower()
    if t in STREAM_TYPES or "stream" in t:
        raise BibleBrainError(
            f"{fs.get('id')} is an HLS stream fileset ({t}); align the matching mp3/opus "
            "fileset instead (streams cannot be downloaded or hashed).")
    if t not in AUDIO_TYPES:
        raise BibleBrainError(f"{fs.get('id')} is not an audio fileset (type {t!r})")


def choose_text_fileset(filesets: List[dict], audio_fs: dict, testament: str) -> Optional[str]:
    """The ``text_plain`` fileset of the same bible that matches the audio.

    It must cover the book's testament; ties prefer the same size code as
    the audio and the same id stem (ENGBERN1DA -> ENGBERN_ET).
    """
    audio_id = audio_fs.get("id", "")
    audio_size = (audio_fs.get("size") or "").upper()
    best, best_score = None, None
    for fs in filesets:
        if (fs.get("type") or "").lower() != "text_plain":
            continue
        size = (fs.get("size") or "").upper()
        if not size_covers(size, testament) and size != "P":
            continue
        score = (
            2 if size_covers(size, testament) else 0,
            1 if size == audio_size else 0,
            1 if fs["id"][:7] == audio_id[:7] else 0,
            -len(fs["id"]),
        )
        if best_score is None or score > best_score or (score == best_score and fs["id"] < best):
            best, best_score = fs["id"], score
    return best


def book_testament(books: List[dict], book: str) -> str:
    for b in books:
        if b.get("book_id") == book:
            return (b.get("testament") or "").upper() or ("NT" if book in NT_BOOKS else "OT")
    return "NT" if book in NT_BOOKS else "OT"


NT_BOOKS = {
    "MAT", "MRK", "LUK", "JHN", "ACT", "ROM", "1CO", "2CO", "GAL", "EPH", "PHP", "COL", "1TH",
    "2TH", "1TI", "2TI", "TIT", "PHM", "HEB", "JAS", "1PE", "2PE", "1JN", "2JN", "3JN", "JUD", "REV",
}
