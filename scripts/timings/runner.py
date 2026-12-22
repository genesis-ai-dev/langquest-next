"""One aligner of the batch run of verse timings (.github/workflows/timings.yml).

Claims timing jobs through the app Worker's /api/timing-jobs (apps/web/worker/timingJobs.ts) with the
job's GitHub OIDC token, times each chapter with fia-align (tools/fia-align), saves each chapter's
timing@1 as it is made, and ends the job. A chapter the job saved before is not done again. Near its
time limit it lets go of its job, so the next run goes on from there. Audio is deleted after each
chapter (fia-align does it); only timings leave the runner.

  python runner.py --minutes 320 [--name 3]

Needs BIBLE_BRAIN_ACCESS_KEY and the job's ACTIONS_ID_TOKEN_REQUEST_URL / _TOKEN (id-token: write).
Bible Brain calls are paced (--gap seconds between calls, 3 by default), because the app shares the key.

When Bible Brain refuses this machine rather than one Bible (it cannot read even the list of Bibles:
a 403, too many requests, a server error, no answer), the runner gives its job back and stops: it never
ends a job for that. On 19 December 2026 one runner whose address Bible Brain refused ended all 606 waiting
jobs as "refused" in 30 minutes.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
from typing import Any, Dict, List, Optional
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen

from fia_align import dbp
from fia_align.pipeline import AlignError, BibleBrainRun
from fia_align.romanize import RomanizationError

API = os.environ.get("TIMING_JOBS_URL", "https://next.langquest.org/api/timing-jobs")
AUDIENCE = "https://next.langquest.org/api/timing-jobs"
SAVE_EVERY = 5


class MachineRefused(RuntimeError):
    """Bible Brain refuses this machine, or cannot be reached: not a fault of the job's Bible."""


def machine_refused(client: dbp.BibleBrain, e: BaseException) -> bool:
    """True when Bible Brain refuses this machine, not the job's Bible: the error is one that could be
    either (not a missing chapter), and this machine cannot read even the list of Bibles, which every
    key may read. A Bible that only our key may not read stays the Bible's fault, so one such Bible
    cannot stop every runner in turn."""
    if isinstance(e, MachineRefused):
        return True
    if not isinstance(e, dbp.BibleBrainError) or isinstance(e, dbp.NotAvailable):
        return False
    try:
        client.get("/bibles", limit=1)
        return False
    except dbp.BibleBrainError:
        return True


def log(msg: str) -> None:
    print(msg, file=sys.stderr, flush=True)


class Door:
    """The Worker's /api/timing-jobs, with this job's OIDC token (asked again every few minutes)."""

    def __init__(self) -> None:
        self._token: Optional[str] = None
        self._until = 0.0

    def token(self) -> str:
        if self._token and time.time() < self._until:
            return self._token
        url, bearer = os.environ.get("ACTIONS_ID_TOKEN_REQUEST_URL"), os.environ.get("ACTIONS_ID_TOKEN_REQUEST_TOKEN")
        if not url or not bearer:
            raise RuntimeError("no GitHub OIDC token here: this runs only in timings.yml with id-token: write")
        req = Request(f"{url}&audience={quote(AUDIENCE, safe='')}", headers={"Authorization": f"bearer {bearer}"})
        with urlopen(req, timeout=60) as r:
            self._token = json.loads(r.read())["value"]
        self._until = time.time() + 240
        return self._token

    def call(self, action: str, body: Dict[str, Any]) -> Any:
        data = json.dumps(body, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        last: Exception = RuntimeError("no try")
        for attempt in range(6):
            req = Request(f"{API}?{action}=1", data=data, method="POST", headers={
                "Authorization": f"Bearer {self.token()}", "Content-Type": "application/json",
                # Cloudflare refuses Python's own User-Agent (error 1010) in front of the Worker.
                "User-Agent": dbp.USER_AGENT})
            try:
                with urlopen(req, timeout=120) as r:
                    return json.loads(r.read() or b"{}").get(action)
            except HTTPError as e:
                detail = (e.read() or b"")[:300].decode("utf-8", "replace")
                last = RuntimeError(f"/api/timing-jobs?{action}: HTTP {e.code} {detail}")
                # The Worker can refuse a good token for a moment, while it reads GitHub's keys: ask with a new one.
                if e.code == 401:
                    self._token = None
                elif e.code < 500 and e.code != 429:
                    raise last from None
            except (URLError, TimeoutError) as e:
                last = RuntimeError(f"/api/timing-jobs?{action}: {type(e).__name__}")
            time.sleep(min(60, 3 * 2 ** attempt))
        raise last


class PacedBibleBrain(dbp.BibleBrain):
    """fia-align's client with at least `gap` seconds between API calls (the media files are not counted)."""

    def __init__(self, key: str, gap: float):
        super().__init__(key)
        self.gap = gap
        self._last = 0.0

    def get(self, path: str, **query):
        wait = self._last + self.gap - time.time()
        if wait > 0:
            time.sleep(wait)
        self._last = time.time()
        return super().get(path, **query)


def run_job(job: dict, door: Door, client: dbp.BibleBrain, deadline: float) -> bool:
    """Times one job's chapters. False when the time ran out and the job was let go."""
    job_id = job["job_id"]
    saved = set(job.get("saved") or [])
    run = BibleBrainRun(client=client, bible_id=job["bible_id"], audio_fileset=job["audio_fileset"],
                        text_fileset=job.get("text_fileset") or None, versification=job.get("versification") or "eng")
    books = [b.upper() for b in (job.get("books") or [])] or run.books()
    plan = []
    for b in books:
        try:
            plan.append((b, run.chapters(b)))
        except dbp.NotAvailable:
            pass
    total = sum(len(c) for _, c in plan)
    done = sum(1 for b, chs in plan for c in chs if f"{b} {c}" in saved)
    passed = failed = 0
    errors: List[str] = []
    batch: List[dict] = []

    def flush(note: str) -> None:
        nonlocal batch
        if batch:
            door.call("save", {"job": job_id, "results": batch})
            batch = []
        door.call("progress", {"job": job_id, "done": done, "total": total, "note": note[:500]})

    door.call("progress", {"job": job_id, "done": done, "total": total, "note": f"start {job['audio_fileset']}: {len(plan)} books, {total} chapters, {done} saved before"})
    for book, chapters in plan:
        missing = False
        for i, ch in enumerate(chapters):
            if f"{book} {ch}" in saved:
                continue
            if time.time() > deadline:
                flush(f"time limit at {book} {ch}; the next run goes on")
                door.call("release", {"job": job_id})
                return False
            t0 = time.time()
            try:
                doc = run.chapter(book, ch)
            except dbp.DownloadForbidden as e:
                if machine_refused(client, e):
                    flush(f"Bible Brain refuses this machine at {book} {ch}; another runner goes on")
                    raise MachineRefused(str(e)) from None
                flush("Bible Brain /download refuses this recording")
                door.call("finish", {"job": job_id, "error": "Bible Brain /download refuses this recording for our key"})
                return True
            except RomanizationError as e:
                flush(f"text cannot be romanized: {e}")
                door.call("finish", {"job": job_id, "error": f"text cannot be romanized: {str(e)[:300]}"})
                return True
            except dbp.NotAvailable as e:
                if i == 0:  # the recording has no such book (a portion): skip the book
                    done += len(chapters)
                    missing = True
                    break
                errors.append(f"{book} {ch}: {e}")
                done += 1
                continue
            except (AlignError, dbp.BibleBrainError, ValueError, RuntimeError) as e:
                if machine_refused(client, e):
                    flush(f"Bible Brain refuses this machine at {book} {ch}; another runner goes on")
                    raise MachineRefused(str(e)) from None
                errors.append(f"{book} {ch}: {str(e)[:200]}")
                done += 1
                continue
            done += 1
            ok = bool(doc["check"]["ok"])
            passed, failed = passed + ok, failed + (not ok)
            batch.append(doc)
            log(f"{job['audio_fileset']} {book} {ch}: {doc['source']} {'ok' if ok else 'FAIL'} "
                f"{doc['audio']['durationMs'] / 1000:.0f}s audio in {time.time() - t0:.0f}s")
            if len(batch) >= SAVE_EVERY:
                flush(f"{book} {ch}: {passed} passed, {failed} failed the check, {len(errors)} errors")
        if missing:
            log(f"{job['audio_fileset']}: no {book}")
    flush(f"done: {passed} passed, {failed} failed the check, {len(errors)} errors")
    error = None
    if passed + failed == 0 and not saved:
        error = "no chapter could be timed" + (f" ({errors[0]})" if errors else "")
    elif errors:
        error = f"{len(errors)} chapters failed: " + "; ".join(errors[:10])
    door.call("finish", {"job": job_id, "error": error})
    return True


def serve(door: Door, client: dbp.BibleBrain, deadline: float, name: str, max_jobs: int = 0) -> int:
    """Claims and times jobs until none waits, the time runs out, or Bible Brain refuses this machine (1)."""
    n = 0
    while time.time() < deadline:
        job = door.call("claim", {"worker": name})
        if not job:
            log("no job waits")
            break
        log(f"job {job['job_id']}: {job['bible_id']} {job['audio_fileset']} {len(job.get('books') or [])} books, {len(job.get('saved') or [])} chapters saved before")
        try:
            if not run_job(job, door, client, deadline):
                break
        except Exception as e:  # noqa: BLE001 - the job says what went wrong, and the runner goes on
            if machine_refused(client, e):
                log(f"job {job['job_id']}: Bible Brain refuses this machine ({e}); the job goes back, this runner stops")
                door.call("release", {"job": job["job_id"]})
                return 1
            msg = f"{type(e).__name__}: {e}"[:2000]
            log(f"job {job['job_id']}: {msg}")
            try:
                door.call("finish", {"job": job["job_id"], "error": msg})
            except Exception as e2:  # noqa: BLE001
                log(f"could not end the job: {e2}")
        n += 1
        if max_jobs and n >= max_jobs:
            break
    return 0


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--minutes", type=float, default=320, help="stop taking chapters after this long")
    p.add_argument("--name", default="1")
    p.add_argument("--gap", type=float, default=3.0, help="seconds between Bible Brain API calls")
    p.add_argument("--max-jobs", type=int, default=0)
    args = p.parse_args()
    client = PacedBibleBrain(os.environ["BIBLE_BRAIN_ACCESS_KEY"], args.gap)
    return serve(Door(), client, time.time() + args.minutes * 60, args.name, args.max_jobs)


if __name__ == "__main__":
    sys.exit(main())
