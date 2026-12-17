import pytest

from fia_align import dbp

ENGBER = [
    {"id": "ENGBERN_ET-usx", "type": "text_usx", "size": "NT"},
    {"id": "ENGBERN1DA", "type": "audio", "size": "NT", "codec": "mp3"},
    {"id": "ENGBERO_ET-json", "type": "text_json", "size": "OT"},
    {"id": "ENGBERN1DA-opus16", "type": "audio", "size": "NT", "codec": "opus"},
    {"id": "ENGBERO1DA", "type": "audio", "size": "OT", "codec": "mp3"},
    {"id": "ENGBERO_ET", "type": "text_plain", "size": "OT"},
    {"id": "ENGBERN_ET", "type": "text_plain", "size": "NT"},
    {"id": "ENGBERN1SA", "type": "audio_stream", "size": "NT"},
]


def test_text_fileset_matches_testament_and_type():
    nt_audio = ENGBER[1]
    assert dbp.choose_text_fileset(ENGBER, nt_audio, "NT") == "ENGBERN_ET"
    assert dbp.choose_text_fileset(ENGBER, ENGBER[4], "OT") == "ENGBERO_ET"
    assert dbp.choose_text_fileset([f for f in ENGBER if f["id"] != "ENGBERN_ET"], nt_audio, "NT") is None


def test_complete_text_covers_both():
    fs = [{"id": "XC_ET", "type": "text_plain", "size": "C"}, {"id": "A1DA", "type": "audio", "size": "NT"}]
    assert dbp.choose_text_fileset(fs, fs[1], "NT") == "XC_ET"


def test_stream_filesets_rejected():
    with pytest.raises(dbp.BibleBrainError, match="HLS"):
        dbp.check_audio_fileset(ENGBER[-1])
    dbp.check_audio_fileset(ENGBER[1])


def test_fcbh_fileset_for_opus_uses_base():
    c = dbp.BibleBrain("k")
    c._cache["timestamps"] = {"ENGESVN1DA"}
    assert c.fcbh_fileset_for("ENGESVN1DA-opus16") == "ENGESVN1DA"
    assert c.fcbh_fileset_for("ENGBERN1DA") is None


def test_download_403_is_refused_without_leaking_key(fake_server):
    fake_server.routes[("GET", "/download/X1DA/JHN/1")] = (403, {"error": "forbidden"})
    c = dbp.BibleBrain("SECRETKEY123", base=fake_server.url, retries=1)
    with pytest.raises(dbp.DownloadForbidden) as e:
        c.download_row("X1DA", "JHN", 1)
    assert "SECRETKEY123" not in str(e.value) and "license" in str(e.value)
    assert "key=SECRETKEY123" in fake_server.requests[0]["query"]  # sent to the API, never printed


def test_load_key_from_env_file(tmp_path, monkeypatch):
    for n in dbp.KEY_NAMES:
        monkeypatch.delenv(n, raising=False)
    f = tmp_path / ".env"
    f.write_text('BIBLE_BRAIN_ACCESS_KEY="abc"\n')
    assert dbp.load_key(f) == "abc"
