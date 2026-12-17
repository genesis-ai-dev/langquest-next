import warnings

import numpy as np
import pytest

from fia_align.viterbi import AudioTooShort, align_states, forced_align, merge_tokens, token_spans

torch = pytest.importorskip("torch")


def _torchaudio_forced_align():
    try:
        import torchaudio.functional as F
    except Exception:
        return None
    return getattr(F, "forced_align", None)


def random_case(rng, T, C, L, repeats=False):
    logits = rng.normal(size=(T, C)).astype(np.float32) * 3
    lp = (logits - np.log(np.exp(logits).sum(1, keepdims=True))).astype(np.float32)
    targets = list(rng.integers(1, C, size=L))
    if repeats and L > 3:
        targets[2] = targets[1]
    return lp, targets


@pytest.mark.parametrize("seed", range(12))
def test_matches_torchaudio_forced_align(seed):
    fa = _torchaudio_forced_align()
    if fa is None:
        pytest.skip("torchaudio.functional.forced_align not available (torchaudio >= 2.9)")
    rng = np.random.default_rng(seed)
    T = int(rng.integers(40, 400))
    C = int(rng.integers(5, 30))
    L = int(rng.integers(1, max(2, T // 3)))
    lp, targets = random_case(rng, T, C, L, repeats=seed % 2 == 0)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        ref_tok, ref_sc = fa(torch.from_numpy(lp)[None], torch.tensor([targets], dtype=torch.int32), blank=0)
    tok, sc = forced_align(lp, targets, blank=0, block=int(rng.integers(1, 64)))
    np.testing.assert_array_equal(tok, ref_tok[0].numpy())
    np.testing.assert_allclose(sc, ref_sc[0].numpy(), rtol=0, atol=0)


def test_matches_torchaudio_with_star_column():
    """MMS-style: an always-zero star column, targets starting/ending with star."""
    fa = _torchaudio_forced_align()
    if fa is None:
        pytest.skip("torchaudio.functional.forced_align not available")
    rng = np.random.default_rng(99)
    T, C = 600, 28
    lp, _ = random_case(rng, T, C, 1)
    lp = np.concatenate([lp, np.zeros((T, 1), np.float32)], axis=1)
    star = C
    targets = [star]
    for _ in range(20):
        targets += list(rng.integers(1, C, size=int(rng.integers(2, 7)))) + [star]
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        ref_tok, _ = fa(torch.from_numpy(lp)[None], torch.tensor([targets], dtype=torch.int32), blank=0)
    tok, _ = forced_align(lp, targets, blank=0)
    np.testing.assert_array_equal(tok, ref_tok[0].numpy())


@pytest.mark.parametrize("block", [1, 3, 17, 256, 10000])
def test_block_size_does_not_change_path(block):
    rng = np.random.default_rng(5)
    lp, targets = random_case(rng, 300, 12, 60, repeats=True)
    ref = align_states(lp, targets, block=256)
    np.testing.assert_array_equal(align_states(lp, targets, block=block), ref)


def test_states_are_monotonic_and_cover_every_target():
    rng = np.random.default_rng(1)
    lp, targets = random_case(rng, 200, 10, 50, repeats=True)
    states = align_states(lp, targets)
    assert states[0] in (0, 1)
    assert states[-1] in (2 * len(targets), 2 * len(targets) - 1)
    assert np.all(np.diff(states) >= 0) and np.all(np.diff(states) <= 2)
    spans = token_spans(lp, states, targets)
    assert [s.token for s in spans] == targets
    assert all(a.end <= b.start for a, b in zip(spans, spans[1:]))


def test_repeated_tokens_need_a_blank_between():
    # "ll": two identical targets must be separated by a blank frame
    T = 6
    lp = np.full((T, 3), -10.0, np.float32)
    lp[:, 1] = -0.1
    states = align_states(lp, [1, 1])
    assert 2 in states.tolist()


def test_too_short_raises():
    lp = np.zeros((3, 4), np.float32)
    with pytest.raises(AudioTooShort):
        align_states(lp, [1, 1, 2])  # needs 3 tokens + 1 repeat = 4 frames


def test_merge_tokens_matches_torchaudio():
    try:
        import torchaudio.functional as F
    except Exception:
        pytest.skip("torchaudio not available")
    rng = np.random.default_rng(3)
    lp, targets = random_case(rng, 120, 9, 30)
    tok, sc = forced_align(lp, targets)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        ref = F.merge_tokens(torch.from_numpy(tok), torch.from_numpy(sc).exp())
    ours = merge_tokens(tok, sc)
    assert [(s.token, s.start, s.end) for s in ours] == [(s.token, s.start, s.end) for s in ref]
    np.testing.assert_allclose([s.score for s in ours], [float(s.score) for s in ref], rtol=1e-6)
