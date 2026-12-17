"""Proof of fia-align on GitHub's runners before the batch run (.github/workflows/timings.yml).

Two parts, written to proof/proof.json:

* Ground truth: chapters FCBH has timestamps for, timed again by our aligner
  alone (--no-fcbh), and each verse start compared with FCBH's.
* Untimed: chapters of Bibles FCBH has no timestamps for (the batch run's
  work): whether /download allows them, the proportion check, and the time.
"""
from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

from fia_align import dbp
from fia_align.pipeline import BibleBrainRun
from fia_align.timing import compare

GROUND = [  # (bible, audio fileset, chapters) chosen from the 12-15 count: FCBH timestamps, many scripts
    ("ENGESV", "ENGESVN1DA", [("MRK", 1), ("JHN", 3)]),
    ("HINOHC", "HINOHCN1DA", [("MRK", 1), ("JHN", 3)]),
    ("TAMDPI", "TAMDPIN1DA", [("MRK", 1), ("JHN", 3)]),
    ("ARBVDVS", "ARZVDVN1DA", [("MRK", 1), ("JHN", 3)]),
    ("THATSV", "THATSVN1DA", [("MRK", 1), ("JHN", 3)]),
    ("RUSSYN", "RUSSYNN2DA", [("MRK", 1), ("JHN", 3)]),
    ("HAUDPI", "HAUDPIN1DA", [("MRK", 1), ("JHN", 3)]),
    ("KORVOM", "KO2VOMN1DA", [("MRK", 1), ("JHN", 3)]),
    ("YORDPI", "YORDPIN1DA", [("MRK", 1), ("JHN", 3)]),
    ("CMNUN1", "CHNUN1N1DA", [("MRK", 1), ("JHN", 3)]),
    ("BENDPI", "BENDPIO1DA", [("GEN", 1), ("PSA", 23)]),
]


def log(msg: str) -> None:
    print(msg, file=sys.stderr, flush=True)


def one(client, bible, fileset, book, chapter, fcbh: bool):
    run = BibleBrainRun(client=client, bible_id=bible, audio_fileset=fileset, use_fcbh=fcbh, fcbh_fallback=False)
    t0 = time.time()
    doc = run.chapter(book, chapter)
    return doc, round(time.time() - t0, 1)


def main() -> int:
    client = dbp.BibleBrain(os.environ["BIBLE_BRAIN_ACCESS_KEY"])
    out = Path("proof")
    (out / "docs").mkdir(parents=True, exist_ok=True)
    untimed = json.loads(Path(sys.argv[1]).read_text()) if len(sys.argv) > 1 else []
    rows = []
    for bible, fileset, chapters in GROUND:
        for book, ch in chapters:
            row = {"part": "ground", "bible": bible, "fileset": fileset, "book": book, "chapter": ch}
            try:
                f, _ = one(client, bible, fileset, book, ch, True)
                c, secs = one(client, bible, fileset, book, ch, False)
                row.update(compare=compare(c, f), ctcCheck=c["check"], fcbhCheck=f["check"], seconds=secs,
                           durationMs=c["audio"]["durationMs"], verses=len(c["segments"]))
                for name, d in (("fcbh", f), ("ctc", c)):
                    (out / "docs" / f"{fileset}_{book}_{ch:03d}.{name}.json").write_text(json.dumps(d))
            except Exception as e:  # noqa: BLE001 - every case is reported
                row["error"] = f"{type(e).__name__}: {e}"[:300]
            log(json.dumps(row))
            rows.append(row)
    for item in untimed:
        bible, fileset, book, ch = item["bible"], item["fileset"], item["book"], item["chapter"]
        row = {"part": "untimed", "bible": bible, "fileset": fileset, "book": book, "chapter": ch}
        try:
            c, secs = one(client, bible, fileset, book, ch, False)
            row.update(ctcCheck=c["check"], seconds=secs, durationMs=c["audio"]["durationMs"], verses=len(c["segments"]),
                       normalization=(c.get("aligner") or {}).get("normalization"))
            (out / "docs" / f"{fileset}_{book}_{ch:03d}.ctc.json").write_text(json.dumps(c))
        except Exception as e:  # noqa: BLE001
            row["error"] = f"{type(e).__name__}: {e}"[:300]
        log(json.dumps(row))
        rows.append(row)
    (out / "proof.json").write_text(json.dumps(rows, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
