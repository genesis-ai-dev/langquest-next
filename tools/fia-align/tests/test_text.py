import json

from fia_align.text import Unit, canonical_json, parse_text_file, text_sha256, units_from_dbp


def test_dbp_bridge_becomes_one_unit():
    rows = [
        {"verse_start": 37, "verse_end": 37, "verse_text": "A"},
        {"verse_start": "38", "verse_end": "39", "verse_text": "B <i>c</i>"},
        {"verse_start": 40, "verse_end": 40, "verse_text": "D"},
    ]
    units = units_from_dbp(rows)
    assert [(u.verse_start, u.verse_end, u.text) for u in units] == [(37, 37, "A"), (38, 39, "B c"), (40, 40, "D")]


def test_dbp_verse_inside_bridge_is_merged():
    rows = [{"verse_start": 1, "verse_end": 3, "verse_text": "abc"}, {"verse_start": 2, "verse_text": "x"}]
    units = units_from_dbp(rows)
    assert len(units) == 1 and units[0].verse_end == 3


def test_parse_numbered_lines(tmp_path):
    p = tmp_path / "t.txt"
    p.write_text("1 In the beginning\n2-3 bridged text\ncontinued here\n\\v 4 usfm style\n", "utf-8")
    units = parse_text_file(p)
    assert [(u.verse_start, u.verse_end) for u in units] == [(1, 1), (2, 3), (4, 4)]
    assert units[1].text == "bridged text continued here"


def test_parse_unnumbered_lines(tmp_path):
    p = tmp_path / "t.txt"
    p.write_text("first line\n\nsecond line\n", "utf-8")
    assert [(u.verse_start, u.text) for u in parse_text_file(p)] == [(1, "first line"), (2, "second line")]


def test_parse_json(tmp_path):
    p = tmp_path / "t.json"
    p.write_text(json.dumps({"verses": [{"verseStart": 2, "verseEnd": 3, "text": "b"}, {"v": 1, "text": "a"}]}))
    assert [(u.verse_start, u.verse_end) for u in parse_text_file(p)] == [(1, 1), (2, 3)]


def test_canonical_json_and_text_hash_are_stable():
    assert canonical_json({"b": 1, "a": [1, {"d": "é", "c": None}]}) == '{"a":[1,{"c":null,"d":"é"}],"b":1}'
    u = [Unit(1, 1, "a"), Unit(2, 3, "b")]
    assert text_sha256(u) == text_sha256([Unit(1, 1, "a"), Unit(2, 3, "b")])
    assert text_sha256(u) != text_sha256([Unit(1, 1, "a"), Unit(2, 2, "b")])
