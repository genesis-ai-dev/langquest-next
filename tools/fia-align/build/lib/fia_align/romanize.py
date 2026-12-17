"""Text normalization for the MMS_FA label set (``a-z`` and ``'``).

1. NFKC, lowercase, then a built-in map for letters that do not decompose
   into ASCII (African reference alphabet, IPA, Nordic/Slavic specials):
   ``ɛ→e ɔ→o ɖ→d ŋ→ng ƒ→f ʋ→v ɣ→g ɓ→b ɗ→d ƙ→k ƴ→y ʃ→sh ø→o ł→l …``
2. NFKD and drop combining marks (tone marks, accents, under-dots).
3. Letters still outside ``a-z`` (non-Latin scripts) go through ``uroman``
   when that package is importable (optional dependency).
4. Anything else becomes a word break.  Digits are dropped (the audio for
   them is absorbed by the aligner's star tokens).

``romanize`` reports how many source letters survived; ``check_coverage``
raises ``RomanizationError`` when most of the text would be lost, instead of
silently aligning nothing.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from typing import Iterable, Optional

NORMALIZATION_VERSION = "fia-rom-1"

# Letter-like apostrophes (glottal stop, ʼ) are kept everywhere; quote-like
# apostrophes are kept only inside a word (French l'homme), not at its edges.
_LETTER_APOS = "\x01"
_QUOTE_APOS = "\x02"

ROMAN_MAP = {
    # African reference alphabet / IPA vowels
    "ɛ": "e", "ɜ": "e", "ə": "e", "ǝ": "e", "ɘ": "e", "ɤ": "o", "ɔ": "o", "ɵ": "o",
    "ɑ": "a", "ɐ": "a", "ʌ": "a", "ɒ": "o", "ɨ": "i", "ɪ": "i", "ʉ": "u", "ʊ": "u",
    "ɯ": "u", "ʏ": "y", "æ": "ae", "œ": "oe", "ø": "o", "ɶ": "oe",
    # consonants
    "ɖ": "d", "ɗ": "d", "đ": "d", "ð": "dh", "ɓ": "b", "ƀ": "b", "ƙ": "k",
    "ƈ": "c", "ƭ": "t", "ŧ": "t", "ʈ": "t", "ƴ": "y", "ŋ": "ng", "ɲ": "ny", "ɳ": "n",
    "ƒ": "f", "ʋ": "v", "ⱱ": "v", "ɣ": "g", "ɠ": "g", "ɡ": "g", "ɢ": "g", "ʃ": "sh",
    "ʒ": "zh", "ʤ": "j", "ʧ": "ch", "θ": "th", "þ": "th", "ħ": "h", "ɦ": "h",
    "ɬ": "l", "ł": "l", "ɭ": "l", "ʎ": "ly", "ɾ": "r", "ɽ": "r", "ʀ": "r", "ʁ": "r",
    "ɹ": "r", "ɻ": "r", "ʂ": "s", "ʐ": "z", "ç": "c", "ß": "ss", "ı": "i", "ȷ": "j",
    "ĸ": "k", "ŉ": "n", "ɱ": "m", "ʝ": "j", "χ": "x", "ɸ": "f", "β": "b",
    # apostrophes / glottals
    "ʼ": _LETTER_APOS, "ʻ": _LETTER_APOS, "ʾ": _LETTER_APOS, "ʿ": _LETTER_APOS,
    "ꞌ": _LETTER_APOS, "ʔ": _LETTER_APOS, "ʕ": _LETTER_APOS, "ˀ": _LETTER_APOS,
    "'": _QUOTE_APOS, "’": _QUOTE_APOS, "‘": _QUOTE_APOS, "`": _QUOTE_APOS, "´": _QUOTE_APOS,
    "ʹ": _QUOTE_APOS, "′": _QUOTE_APOS,
}

_UROMAN = None  # lazily created uroman.Uroman instance, or False when unavailable


def uroman_available() -> bool:
    global _UROMAN
    if _UROMAN is None:
        try:
            import uroman  # type: ignore

            _UROMAN = uroman.Uroman()
        except Exception:
            _UROMAN = False
    return bool(_UROMAN)


def _uroman(text: str, lang: Optional[str]) -> str:
    if not uroman_available():
        return text
    try:
        return _UROMAN.romanize_string(text, lcode=lang) if lang else _UROMAN.romanize_string(text)
    except TypeError:
        return _UROMAN.romanize_string(text)


@dataclass
class Romanized:
    text: str  # space-separated words over [a-z']
    source_letters: int
    kept_letters: int  # source letters that produced at least one output letter
    used_uroman: bool

    @property
    def coverage(self) -> float:
        return 1.0 if self.source_letters == 0 else self.kept_letters / self.source_letters


def _map_chars(text: str):
    """Return (mapped text, source letters, kept letters, unknown letters)."""
    out = []
    src = kept = unknown = 0
    text = unicodedata.normalize("NFKC", text).lower()
    for ch in text:
        cat = unicodedata.category(ch)
        is_letter = cat.startswith("L")
        if is_letter:
            src += 1
        if ch in ROMAN_MAP:
            rep = ROMAN_MAP[ch]
            out.append(rep)
            if is_letter and any("a" <= c <= "z" or c == _LETTER_APOS for c in rep):
                kept += 1
            continue
        if "a" <= ch <= "z":
            out.append(ch)
            kept += is_letter
            continue
        decomp = unicodedata.normalize("NFKD", ch)
        base = "".join(c for c in decomp if not unicodedata.combining(c))
        base = "".join(ROMAN_MAP.get(c, c) for c in base)
        ascii_part = "".join(c for c in base if "a" <= c <= "z" or c in (_LETTER_APOS, _QUOTE_APOS))
        if ascii_part:
            out.append(ascii_part)
            kept += is_letter and any("a" <= c <= "z" for c in ascii_part)
        elif cat.startswith("M"):
            continue  # stray combining mark
        elif is_letter:
            unknown += 1
            out.append(ch)  # left for uroman; dropped below otherwise
        else:
            out.append(" ")
    return "".join(out), src, kept, unknown


def _finish(mapped: str) -> str:
    words = []
    for raw in re.split(r"[^a-z\x01\x02]+", mapped):
        w = raw.strip(_QUOTE_APOS)
        w = w.replace(_QUOTE_APOS, "'").replace(_LETTER_APOS, "'")
        if any("a" <= c <= "z" for c in w):
            words.append(w)
    return " ".join(words)


def romanize(text: str, lang: Optional[str] = None) -> Romanized:
    mapped, src, kept, unknown = _map_chars(text)
    used = False
    if unknown and uroman_available():
        used = True
        roman = _uroman(unicodedata.normalize("NFC", text), lang)
        mapped2, src2, _kept2, unknown2 = _map_chars(roman)
        # credit the letters uroman handled in proportion to what came out as Latin
        frac = 1.0 - (unknown2 / src2 if src2 else 1.0)
        kept = kept + int(round(unknown * frac))
        mapped = mapped2
    return Romanized(text=_finish(mapped), source_letters=src, kept_letters=min(kept, src), used_uroman=used)


def normalize_for_ctc(text: str, lang: Optional[str] = None) -> str:
    return romanize(text, lang).text


class RomanizationError(RuntimeError):
    pass


MIN_COVERAGE = 0.5


def check_coverage(items: Iterable[Romanized], what: str = "text") -> float:
    """Raise when most letters of ``items`` would be dropped (unsupported script)."""
    src = kept = 0
    used = False
    for r in items:
        src += r.source_letters
        kept += r.kept_letters
        used = used or r.used_uroman
    if src == 0:
        raise RomanizationError(f"{what}: no letters to align")
    cov = kept / src
    if cov < MIN_COVERAGE:
        hint = "" if uroman_available() else " Install the optional `uroman` package (pip install uroman) to romanize non-Latin scripts."
        raise RomanizationError(
            f"{what}: only {cov:.0%} of {src} letters could be romanized for the aligner; "
            f"refusing to produce an empty alignment.{hint}"
        )
    return cov


def normalization_id(used_uroman: bool) -> str:
    return NORMALIZATION_VERSION + ("+uroman" if used_uroman else "")
