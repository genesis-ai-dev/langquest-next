# Versification study (research only)

Caleb asked on 2026-12-08 for a study of how every Bible we can reach numbers
its verses. This folder is not app code. It reads sample chapters of Bible
Brain Bibles that eBible.org does not have, slowly, so that the app's
reference material keeps the Bible Brain key.

- `tasks.json.gz`: the chapters to read, `[fileset, BOOK, chapter]`.
- `bible_brain_read.py`: reads them at 1 call a second (about 20 % of the
  key's 1,500 calls in 5 minutes) and pauses when the window is 40 % used.
- `.github/workflows/versification-study.yml` runs it in three jobs in a row
  (about 16 hours). It runs on a push to this branch only.
