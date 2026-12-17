"""``fia-align`` command line."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import List, Optional

from . import __version__

EXIT_OK, EXIT_ERROR, EXIT_FATAL, EXIT_CHECK_FAILED = 0, 1, 2, 3


def _log(msg: str) -> None:
    print(msg, file=sys.stderr, flush=True)


def _client(args):
    from .dbp import BibleBrain, load_key

    return BibleBrain(load_key(getattr(args, "env_file", None)))


def _run(args, client=None):
    from .pipeline import BibleBrainRun

    return BibleBrainRun(
        client=client or _client(args),
        bible_id=args.bible,
        audio_fileset=args.audio_fileset,
        text_fileset=args.text_fileset,
        versification=args.versification,
        keep_audio=args.keep_audio,
        use_fcbh=not args.no_fcbh,
        fcbh_fallback=not args.no_fcbh_fallback,
        lang=args.lang,
        device=_device(args),
    )


def _device(args):
    if not getattr(args, "device", None) or args.device == "auto":
        return None
    import torch

    return torch.device(args.device)


def _out_dir(args) -> Path:
    return Path(args.out) if args.out else Path("timings") / args.audio_fileset


def _summary(docs: List[dict], errors: int) -> int:
    failed = [f"{d['book']} {d['chapter']}" for d in docs if not d["check"]["ok"]]
    _log(f"{len(docs)} chapter(s) written; {len(failed)} failing the check"
         + (f" ({', '.join(failed[:20])})" if failed else "") + (f"; {errors} error(s)" if errors else ""))
    if errors:
        return EXIT_ERROR
    return EXIT_CHECK_FAILED if failed else EXIT_OK


# ── subcommands ────────────────────────────────────────────────────

def cmd_chapter(args) -> int:
    from .timing import dumps, write_timing

    if args.text_file or args.audio_file:
        if not (args.text_file and args.audio_file):
            _log("--text-file and --audio-file go together")
            return EXIT_FATAL
        from .pipeline import run_local

        doc = run_local(Path(args.text_file), Path(args.audio_file), args.book.upper(), args.chapter,
                        versification=args.versification, lang=args.lang, device=_device(args))
    else:
        if not (args.bible and args.audio_fileset):
            _log("give --bible and --audio-fileset (Bible Brain) or --text-file and --audio-file (local)")
            return EXIT_FATAL
        doc = _run(args).chapter(args.book.upper(), args.chapter)
    if args.out:
        from .pipeline import chapter_filename

        out = Path(args.out)
        if out.suffix.lower() != ".json":
            out = out / chapter_filename(doc["book"], doc["chapter"])
        write_timing(doc, out)
        _log(f"wrote {out}")
    else:
        sys.stdout.write(dumps(doc) + "\n")
    c = doc["check"]
    _log(f"{doc['book']} {doc['chapter']}: source={doc['source']} segments={len(doc['segments'])} "
         f"check={'ok' if c['ok'] else 'FAIL'} max={c['maxDeviation']} mean={c['meanDeviation']} flags={len(c['flags'])}")
    return EXIT_OK if c["ok"] else EXIT_CHECK_FAILED


def cmd_book(args) -> int:
    from .pipeline import run_book

    run = _run(args)
    errors = []
    docs = run_book(run, args.book.upper(), out_dir=_out_dir(args), force=args.force,
                    on_chapter=lambda b, c, d, e: errors.append(e) if e else None)
    return _summary(docs, len(errors))


def _pick_filesets(client, bible_id: str, prefer_drama: bool) -> List[dict]:
    from . import dbp

    cands = [fs for fs in client.filesets(bible_id) if (fs.get("type") or "").lower() in dbp.AUDIO_TYPES]

    def rank(fs):
        drama = (fs.get("type") or "").lower() == "audio_drama"
        return (
            0 if drama == prefer_drama else 1,
            0 if (fs.get("codec") or "mp3") == "mp3" else 1,
            1 if "-" in fs["id"] else 0,
            fs["id"],
        )
    return sorted(cands, key=rank)


def cmd_bible(args) -> int:
    from . import dbp
    from .pipeline import BibleBrainRun, run_book

    client = _client(args)
    bible_id = args.bible.upper()
    if args.audio_fileset:
        candidates = [client.fileset(bible_id, args.audio_fileset)]
    else:
        candidates = _pick_filesets(client, bible_id, args.prefer_drama)
    if not candidates:
        _log(f"{bible_id} has no audio filesets")
        return EXIT_FATAL

    wanted = [b.upper() for b in args.books] if args.books else None
    covered = set()
    all_docs, errors = [], []
    for fs in candidates:
        args.audio_fileset = fs["id"]
        run = _run(args, client)
        books = [b for b in run.books() if b not in covered and (wanted is None or b in wanted)]
        if not books:
            continue
        try:
            client.download_row(fs["id"], books[0], run.chapters(books[0])[0])
        except dbp.DownloadForbidden as e:
            _log(f"skipping {fs['id']}: {e}")
            continue
        except dbp.NotAvailable:
            pass
        _log(f"{fs['id']}: {len(books)} book(s)")
        for book in books:
            docs = run_book(run, book, out_dir=_out_dir(args), force=args.force,
                            on_chapter=lambda b, c, d, e: errors.append(e) if e else None)
            if docs:
                covered.add(book)
            all_docs += docs
    if not all_docs:
        _log(f"nothing could be timed for {bible_id}")
        return EXIT_FATAL
    return _summary(all_docs, len(errors))


def cmd_compare(args) -> int:
    from .timing import compare, read_timing

    a, b = read_timing(Path(args.a)), read_timing(Path(args.b))
    print(json.dumps(compare(a, b), sort_keys=True))
    return EXIT_OK


# ── parser ─────────────────────────────────────────────────────────

def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="fia-align", description="Verse timings for Bible audio (timing@1 JSON).")
    p.add_argument("--version", action="version", version=f"fia-align {__version__}")
    sub = p.add_subparsers(dest="cmd", required=True)

    def biblebrain_opts(sp, fileset_required=True):
        sp.add_argument("--bible", required=fileset_required, help="Bible Brain bible id, e.g. ENGBER")
        sp.add_argument("--audio-fileset", required=False, help="audio fileset id, e.g. ENGBERN1DA")
        sp.add_argument("--text-fileset", help="text_plain fileset (default: the one matching the audio)")
        sp.add_argument("--no-fcbh", action="store_true", help="align even when FCBH timestamps exist")
        sp.add_argument("--no-fcbh-fallback", action="store_true",
                        help="keep FCBH timings even when they fail the check (default: try CTC instead)")
        sp.add_argument("--keep-audio", type=Path, metavar="DIR",
                        help="local research only: keep downloaded audio in DIR instead of deleting it")
        sp.add_argument("--env-file", type=Path, help=".env file with BIBLE_BRAIN_ACCESS_KEY (default ./.env)")

    def common(sp):
        sp.add_argument("--versification", default="eng", help="versification code written to the output")
        sp.add_argument("--lang", help="ISO 639-3 code for uroman (default: the bible's language)")
        sp.add_argument("--device", default="auto", help="auto (cuda, mps, cpu), cuda, mps or cpu")

    sp = sub.add_parser("chapter", help="time one chapter (Bible Brain or local files)")
    biblebrain_opts(sp, fileset_required=False)
    common(sp)
    sp.add_argument("--book", required=True)
    sp.add_argument("--chapter", type=int, required=True)
    sp.add_argument("--text-file", help="local verse text (lines '12 text', '12-13 text', or JSON)")
    sp.add_argument("--audio-file", help="local audio (anything ffmpeg reads)")
    sp.add_argument("--out", help="output .json file or directory (default: stdout)")
    sp.set_defaults(func=cmd_chapter)

    sp = sub.add_parser("book", help="time every chapter of a book")
    biblebrain_opts(sp)
    common(sp)
    sp.add_argument("--book", required=True)
    sp.add_argument("--out", help="output directory (default timings/<audio fileset>)")
    sp.add_argument("--force", action="store_true", help="redo chapters that already have output")
    sp.set_defaults(func=cmd_book)

    sp = sub.add_parser("bible", help="time every book with downloadable audio")
    biblebrain_opts(sp)
    common(sp)
    sp.add_argument("--books", nargs="*", help="limit to these books")
    sp.add_argument("--prefer-drama", action="store_true", help="prefer dramatized filesets")
    sp.add_argument("--out", help="output directory (default timings/<audio fileset>)")
    sp.add_argument("--force", action="store_true")
    sp.set_defaults(func=cmd_bible)

    sp = sub.add_parser("compare", help="boundary differences between two timing files")
    sp.add_argument("a")
    sp.add_argument("b")
    sp.set_defaults(func=cmd_compare)
    return p


def main(argv: Optional[List[str]] = None) -> int:
    args = build_parser().parse_args(argv)
    from .dbp import BibleBrainError, DownloadForbidden
    from .pipeline import AlignError
    from .romanize import RomanizationError

    if args.cmd == "book" and not args.audio_fileset:
        _log("--audio-fileset is required")
        return EXIT_FATAL
    try:
        return args.func(args)
    except DownloadForbidden as e:
        _log(f"refused: {e}")
        return EXIT_FATAL
    except RomanizationError as e:
        _log(f"error: {e}")
        return EXIT_FATAL
    except (BibleBrainError, AlignError) as e:
        _log(f"error: {e}")
        return EXIT_FATAL
    except KeyboardInterrupt:
        return 130
