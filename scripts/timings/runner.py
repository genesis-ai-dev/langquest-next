"""One aligner of the batch run of verse timings (.github/workflows/timings.yml).

Claims timing jobs through the app Worker's /api/timing-jobs (apps/web/worker/timingJobs.ts) with the
job's GitHub OIDC token, times each chapter with fia-align (tools/fia-align), saves each chapter's
timing@1 as it is made, and ends the job. A chapter the job saved before is not done again. Near its
time limit it lets go of its job, so the next run goes on from there. Audio is deleted after each
chapter (fia-align does it); only timings leave the runner. When Bible Brain does not give a Bible's
own page, the job is not ended: it waits an hour for another run, and a runner refused three Bibles in
a row stops (BibleUnread).

  python runner.py --minutes 320 [--name 3]

Needs BIBLE_BRAIN_ACCESS_KEY and the job's ACTIONS_ID_TOKEN_REQUEST_URL / _TOKEN (id-token: write).
Bible Brain calls are paced (--gap seconds between calls, 3 by default), because the app shares the key.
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
                if e.code < 500 and e.code != 429:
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


class BibleUnread(Exception):
    """Bible Brain did not give this runner the Bible's own page (/bibles/{id}): its books and recordings.

    Not an error of the job: the license refusal is a 403 of /download, and the plan queued only Bibles
    Bible Brain lists. Bible Brain has refused one runner's machine with 403 on every Bible for half an
    hour while the other runners went on (LAN-517). The job stays claimed, so the claim gives it to a
    run again after an hour (timing_job_claim); it is not ended, so the queue keeps it.
    """


# A runner that cannot read this many Bibles in a row stops: Bible Brain refuses its machine, and each
# claim would only take another job off the queue for an hour.
UNREAD_IN_A_ROW = 3


def run_job(job: dict, door: Door, client: dbp.BibleBrain, deadline: float) -> bool:
    """Times one job's chapters. False when the time ran out and the job was let go.

    Raises BibleUnread, before it reports anything, when Bible Brain does not give the Bible's page."""
    job_id = job["job_id"]
    saved = set(job.get("saved") or [])
    try:
        client.bible(job["bible_id"].upper())  # kept by the client for the run below
    except dbp.NotAvailable:
        raise
    except dbp.BibleBrainError as e:
        raise BibleUnread(str(e)) from None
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
            except dbp.DownloadForbidden:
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


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--minutes", type=float, default=320, help="stop taking chapters after this long")
    p.add_argument("--name", default="1")
    p.add_argument("--gap", type=float, default=3.0, help="seconds between Bible Brain API calls")
    p.add_argument("--max-jobs", type=int, default=0)
    args = p.parse_args()
    deadline = time.time() + args.minutes * 60
    door = Door()
    client = PacedBibleBrain(os.environ["BIBLE_BRAIN_ACCESS_KEY"], args.gap)
    n = unread = 0
    while time.time() < deadline:
        job = door.call("claim", {"worker": args.name})
        if not job:
            log("no job waits")
            break
        log(f"job {job['job_id']}: {job['bible_id']} {job['audio_fileset']} {len(job.get('books') or [])} books, {len(job.get('saved') or [])} chapters saved before")
        unread_now = False
        try:
            if not run_job(job, door, client, deadline):
                break
        except BibleUnread as e:
            unread_now = True
            log(f"job {job['job_id']}: {e}; the job waits an hour for another run")
        except Exception as e:  # noqa: BLE001 - the job says what went wrong, and the runner goes on
            msg = f"{type(e).__name__}: {e}"[:2000]
            log(f"job {job['job_id']}: {msg}")
            try:
                door.call("finish", {"job": job["job_id"], "error": msg})
            except Exception as e2:  # noqa: BLE001
                log(f"could not end the job: {e2}")
        unread = unread + 1 if unread_now else 0
        if unread >= UNREAD_IN_A_ROW:
            log(f"Bible Brain gave no Bible's page {unread} times in a row: this runner stops")
            break
        n += 1
        if args.max_jobs and n >= args.max_jobs:
            break
    return 0


if __name__ == "__main__":
    sys.exit(main())
