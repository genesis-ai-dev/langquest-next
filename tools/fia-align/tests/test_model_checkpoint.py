"""The MMS_FA checkpoint is checked against its SHA-256 before torch reads it.

torch before 2.10 can run code from a crafted checkpoint even with
``weights_only=True`` (GHSA-63cw-57p8-fm3p), and the file comes from a
download or the Actions cache. These tests swap the file and go through
``load_model``, as the timings runner does, with a stand-in for torch that
records what ``torch.load`` was given: no real torch or 1.2 GB file needed.
"""
import hashlib
import re
import sys
import types

import pytest

from conftest import REPO
from fia_align import model as mms


class TorchLoadReached(Exception):
    """Not a RuntimeError: a refusal must come before torch.load, not from it."""


def fake_torch(monkeypatch, download_bytes=b""):
    seen = types.SimpleNamespace(loaded=[], downloads=[])

    def load(path, **kwargs):
        seen.loaded.append(path)
        raise TorchLoadReached(path)

    def download_url_to_file(url, dst, **kwargs):
        seen.downloads.append(url)
        with open(dst, "wb") as f:
            f.write(download_bytes)

    torch = types.ModuleType("torch")
    torch.load = load
    torch.hub = types.ModuleType("torch.hub")
    torch.hub.download_url_to_file = download_url_to_file
    torch.hub.get_dir = lambda: "/nonexistent"
    torch.set_grad_enabled = lambda flag: None
    torchaudio = types.ModuleType("torchaudio")
    torchaudio.models = types.ModuleType("torchaudio.models")
    torchaudio.models.wav2vec2_model = lambda **kw: None
    for name, mod in (("torch", torch), ("torch.hub", torch.hub),
                      ("torchaudio", torchaudio), ("torchaudio.models", torchaudio.models)):
        monkeypatch.setitem(sys.modules, name, mod)
    monkeypatch.setattr(mms, "_MODEL_CACHE", {})
    return seen


def test_a_swapped_checkpoint_never_reaches_torch_load(tmp_path, monkeypatch):
    swapped = tmp_path / "model.pt"
    swapped.write_bytes(b"a file that is not the MMS_FA weights")
    monkeypatch.setenv("FIA_MMS_FA_CHECKPOINT", str(swapped))
    seen = fake_torch(monkeypatch)

    with pytest.raises(RuntimeError, match="is not the MMS_FA checkpoint"):
        mms.load_model(device="cpu")
    assert seen.loaded == []


def test_a_downloaded_checkpoint_is_checked_too(tmp_path, monkeypatch):
    target = tmp_path / "hub" / "checkpoints" / "model.pt"
    monkeypatch.setenv("FIA_MMS_FA_CHECKPOINT", str(target))
    seen = fake_torch(monkeypatch, download_bytes=b"what a changed download server sends")

    with pytest.raises(RuntimeError, match="is not the MMS_FA checkpoint"):
        mms.load_model(device="cpu")
    assert seen.downloads == [mms.CHECKPOINT_URL]
    assert seen.loaded == []


def test_the_right_checkpoint_is_loaded(tmp_path, monkeypatch):
    good = tmp_path / "model.pt"
    good.write_bytes(b"stand-in weights")
    monkeypatch.setattr(mms, "CHECKPOINT_SHA256", hashlib.sha256(b"stand-in weights").hexdigest())
    monkeypatch.setenv("FIA_MMS_FA_CHECKPOINT", str(good))
    seen = fake_torch(monkeypatch)

    with pytest.raises(TorchLoadReached):
        mms.load_model(device="cpu")
    assert seen.loaded == [str(good)] and seen.downloads == []


def test_the_actions_cache_key_names_the_same_checkpoint():
    action = (REPO.parent.parent / ".github" / "actions" / "fia-align" / "action.yml").read_text()
    key = re.search(r"key:\s*mms-fa-([0-9a-f]{16})\b", action)
    assert key, "the MMS_FA cache key in action.yml is no longer mms-fa-<16 hex digits>"
    assert mms.CHECKPOINT_SHA256.startswith(key.group(1))


def test_a_book_run_stops_at_a_refused_checkpoint():
    from fia_align import pipeline

    class Run:
        audio_fileset = "TESTN1DA"
        tried = []

        def chapters(self, book):
            return [1, 2, 3]

        def chapter(self, book, ch):
            self.tried.append(ch)
            raise mms.CheckpointMismatch("refused")

    run = Run()
    with pytest.raises(mms.CheckpointMismatch):
        pipeline.run_book(run, "JHN")
    assert run.tried == [1]
