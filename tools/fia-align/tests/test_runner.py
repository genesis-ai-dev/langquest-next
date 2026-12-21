"""scripts/timings/runner.py: a machine Bible Brain refuses gives its job back; a refused Bible ends its job."""
import importlib.util
import sys
import time

from fia_align import dbp

from pathlib import Path

spec = importlib.util.spec_from_file_location("timings_runner", Path(__file__).resolve().parents[3] / "scripts" / "timings" / "runner.py")
runner = importlib.util.module_from_spec(spec)
sys.modules["timings_runner"] = runner
spec.loader.exec_module(runner)


class FakeDoor:
    """/api/timing-jobs: hands out the jobs given, records every call."""

    def __init__(self, jobs):
        self.jobs = list(jobs)
        self.calls = []

    def call(self, action, body):
        self.calls.append((action, body))
        if action == "claim":
            return self.jobs.pop(0) if self.jobs else None
        return None

    def actions(self):
        return [a for a, _ in self.calls if a != "progress"]


def job(n):
    return {"job_id": f"job-{n}", "bible_id": f"BIB{n}", "audio_fileset": f"BIB{n}N1DA", "books": [], "saved": []}


def serve(server, door):
    client = dbp.BibleBrain("TESTKEY", base=server.url, retries=1)
    return runner.serve(door, client, time.time() + 60, "t")


def test_refused_machine_gives_the_job_back_and_stops(fake_server):
    # Bible Brain answers 403 to everything this machine asks, the list of Bibles too.
    for n in (1, 2, 3):
        fake_server.routes[("GET", f"/bibles/BIB{n}")] = (403, {})
    fake_server.routes[("GET", "/bibles")] = (403, {})
    door = FakeDoor([job(1), job(2), job(3)])
    assert serve(fake_server, door) == 1
    assert door.actions() == ["claim", "release"], door.calls
    assert door.calls[-1] == ("release", {"job": "job-1"})
    assert len(door.jobs) == 2, "the other jobs must stay in the queue"


def test_one_refused_bible_ends_only_its_job(fake_server):
    # Only this Bible is refused; the machine still reads the list of Bibles, so the runner goes on.
    fake_server.routes[("GET", "/bibles/BIB1")] = (403, {})
    fake_server.routes[("GET", "/bibles")] = (200, {"data": [{"abbr": "ENGTST"}]})
    door = FakeDoor([job(1)])
    assert serve(fake_server, door) == 0
    assert door.actions() == ["claim", "finish", "claim"], door.calls
    assert "HTTP 403" in door.calls[1][1]["error"]


def test_machine_refused_ignores_missing_chapters_and_align_errors(fake_server):
    client = dbp.BibleBrain("TESTKEY", base=fake_server.url, retries=1)
    assert not runner.machine_refused(client, dbp.NotAvailable("no MRK 1", 404))
    assert not runner.machine_refused(client, ValueError("bad text"))
    assert not any(r["path"] == "/bibles" for r in fake_server.requests)
