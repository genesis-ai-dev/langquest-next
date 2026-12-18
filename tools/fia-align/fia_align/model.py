"""MMS_FA acoustic model: loading, device choice, audio decoding, emissions.

The MMS_FA weights (Meta, CC BY-NC 4.0) are a wav2vec2 CTC model over 28
romanized labels.  We build the network with ``torchaudio.models`` and load
the checkpoint ourselves, so we do not depend on ``torchaudio.pipelines``
(whose bundles are in maintenance mode); if the checkpoint is missing we
download it from Meta into the same torch-hub cache.

The checkpoint's SHA-256 is checked before ``torch.load`` reads a byte of it:
a crafted checkpoint can run code even with ``weights_only=True`` in torch
before 2.10 (GHSA-63cw-57p8-fm3p), and the file comes from a download or the
Actions cache with nothing else to vouch for it.

Emissions are computed in fixed windows with context on both sides, after a
single whole-file normalization, so memory stays bounded for 20+ minute
chapters on any device (attention is quadratic in window length).
"""

from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Dict, Optional, Tuple

import numpy as np

SAMPLE_RATE = 16000
FRAME_SAMPLES = 320  # wav2vec2 conv stride
RECEPTIVE_SAMPLES = 400  # wav2vec2 conv receptive field
FRAME_SEC = FRAME_SAMPLES / SAMPLE_RATE

MODEL_NAME = "MMS_FA"
CHECKPOINT_URL = "https://dl.fbaipublicfiles.com/mms/torchaudio/ctc_alignment_mling_uroman/model.pt"
# SHA-256 of the file at CHECKPOINT_URL (1 262 047 414 bytes). Its first 16
# digits are the Actions cache key in .github/actions/fia-align/action.yml.
CHECKPOINT_SHA256 = "20ef12963ab4924bef49ac4fc7f58ad5da2ee43b2c11bc8c853c9b90ecdbc680"
LABELS = ("-", "a", "i", "e", "n", "o", "u", "t", "s", "r", "m", "k", "l", "d", "g",
          "h", "y", "b", "p", "w", "c", "v", "j", "z", "f", "'", "q", "x")
STAR = "*"
DICTIONARY: Dict[str, int] = {c: i for i, c in enumerate(LABELS)}
DICTIONARY[STAR] = len(LABELS)
BLANK = 0

# torchaudio.pipelines.MMS_FA._params (wav2vec2 large, 28 aux outputs)
_PARAMS = dict(
    extractor_mode="layer_norm",
    extractor_conv_layer_config=[(512, 10, 5), (512, 3, 2), (512, 3, 2), (512, 3, 2),
                                 (512, 3, 2), (512, 2, 2), (512, 2, 2)],
    extractor_conv_bias=True,
    encoder_embed_dim=1024,
    encoder_projection_dropout=0.0,
    encoder_pos_conv_kernel=128,
    encoder_pos_conv_groups=16,
    encoder_num_layers=24,
    encoder_num_heads=16,
    encoder_attention_dropout=0.0,
    encoder_ff_interm_features=4096,
    encoder_ff_interm_dropout=0.1,
    encoder_dropout=0.0,
    encoder_layer_norm_first=True,
    encoder_layer_drop=0.1,
    aux_num_out=28,
)
# fairseq dictionary slots that the checkpoint carries but the model does not use
_REMOVE_AUX_AXES = (1, 2, 3)


def _log(msg: str) -> None:
    print(msg, file=sys.stderr, flush=True)


# ── device ─────────────────────────────────────────────────────────

def pick_device(preference: Optional[str] = None):
    """cuda, then Apple mps, then cpu (or the explicit ``preference``)."""
    import torch

    pref = (preference or os.environ.get("FIA_DEVICE") or "auto").lower()
    if pref != "auto":
        return torch.device(pref)
    if torch.cuda.is_available():
        return torch.device("cuda")
    mps = getattr(torch.backends, "mps", None)
    if mps is not None and mps.is_available():
        return torch.device("mps")
    return torch.device("cpu")


# ── model loading ──────────────────────────────────────────────────

def checkpoint_path() -> Path:
    env = os.environ.get("FIA_MMS_FA_CHECKPOINT")
    if env:
        return Path(env).expanduser()
    import torch.hub

    return Path(torch.hub.get_dir()) / "checkpoints" / "model.pt"


class CheckpointMismatch(RuntimeError):
    """The checkpoint on disk is not the MMS_FA file the aligner was validated on."""


def file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def verify_checkpoint(path: Path) -> None:
    """Refuse a checkpoint whose SHA-256 is not ``CHECKPOINT_SHA256``, before torch reads it."""
    got = file_sha256(path)
    if got != CHECKPOINT_SHA256:
        raise CheckpointMismatch(
            f"{path} is not the {MODEL_NAME} checkpoint (sha256 {got[:16]}…, expected "
            f"{CHECKPOINT_SHA256[:16]}…); refusing to load it. Delete it to download it again."
        )


def ensure_checkpoint(path: Path) -> Path:
    """Download the checkpoint from Meta when it is missing (``verify_checkpoint`` checks it)."""
    if not path.is_file():
        import torch.hub

        _log(f"  {path} not found; downloading {CHECKPOINT_URL}")
        path.parent.mkdir(parents=True, exist_ok=True)
        torch.hub.download_url_to_file(CHECKPOINT_URL, str(path), progress=False)
    return path


def _build_from_checkpoint(path: Path):
    verify_checkpoint(path)
    import torch
    from torchaudio.models import wav2vec2_model

    state = torch.load(str(path), map_location="cpu", weights_only=True)
    for key in ("aux.weight", "aux.bias"):
        mat = state[key]
        if mat.shape[0] == _PARAMS["aux_num_out"] + len(_REMOVE_AUX_AXES):
            state[key] = torch.stack([mat[i] for i in range(mat.shape[0]) if i not in _REMOVE_AUX_AXES])
    model = wav2vec2_model(**_PARAMS)
    model.load_state_dict(state)
    return model


def _build_from_bundle():
    """torchaudio's own MMS_FA bundle (the golden test compares it with ours).

    The bundle loads torch hub's ``checkpoints/model.pt`` with no check of its
    own, so that file is checked first.
    """
    import torch.hub
    import torchaudio

    verify_checkpoint(ensure_checkpoint(Path(torch.hub.get_dir()) / "checkpoints" / "model.pt"))
    bundle = torchaudio.pipelines.MMS_FA
    if dict(bundle.get_dict()) != DICTIONARY:
        raise RuntimeError("torchaudio MMS_FA labels differ from the expected dictionary")
    wrapped = bundle.get_model(with_star=False)
    return wrapped.model  # the bare Wav2Vec2Model; we normalize / softmax ourselves


_MODEL_CACHE: Dict[str, object] = {}


def load_model(device=None):
    """Load MMS_FA once per device. Returns ``(model, device)``."""
    import torch

    device = device or pick_device()
    key = str(device)
    if key in _MODEL_CACHE:
        return _MODEL_CACHE[key], device
    path = checkpoint_path()
    _log(f"Loading {MODEL_NAME} (CC BY-NC 4.0) on {device} …")
    model = _build_from_checkpoint(ensure_checkpoint(path))
    model.eval().to(device)
    torch.set_grad_enabled(False)
    _MODEL_CACHE[key] = model
    return model, device


# ── audio ──────────────────────────────────────────────────────────

def decode_audio(path: Path) -> np.ndarray:
    """Decode any ffmpeg-readable file to mono float32 at 16 kHz."""
    proc = subprocess.run(
        ["ffmpeg", "-nostdin", "-v", "error", "-i", str(path), "-f", "f32le",
         "-ac", "1", "-ar", str(SAMPLE_RATE), "-"],
        capture_output=True, timeout=900,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg could not decode {Path(path).name}: {proc.stderr.decode()[:300]}")
    wave = np.frombuffer(proc.stdout, dtype=np.float32).copy()
    if wave.size < RECEPTIVE_SAMPLES:
        raise RuntimeError(f"{Path(path).name}: audio is empty or too short")
    return wave


def probe_codec(path: Path) -> str:
    """Codec name of the first audio stream (``mp3``, ``opus``, ``aac`` …)."""
    proc = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries",
         "stream=codec_name", "-of", "json", str(path)],
        capture_output=True, timeout=60,
    )
    try:
        streams = json.loads(proc.stdout.decode() or "{}").get("streams") or []
        if streams and streams[0].get("codec_name"):
            return str(streams[0]["codec_name"])
    except ValueError:
        pass
    return Path(path).suffix.lstrip(".").lower() or "unknown"


def num_frames(num_samples: int) -> int:
    return (num_samples - RECEPTIVE_SAMPLES) // FRAME_SAMPLES + 1


# ── emissions ──────────────────────────────────────────────────────

def compute_emissions(
    wave: np.ndarray,
    model=None,
    device=None,
    window_sec: float = 30.0,
    context_sec: float = 2.0,
) -> np.ndarray:
    """Frame log-probabilities ``(T, 29)``: 28 labels plus a zero (prob 1) star column."""
    import torch

    if model is None:
        model, device = load_model(device)
    elif device is None:
        device = next(model.parameters()).device

    # Same normalization as the torchaudio bundle (layer_norm over the whole input),
    # done once for the whole file so every window sees the same scale.
    w = wave.astype(np.float32)
    w = (w - w.mean()) / np.sqrt(w.var() + 1e-5)

    n = w.size
    total = num_frames(n)
    win = max(1, int(round(window_sec / FRAME_SEC)))
    ctx = max(0, int(round(context_sec / FRAME_SEC)))
    out = np.empty((total, len(LABELS) + 1), dtype=np.float32)

    def run(chunk: np.ndarray) -> np.ndarray:
        x = torch.from_numpy(np.ascontiguousarray(chunk)).unsqueeze(0).to(device)
        with torch.inference_mode():
            logits, _ = model(x)
            lp = torch.log_softmax(logits.float(), dim=-1)
        return lp[0].cpu().numpy()

    f0 = 0
    while f0 < total:
        f1 = min(total, f0 + win)
        c0 = max(0, f0 - ctx)
        s0 = c0 * FRAME_SAMPLES
        s1 = min(n, (f1 + ctx) * FRAME_SAMPLES + (RECEPTIVE_SAMPLES - FRAME_SAMPLES))
        try:
            lp = run(w[s0:s1])
        except RuntimeError as e:  # e.g. an op missing on mps: retry this window on cpu
            if device is not None and getattr(device, "type", "") != "cpu":
                _log(f"  {device} failed ({str(e)[:120]}); continuing on cpu")
                model, device = load_model(torch.device("cpu"))
                lp = run(w[s0:s1])
            else:
                raise
        local = lp[f0 - c0 : f1 - c0]
        if local.shape[0] != f1 - f0:
            raise AssertionError("window framing mismatch")
        out[f0:f1, : len(LABELS)] = local
        f0 = f1
    out[:, len(LABELS)] = 0.0
    return out
