import pytest

from fia_align import romanize as R


def test_fon_letters_survive():
    r = R.romanize("Mɛ gěgé tɛ́nkpɔ́n bó kpi nǔ e jɛ ɖo tɛ́ntin")
    assert r.text == "me gege tenkpon bo kpi nu e je do tentin"
    assert r.coverage == 1.0


def test_ewe_letters():
    assert R.normalize_for_ctc("Ŋutsu aɖe ƒe ŋkɔ Ʋɔ ɣe") == "ngutsu ade fe ngko vo ge"


def test_hausa_hooks_and_glottal_apostrophe():
    assert R.normalize_for_ctc("ƙasa ɗan ɓera ƴaƴa ʼyaʼya") == "kasa dan bera yaya 'ya'ya"


def test_french_accents_ligatures_and_quotes():
    assert R.normalize_for_ctc("« L’œuvre » d'écrire, très cher Théophile !") == "l'oeuvre d'ecrire tres cher theophile"


def test_quote_apostrophes_stripped_at_word_edges():
    assert R.normalize_for_ctc("He said, ’go’ and 'come'") == "he said go and come"


def test_yoruba_underdots_and_tones():
    assert R.normalize_for_ctc("Ọlọ́run ṣe ìlérí") == "olorun se ileri"


def test_digits_dropped():
    assert R.normalize_for_ctc("12 men and 3") == "men and"


def test_non_latin_script_fails_loudly_without_uroman(monkeypatch):
    monkeypatch.setattr(R, "_UROMAN", False)
    roman = [R.romanize("Ἐν ἀρχῇ ἦν ὁ λόγος"), R.romanize("καὶ ὁ λόγος ἦν πρὸς τὸν θεόν")]
    with pytest.raises(R.RomanizationError) as e:
        R.check_coverage(roman, "GRC JHN 1")
    assert "uroman" in str(e.value)


def test_coverage_ok_for_latin():
    assert R.check_coverage([R.romanize("In the beginning")]) == 1.0


def test_uroman_used_when_available(monkeypatch):
    class FakeUroman:
        def romanize_string(self, s, lcode=None):
            return s.replace("λόγος", "logos").replace("ὁ", "o")

    monkeypatch.setattr(R, "_UROMAN", FakeUroman())
    r = R.romanize("ὁ λόγος", "grc")
    assert r.used_uroman and r.text == "o logos" and r.coverage == 1.0
    assert R.normalization_id(True).endswith("+uroman")
