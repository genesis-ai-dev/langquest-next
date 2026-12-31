# The app's new help words are recorded once a week, by a job on GitHub

Date: 2026-12-31 · By: Caleb Koster · Status: accepted

Reason: since 2026-12-31 help mode says its words with a recorded voice in all 16 app languages. A
recording is named by its words, so each merge that changes a help text takes its voice away: 565 of
2,926 English lines were new or changed in the 30 days before. A person who cannot read then finds
no play button on a phone. Recording them by hand needs a developer with Cloudflare access. Asked
whether a job should make the missing recordings each week, Caleb Koster answered: "Yes I want this
job, with dashboard visibility on its activity".

Chosen (`docs/localization.md`, "Help audio"):

- **A workflow on GitHub Actions** (`.github/workflows/help-recordings.yml`), each Sunday. Gemini's
  key and voice, ffmpeg and the catalogs are there already for the tutorial videos. It holds no
  production key: files, lists and its record go through the app Worker's door
  (`apps/web/worker/helpRecordings.ts`), which only that workflow on main can open.
- **Only what help can say.** `scripts/help-keys.ts` asks TypeScript which catalog keys reach a help
  tooltip. Every string of the app would be about twice as much for each phone to download.
- **Code checks each sound, no person listens.** Silence, a cut and a voice that does not stop are
  said again, at most three times. The dashboard has a link that plays the new words.
- **The list changes last**, and the door refuses one that names a missing file or loses half of its
  lines, because phones trust that list. Files stay in the store when their words go: they cost
  cents, and a word that comes back has its voice at once.
- **A page of its own on the ops dashboard** (Help recordings, under Systems), from one row for each
  run that is written again as the run goes on, so a run that works now and one that was cut off
  both show.

Rejected: recording at each merge (most weeks have more than 100 merges, and a text often changes
twice before it settles); recording on the phone's request (the first person waits, and offline
there is none); the job container behind the Worker (it has neither the catalogs nor the app's
TypeScript, and no Gemini key).

Reverse if: people say a week without a voice is too long, then run it each night: the job records
only what is missing, so the cost stays the same. Or Gemini's voice changes so that old and new
lines no longer sound like one person.
