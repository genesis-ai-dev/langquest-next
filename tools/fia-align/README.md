# fia-align: verse timings for Bible audio

Moved here from genesis-ai-dev/fia on 2026-12-16 (Caleb), so the batch run of
verse timings (`.github/workflows/timings.yml`,
`docs/decisions/2026-12-16-verse-timings-for-every-bible-brain-recording.md`)
needs no access to another repository. Only the aligning code came: the
verse editor, the survey and the database worker stayed in fia. It is
Python, apart from the TypeScript workspaces:
`pip install './tools/fia-align[uroman,test]'`, then `pytest
tools/fia-align/tests`. The batch run's own code is `scripts/timings/`: its
runner claims jobs through the app Worker's `/api/timing-jobs`.

### Install

Python 3.10+ and `ffmpeg` on `PATH`.

```bash
pip install -e '.[test]'          # torch 2.13.0 and torchaudio 2.11.1 are pinned in pyproject.toml
export BIBLE_BRAIN_ACCESS_KEY=...  # or put it in ./.env
```

The first run loads the MMS_FA checkpoint (1.2 GB) from torch hub's cache
(`~/.cache/torch/hub/checkpoints/model.pt`, or `FIA_MMS_FA_CHECKPOINT`); if it
is missing it is downloaded once from Meta. Before torch reads it, its SHA-256
must be `CHECKPOINT_SHA256` in `fia_align/model.py`, or the run stops: torch
before 2.10 can run code from a crafted checkpoint even with
`weights_only=True` (GHSA-63cw-57p8-fm3p). The
device is chosen automatically (cuda, then Apple mps, then cpu; override with
`--device` or `FIA_DEVICE`).

### CLI

```bash
# one chapter from Bible Brain -> stdout (or --out FILE.json / --out DIR)
fia-align chapter --bible ENGBER --audio-fileset ENGBERN1DA --book JHN --chapter 1

# a whole book, a whole bible (every book whose audio /download allows)
fia-align book  --bible ENGBER --audio-fileset ENGBERN1DA --book JHN --out timings/ENGBERN1DA
fia-align bible --bible ENGBER                      # picks mp3 filesets per testament
fia-align bible --bible FONBSB --prefer-drama --books LUK ACT

# local media (LangQuest recordings, FIA step audio): no Bible Brain involved
fia-align chapter --text-file jhn1.txt --audio-file jhn1.m4a --book JHN --chapter 1 --out JHN_001.json

# boundary differences between two timing files (median / p90 seconds)
fia-align compare ours.json theirs.json

```

`python -m fia_align ...` works the same. Local text files are lines like
`12 text`, `12-13 text` (a bridge) or `\v 12 text`; unnumbered lines continue
the previous verse; a file with no numbers at all is one segment per line.
JSON `[{"verseStart":1,"verseEnd":1,"text":"..."}]` also works.

Exit codes: `0` ok, `3` written but the automated check failed, `1` some
chapters errored, `2` refused or fatal (403 from `/download`, text that cannot
be romanized, no text fileset, bad arguments). Re-running `book`/`bible` skips
chapters that already have output (`--force` redoes them).

### What a run does

For each chapter:

1. **Text** from the `text_plain` fileset that matches the audio (same bible,
   covering the book's testament, same size code and id stem; override with
   `--text-fileset`). Verse bridges (`verse_end > verse_start`) become one unit.
2. **FCBH timestamps first**: if `/timestamps` lists the audio fileset (or its
   base fileset for `-opus16`), FCBH's timings are emitted with
   `source: "fcbh"`, and the automated check runs on them too. If they fail
   the check, the chapter is aligned with CTC and the CTC result is kept when it
   passes. `--no-fcbh` always aligns.
3. **Audio** through `/download/{fileset}/{book}/{chapter}` only, into a temp
   dir that is deleted when the chapter is done (`--keep-audio DIR` keeps it for
   local research). A 403 refuses the fileset and says why. HLS stream filesets
   are rejected.
4. **Alignment**: text is romanized (built-in map for African reference / IPA
   letters such as `ɛ ɔ ɖ ŋ ƒ ʋ ɣ ɓ ɗ ƙ`, accents and tone marks stripped,
   optional `uroman` for other scripts; a chapter whose letters mostly cannot be
   romanized fails loudly). MMS_FA emissions are computed in 30 s windows; our
   CTC Viterbi (`fia_align/viterbi.py`, matches torchaudio's `forced_align`
   frame for frame) aligns `* word * word * ...`, where star tokens absorb
   intros, headings, music and pauses.
5. **Boundaries** sit in the gap between the last letter of one verse and the
   first letter of the next: the gap's midpoint or 0.3 s before the first
   letter, whichever is earlier. Each segment ends where the next begins; the
   last ends at the end of the audio.
6. **Check**, then one canonical JSON file per chapter.

### Output: `timing@1`

One JSON document per chapter, keys sorted, no whitespace (`BOOK_CCC.json`):

```json
{"aligner":{"model":"MMS_FA","name":"fia-align","normalization":"fia-rom-1","version":"1.0.0"},
 "audio":{"bytes":3295138,"codec":"mp3","durationMs":410472,"sha256":"4409…",
          "source":{"bibleId":"ENGBER","filesetId":"ENGBERN1DA","provider":"biblebrain"}},
 "book":"JHN","chapter":1,
 "check":{"flags":[],"maxDeviation":0.0109,"meanDeviation":0.0042,"ok":true},
 "format":"timing@1","introEndMs":3880,
 "segments":[{"endMs":10960,"score":0.971,"startMs":3880,"verseEnd":1,"verseStart":1}, …],
 "source":"ctc",
 "text":{"sha256":"…","source":{"filesetId":"ENGBERN_ET","provider":"biblebrain"}},
 "versification":"eng"}
```

* `segments` cover `introEndMs`..`durationMs` end to end; a bridge is one
  segment (`verseStart` 38, `verseEnd` 39). A verse with no alignable text
  (empty or digits only) is folded into the previous segment's range.
* `score` is the mean CTC probability of the verse's letters; `null` for
  `fcbh` and for segments whose timing came from elsewhere.
* `audio.sha256` is the hash of the exact bytes aligned. It is `null` only for
  FCBH timings of a fileset whose `/download` is forbidden (timings are taken
  from the API, the audio never leaves Bible Brain; `durationMs` then comes
  from the streaming metadata, whole seconds).
* `text.sha256` hashes the canonical verse list
  `[{"text":…,"verseEnd":…,"verseStart":…}]` (text as delivered by DBP, HTML
  stripped, whitespace collapsed; not romanized).
* For local files both sources are `{"provider":"file","name":"<basename>"}`.
* `versification` is the code passed in (`--versification`, default `eng`, or
  the job's value).
* `aligner.normalization` is `fia-rom-1`, plus `+uroman` when uroman was used.

### Automated check

Caleb's visual test ("audio and text take up similar proportions of the
chapter") as numbers. At every verse boundary we compare the cumulative share
of romanized letters with the cumulative share of audio time after the intro,
and report the max and mean absolute deviation. Per-verse flags: `low-score`
(CTC probability < 0.5), `too-fast` / `too-slow` (letters per second > 2x or <
0.4x the chapter median) and `implausible-duration` (> 2.5x or < 0.25x).

A chapter passes when `maxDeviation <= 0.08`, `meanDeviation <= 0.04` and no
verse is `implausible-duration`. Failing chapters are still written, with
`check.ok = false`, so a publisher can refuse them.

Calibration on the 120 existing Luke chapters (timings in `output/`, text and
durations from the original runs):

| set | maxDeviation median / p90 / max | meanDeviation max | fails |
|---|---|---|---|
| FRAPDVA (manually corrected) | 0.019 / 0.028 / 0.032 | 0.018 | 0 |
| FRALSN | 0.014 / 0.022 / 0.069 (genealogy, Luke 3) | 0.037 | 0 |
| YORDPI | 0.016 / 0.023 / 0.033 | 0.015 | 0 |
| YORYOR | 0.021 / 0.040 / 0.048 | 0.027 | 0 |
| FONBSB | 0.021 / 0.075 / 0.085 | 0.039 | 2 |

Across all good verses the letters-per-second ratio stayed within 0.46x-1.63x
of the chapter median. The two FONBSB failures (Luke 13 and 19) each contain a
43-52 s verse with ~50 letters (ratio 0.12x): text/audio mismatches the eye
test missed. Collapsing 5 consecutive verses in every chapter (simulated drift)
was caught 120/120. FCBH timings are checked the same way (ESV Mark 1 and
YORDPI Luke 1 pass; a 1.2 s Genesis 1:1 would be `implausible-duration`).

### Tests

```bash
pytest                         # unit tests + a fake Bible Brain server
FIA_GOLDEN_AUDIO_ROOT=/path/to/output pytest tests/test_model_golden.py   # needs the checkpoint, key and local audio
```

The golden test re-aligns `YORDPI_YORDPIN1DA_LUK/audio/LUK_01.mp3` if present
and compares it with FCBH's timestamps (median 0.013 s, p90 0.026 s).

### Licenses and data rules

* **MMS_FA model weights** (Meta, `ctc_alignment_mling_uroman`) are licensed
  **CC BY-NC 4.0**: non-commercial use only, with attribution. The code in this
  repo does not change that; anyone running the aligner is
  bound by it.
* **Bible Brain** (license section 4): audio may be taken offline only from
  filesets the `/download/{fileset}/{book}/{chapter}` endpoint permits for our
  key. The aligner fetches audio only there (403: the fileset is refused), keeps
  it only while a chapter is processed (deleted by default; `--keep-audio` is for
  local research only), and keeps only the timings. Text comes only from DBP
  `text_plain` filesets through the API. bible.is is never scraped (the old
  scraper and its scraped text were removed from the repo).
* The optional `uroman` package has its own license; it is not installed by
  default.
