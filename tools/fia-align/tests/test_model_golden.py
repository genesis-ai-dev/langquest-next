"""Tests that need the MMS_FA checkpoint (and, for the golden test, the network)."""
import os
import warnings
from pathlib import Path

import numpy as np
import pytest

from conftest import REPO, requires_model

pytestmark = [pytest.mark.model, requires_model]


@pytest.mark.skipif(os.environ.get("FIA_SKIP_BUNDLE_TEST") == "1", reason="disabled")
def test_checkpoint_loader_matches_torchaudio_bundle():
    import torch

    from fia_align import model as mms

    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            bundle_model = mms._build_from_bundle().eval()
    except Exception as e:  # torchaudio without pipelines: our loader is the only path anyway
        pytest.skip(f"torchaudio.pipelines.MMS_FA unavailable: {e}")
    ours = mms._build_from_checkpoint(mms.checkpoint_path()).eval()
    x = torch.from_numpy(np.random.default_rng(0).normal(size=(1, 48000)).astype(np.float32))
    with torch.inference_mode():
        a, _ = bundle_model(x)
        b, _ = ours(x)
    assert torch.equal(a, b)
    del bundle_model


def golden_audio() -> Path:
    root = Path(os.environ.get("FIA_GOLDEN_AUDIO_ROOT", REPO / "output"))
    return root / "YORDPI_YORDPIN1DA_LUK" / "audio" / "LUK_01.mp3"


@pytest.mark.network
def test_golden_yordpi_luke_1_matches_fcbh():
    """Re-align an already-downloaded chapter and compare with FCBH's own timestamps."""
    audio = golden_audio()
    if not audio.is_file():
        pytest.skip(f"{audio} not present (set FIA_GOLDEN_AUDIO_ROOT)")
    from fia_align import dbp
    from fia_align.align import align_audio
    from fia_align.model import decode_audio
    from fia_align.pipeline import _check_segments
    from fia_align.text import units_from_dbp
    from fia_align.timing import compare, fcbh_to_segments, segment_dict

    key = dbp.load_key()
    if not key:
        pytest.skip("no BIBLE_BRAIN_ACCESS_KEY")
    client = dbp.BibleBrain(key)
    units = units_from_dbp(client.text_rows("YORDPIN_ET", "LUK", 1))
    wave = decode_audio(audio)
    res = align_audio(units, wave, lang="yor")
    ours = {"segments": [segment_dict(s.verse_start, s.verse_end, s.start_ms, s.end_ms, s.score) for s in res.segments]}
    fcbh_segs = fcbh_to_segments(client.timestamps("YORDPIN1DA", "LUK", 1), res.duration_ms, units)
    stats = compare(ours, {"segments": fcbh_segs})
    print("golden YORDPI LUK 1 vs FCBH:", stats)
    fcbh_check = _check_segments(fcbh_segs, units, res.duration_ms, "yor")
    print("FCBH check:", fcbh_check)
    assert stats["n"] >= 70
    assert stats["median"] < 0.4 and stats["p90"] < 1.0
