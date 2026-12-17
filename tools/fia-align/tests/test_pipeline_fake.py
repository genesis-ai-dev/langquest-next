"""BibleBrainRun against a fake Bible Brain server (no model needed: FCBH path)."""
import hashlib
import shutil
import subprocess
import tempfile
from pathlib import Path

import pytest

from fia_align import dbp, pipeline
from fia_align.timing import read_timing

pytestmark = pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg not installed")

VERSES = ["In the beginning was the Word", "and the Word was with God and the Word was God",
          "He was with God in the beginning", "Through him all things were made"]


@pytest.fixture(scope="module")
def mp3(tmp_path_factory):
    p = tmp_path_factory.mktemp("a") / "tone.mp3"
    subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=12",
                    "-ac", "1", "-ar", "16000", str(p)], check=True)
    return p.read_bytes()


def setup_bb(server, mp3, download_status=200, fcbh=True):
    total_letters = sum(len(v.replace(" ", "")) for v in VERSES)
    t, rows = 1.0, [{"verse_start": "0", "timestamp": 0}]
    for i, v in enumerate(VERSES, 1):
        rows.append({"verse_start": str(i), "timestamp": round(t, 2)})
        t += 11.0 * len(v.replace(" ", "")) / total_letters - 0.01
    server.routes.update({
        ("GET", "/bibles/ENGTST"): (200, {"data": {"abbr": "ENGTST", "iso": "eng", "books": [
            {"book_id": "JHN", "testament": "NT", "chapters": [1]}],
            "filesets": {"dbp-prod": [
                {"id": "ENGTSTN1DA", "type": "audio", "size": "NT", "codec": "mp3"},
                {"id": "ENGTSTN_ET", "type": "text_plain", "size": "NT"},
                {"id": "ENGTSTO_ET", "type": "text_plain", "size": "OT"}]}}}),
        ("GET", "/timestamps"): (200, [{"fileset_id": "ENGTSTN1DA"}] if fcbh else []),
        ("GET", "/timestamps/ENGTSTN1DA/JHN/1"): (200, {"data": rows}),
        ("GET", "/bibles/filesets/ENGTSTN_ET/JHN/1"): (200, {"data": [
            {"verse_start": i, "verse_end": i, "verse_text": v} for i, v in enumerate(VERSES, 1)]}),
        ("GET", "/download/ENGTSTN1DA/JHN/1"): (download_status, {"data": [
            {"path": server.url + "/media/ENGTSTN1DA_JHN_001.mp3"}]} if download_status == 200 else {}),
        ("GET", "/bibles/filesets/ENGTSTN1DA/JHN/1"): (200, {"data": [{"path": "x", "duration": 12}]}),
        ("GET", "/media/ENGTSTN1DA_JHN_001.mp3"): (200, mp3),
    })


def run_for(server, **kw):
    client = dbp.BibleBrain("TESTKEY", base=server.url, retries=1)
    return pipeline.BibleBrainRun(client=client, bible_id="ENGTST", audio_fileset="ENGTSTN1DA", **kw)


def test_fcbh_chapter_uses_download_and_deletes_audio(fake_server, mp3, monkeypatch):
    setup_bb(fake_server, mp3)
    made = []
    real = tempfile.mkdtemp
    monkeypatch.setattr(pipeline.tempfile, "mkdtemp", lambda **k: made.append(real(**k)) or made[-1])
    doc = run_for(fake_server).chapter("JHN", 1)
    assert doc["source"] == "fcbh"
    assert doc["audio"]["sha256"] == hashlib.sha256(mp3).hexdigest() and doc["audio"]["bytes"] == len(mp3)
    assert doc["audio"]["codec"] == "mp3" and abs(doc["audio"]["durationMs"] - 12000) < 100
    assert doc["text"]["source"] == {"provider": "biblebrain", "filesetId": "ENGTSTN_ET"}
    assert doc["introEndMs"] == 1000 and doc["segments"][-1]["endMs"] == doc["audio"]["durationMs"]
    assert doc["check"]["ok"], doc["check"]
    assert made and not Path(made[0]).exists(), "downloaded audio must be deleted after the chapter"
    paths = [r["path"] for r in fake_server.requests]
    assert "/download/ENGTSTN1DA/JHN/1" in paths


def test_keep_audio_flag(fake_server, mp3, tmp_path):
    setup_bb(fake_server, mp3)
    run_for(fake_server, keep_audio=tmp_path / "kept").chapter("JHN", 1)
    assert [p.name for p in (tmp_path / "kept").iterdir()] == ["ENGTSTN1DA_JHN_001.mp3"]


def test_403_without_fcbh_refuses(fake_server, mp3):
    setup_bb(fake_server, mp3, download_status=403, fcbh=False)
    with pytest.raises(dbp.DownloadForbidden, match="403"):
        run_for(fake_server).chapter("JHN", 1)
    assert not any(r["path"].startswith("/media/") for r in fake_server.requests)


def test_403_with_fcbh_emits_timings_without_audio(fake_server, mp3):
    setup_bb(fake_server, mp3, download_status=403)
    doc = run_for(fake_server).chapter("JHN", 1)
    assert doc["source"] == "fcbh" and doc["audio"]["sha256"] is None and doc["audio"]["durationMs"] == 12000
    assert not any(r["path"].startswith("/media/") for r in fake_server.requests)


def test_run_book_writes_canonical_files(fake_server, mp3, tmp_path):
    setup_bb(fake_server, mp3)
    docs = pipeline.run_book(run_for(fake_server), "JHN", out_dir=tmp_path)
    out = tmp_path / "JHN_001.json"
    assert len(docs) == 1 and read_timing(out)["chapter"] == 1
    assert "\n" not in out.read_text() and ", " not in out.read_text()
