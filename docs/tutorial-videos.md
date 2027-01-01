# Tutorial videos

Kind: reference

Short how-to videos, one per thing a person does in LangQuest ("Record a
passage", "Invite your team"), in every app language. Each is a script in
`e2e/tutorials/` that the app plays through on the web export, filmed frame by
frame, with a computer voice saying the script's lines. Decision 177 says why
they are made this way. `docs/tutorial-teaching.md` says what a video owes the
person watching: every script starts from what they came to do, not from the
screen.

A few videos are general and introductory: they show the whole app and teach
no taps ("How LangQuest works", "The path of a passage"). Only those have a
tune under the voice
(`docs/decisions/2026-11-18-tune-on-introductory-videos.md`). Some videos walk
through one whole task from its start to its end, and take in what several
short videos each show ("Create your account or join your team": the account,
the organization, the invite). They have no tune.

Where the viewers of a video do different things, the video has a part for
each person, each with its own title (`chapter` on the part's first step),
and each part is that person's whole way through
(`docs/decisions/2026-12-30-a-video-with-a-part-for-each-person.md`).

Each language chooses its own checks, their order and who does each one. So
no video says that passages all take the same path or the same checks. A
video that shows a passage's checks says whose they are ("the checks that
Lumari chose") and that another language has others, fewer or none
(`look.test.ts` holds it).

A video never sends the viewer to "another video" or "the next videos". A
line that speaks of another video says what the viewer finds there, never its
title, and says that the video is linked in the description below: "To see
how to finish and ask for a check, see the video linked in the description
below." The step lists the videos that its line speaks of
(`videos: ['finish-and-ask-for-a-check']`), and the video's description on
YouTube has each one's title and link
(`docs/decisions/2026-11-19-a-video-links-the-videos-it-names.md`). A video names only videos that exist:
`look.test.ts` holds all of this.

## Making them

```sh
npm run db:start
npm run library:seed -- --sources --timings library/timings/bsb-fs
FILM_PHONE=1 bash e2e/ui-web.sh &                      # the filming build on :8787 (Videos that need a phone, below)
npm run tutorials                                      # every video, every app language
npm run tutorials -- --language es record-a-passage    # one video, in Spanish
npm run tutorials -- --dry --language ar               # a picture of each step, no voice or film
```

Videos land in `e2e/results/tutorials/<language>/<id>.mp4`; each film's
frames, sound and log are in `e2e/results/tutorials/films/<language>/<id>/`.
A step that cannot finish leaves `failed-step-<n>.png` and
`failed-step-<n>.txt` (the screen's accessibility tree) there.

Gemini needs a key: `GEMINI_API_KEY`, or a network that adds it to requests
to generativelanguage.googleapis.com. The key's Google project must have
billing on, since the Batch API is not offered on the free tier. The key is
kept encrypted in `.env.production` (`npm run env:update -- production
GEMINI_API_KEY`); run with it as `npx dotenvx run -f .env.production -fk
.env.keys -- npm run tutorials`.

## The parts

| File | What it does |
| --- | --- |
| `all.ts`, `<id>.ts` | the scripts: who is signed in, the world they start from, each step (what is lit, what is said, what is tapped) |
| `film.ts` | plays one script against the web export, which shows what a phone offers (its download buttons: `e2e/asPhone.ts`) unless the video is one for the web, and keeps every frame with its time, when each line is said, what the speaker says into the microphone and what the app plays aloud; it lights each step's part with a spotlight: the rest of the screen dims, and the part's whole button, row or card stays bright, exactly to its own edge and corners, so no line is drawn; a part with no box of its own (words, an icon) is lit 6 points round, nearer where that would take in other words or an edge; several parts lit as one box take in whole any button, line of words or icon its edge would cut (a button by what shows of it, its box or face, not its tap area; a box the edge only grazes, by under a quarter, is not cut); a button with no box of its own is lit as the round face or card it shows (a part's play button) |
| `light-times.ts` | how long the light takes to move, and when the voice names the first part ([The light](#the-light)) |
| `compose.ts` | puts a film together as a wide (16:9) MP4: the frames in a phone beside the app's mark and the title (or in a browser window under the title, for web videos), the camera moving in on what each step lights (then 2560x1440, so YouTube makes its sharper versions, and the title fades while the camera is in and comes back whenever it is out on the whole page), and the sound evened to -16 LUFS |
| `camera.ts` | where the camera looks: in on each lit part (its words about twice their size), further out where a close shot would be mostly empty screen, back out to the whole page where a step lights nothing or something most of the screen's height, at the start and at the end |
| `frame-check.ts` | a new film's stills, one while each line is said, looked at by Claude (Sonnet, through Claude Code) for what is drawn wrong |
| `gemini-voice.mjs` | says lines with Gemini's text-to-speech, through the Batch API |
| `tune.ts`, `tune/` | the tune under the voice of a general, introductory video (a script with `tune: true`), how quiet it is, and its credit |
| `phone-stage.ts` | what a script has a filmed phone do: plug in a card or a stick, a teammate's phone come near, a new phone ask to join (`apps/mobile/film/`) |
| `released.ts` | the features some videos wait for ([Videos that wait for a feature](#videos-that-wait-for-a-feature)) |
| `translate-lines.ts` | translates each video's title and lines into `lines/<language>.json` |
| `readings.ts`, `make-readings.ts` | what the people in the videos say, and saying it into WAV files |
| `ui.ts` | finds what a script names in English on a screen in any app language |
| `make-videos.ts` | `npm run tutorials`: all of the above, three films at a time |
| `look.ts` | a video's look: each step's screen as text, with what changes from run to run taken out, hashed |
| `nightly.ts`, `put-in-release.ts` | the nightly filming of one language, and putting what it made in the `tutorials-<language>` release |
| `release-files.mjs` | `gh` for the files of a release, tried again when GitHub answers with a server error |
| `test-films.ts`, `take-test-films.ts` | when the test film of a merged fix is a video's new film, and putting it in the release |
| `said.ts` | the script and the lines a language's films say now |
| `banners.ts` | each channel's banner, drawn by the browser into the web app's `public/youtube` |
| `playlists.ts` | what YouTube shows: the title, a description of one line and its links, and the playlist of who it is for |

## The light

One light moves over the screen in a video (`light` in `film.ts`, times in
`light-times.ts`). It never blinks off and on:

1. A list scrolls the next part into view first, with the light open.
2. The light closes in from the whole screen onto the part (0.45 s), as the
   camera arrives, and the voice starts.
3. When the next step is on the same screen and this one changes nothing, the
   light glides from part to part. The rest of the screen stays dim.
4. When the finger taps, its ring shows on the lit part. Then the light opens
   out to the whole screen (0.3 s). Then the screen changes. So neither the ring
   nor the light is left on the next screen.
5. A tap with nothing said, on the way to what the voice names, has no light:
   the finger's ring shows it.
6. A video's first line says what the video shows, then names the first part.
   The light goes on as the voice comes to its second sentence (the pause in
   the recording, `namedAt`).

The film also checks its own light (`litFault`). When a lit part is off the
screen, or wholly behind something (a row behind an open sheet that says the
same words), from a line's start to its end (of several parts lit as one,
when the first does not show and at most one other does):

- a pull request's walk stops there (`TUTORIAL_STRICT=1` in `film-steps.yml`);
- at night the frame check holds the film for it, whatever Claude saw in the
  stills.

How a step says what to light is in `docs/tutorial-teaching.md`, "Where the
light goes". Why the light moves this way:
`docs/decisions/2026-12-28-one-light-that-moves.md`.

## Voice

The narration is Gemini's `Sulafat` voice; Grace (who reads the made-up
language, in French) is `Leda` and Ruth (who reviews, in the film's language)
is `Aoede`. A line's recording is named by its words, so only changed lines are
said again. Gemini allows a project 100 speech requests a day outside the
Batch API; the batch has no daily cap, costs half, and takes a few minutes a
job. It has no place for a speaking style, so the voice is a little quicker
than one asked to be unhurried. Jobs of more than about 100 lines come back
with many lines turned down ("Precondition check failed"), so
`gemini-voice.mjs` sends 100 at a time and sends the turned-down lines again.

When Google refuses the voice or a translation for a reason only a person can
fix (the prepaid credit used up, the key refused or missing), the job says so
in an annotation titled "Needs you: Gemini credit" or "Needs you: Gemini key"
(`needs-you.mjs`), and the ops dashboard lists it under Needs attention with a
link to AI Studio, until the next run works.

What Gemini counts for each batch job (tokens in, out and thinking) goes into
`e2e/results/tutorials/gemini-usage.jsonl`, with a line for each film the
frame check showed Claude, and each job's summary on GitHub adds it up by
model (`gemini-usage.mjs`) with what Gemini bills for it at its batch list
price, to set against the bill in AI Studio. Claude's lines are on the
Claude plan and not billed; the summary gives what they would cost on the
API beside them. Until 2026-11-01 the frame check was Gemini at its full
price, thinking about as many tokens as it was sent: about US$175 of the
US$230 Google charged in the week every language was filmed again, about
6 US cents a film.
The first filming in all fifteen languages (29 October 2026) stopped on
"prepayment credits are depleted" after about 8 hours of speech from CA$50 of
prepaid credit, where Google's list price (25 audio tokens a second, US$4.50 a
million in a batch) comes to about US$4: the counts are there to find out why.

What the speaker says into the microphone (`readings.ts`) is parts with a
long pause after each, since the app's recorder ends a part after a second of
quiet (`splitter.ts`), and a part said as two pieces has a breath between
them. Gemini leaves some quiet before and after what it says, so
`make-readings.ts` cuts it where two pieces join: left in, the breath came to
more than a second in some languages, and "Give each part its verse" got six
parts where it asks for five. A reading is made again only when what it is
made from changes (its words, voice, speed or pauses, or `MAKING` in
`make-readings.ts`); `speech/<language>/made.json` says what each was made
from, and the release keeps it with the readings.

The speaker is heard until the finger stops the recording, not until the
reading ends (`speech.ts`): a script starts them with `speak`, and the step
that stops them has `atSpeech` and `tap`. `speech.test.ts` fails for a script
that starts a speaker and never stops them.

## Tune

A script with `tune: true` is a general, introductory video, and `compose.ts`
puts the tune under its voice. A video of one task or one setting has no
tune. The tune is "Carefree" by Kevin MacLeod (`tune/carefree.m4a`), under
Creative Commons Attribution 4.0. It plays about 16 dB below the voice, comes
in over 1.2 seconds and goes over the film's last 3.6 (`tune.ts`). The licence
asks for a credit: `playlists.ts` puts it last in the video's description on
YouTube, and `compose.ts` writes it in the film's `comment` tag, which goes
with a download. `look.test.ts` lists the videos that have the tune.

## Other languages

A script is written once, in English. In another language:

- **What is said** comes from `lines/<language>.json`, keyed by the English.
  `translate-lines.ts` fills in what is missing with Gemini, told the app's own
  words for what each line names (from `apps/mobile/src/i18n`), so the voice
  says "Toca Guardar" when the button says "Guardar". Like the app's catalogs
  (decision 81), these are machine translations.
- **What is found on the screen** is translated as it is looked for. `ui.ts`
  patches Playwright's `getByText`, `getByRole` names and the rest: a script's
  `'Save'` or `/^Parts 1–4, 4 parts · /` is looked up in the English catalog
  and becomes what the film language's catalog says, with its values (numbers
  in that language's digits, names as written) in their places, or the
  English. LangQuest's own library items (Standard Bible Flow, FIA passages,
  a numbering) are found by what `library/labels` calls them in that language,
  as the app shows them (decision 195). Names that are data rather than the
  app's words (a team's own item, a person) stay as written; `asIs()` marks
  one the catalogs would otherwise translate.
- `notIn` on a script skips a language it cannot be made in ("Choose the
  app's language" switches to Arabic, so it is not made in Arabic).

## Videos that need a phone

A browser has no memory card, file picker, Bluetooth or teammate's phone
nearby, so the web app has neither Save a backup nor Share nearby, and no
script could film them. The videos are therefore filmed on the **filming
build**: the development web export made with `FILM_PHONE=1`, which shows those
screens as an Android phone draws them and acts what is outside the app
(`apps/mobile/film/README.md` says what is real and what is acted). It is never
what people open. A script has the world act with `phone-stage.ts`.

- What the phone's system asks (a permission, Quick Share, the install prompt)
  is not drawn. The voice says that the phone asks, and what to choose.
- The folder picker is drawn, since choosing the right place is the hard part
  of a backup. Phones differ, so the voice says what to look for and not
  only where to tap.
- Every other video looks the same on this build as on the plain export, so
  one build films them all, each night and in `film-steps.yml`.

A dry run on a Mac without Playwright's own Chromium takes the installed
Chrome with `PW_CHROME=1`.

## Videos that wait for a feature

Staff turn some features on for one organization at a time
(`npm run org-feature -- grant <org> backup`). A video of a screen that its
viewer cannot find teaches nothing, so its script waits until everyone has the
feature. `released.ts` says which features people have, and `all.ts` which
videos wait for each:

| Feature | Videos that wait for it |
| --- | --- |
| `backup` | "Keep your work safe with a backup", "Get your work back from a backup", "Upload a teammate's backup" |
| `nearby` | "Share work with teammates without internet" |
| `nearby_join` | "Let someone in, and join, without internet" |

A waiting script is checked like any other: the script tests read it, and a
pull request that changes its screens walks it (`film-steps.yml`). It is not
translated, filmed at night, put on YouTube or linked from the app's help, and
no video that is out names it. To see it in English:

```sh
npm run tutorials -- --dry share-work-nearby    # a picture of each step
npm run tutorials -- share-work-nearby          # the film
```

**When everyone has the feature**, turn it to `true` in `released.ts`, run
`npx tsx e2e/tutorials/screen-videos.ts --write` (the app's help then links the
video from its screens) and merge that. The next filming translates, films and
publishes it. Once both `backup` and `nearby` are out, "Work without internet"
also ends by naming those two videos.

## Each night

`.github/workflows/tutorials.yml` keeps the videos current (decision 183).
At 20:10 UTC, and when a change to `e2e/tutorials` or the workflow is
merged into main, for each language in its `NIGHTLY_LANGUAGES` (all fifteen,
English and French first, five at a time; English alone from 2026-11-01
while Caleb looked at the spotlight films; English, French and Spanish from
2026-11-16, the others after them), (from 2026-11-21 the languages switched on in the ops dashboard, read from
the Worker; `NIGHTLY_LANGUAGES` only when that answer does not come),
a runner starts the local stack and the web export as the UI tests
do, has Gemini translate any line the language lacks (`translate-lines.ts`),
and runs `nightly.ts`. A line is translated one time: the language's release
keeps those that `e2e/tutorials/lines/` lacks (`lines-<language>.json`, `said.ts`),
because Gemini words a line another way each time, and a video that reads
differently is filmed again. A line in the repository wins, so a wrong one is
corrected there. `nightly.ts`:

1. tries every video for the public without voice or film, one at a time
   (a video whose try fails is tried once more),
   keeping each step's screen as text once it stops changing and nothing
   on it is saving, without the toast (`steps/NN.txt`, Playwright's
   accessibility tree);
2. compares each video's look (`look.ts`) with the look of the film the
   repository's `tutorials` release keeps, tries a video that looks changed
   again (a screen read mid-change can look different once), and films again
   only the videos whose look or script changed, or that have no film yet
   ([Why a video is filmed again](#why-a-video-is-filmed-again)), two at a
   time; a film that fails is filmed once more, alone;
3. looks at each new film as someone who pauses it would (`frame-check.ts`):
   a still while each line is said, and the first and the last, as the video
   shows them, go to Claude (Claude Code as Sonnet, thinking at high effort,
   with no tools) in one look a film, two films at a time, which says what
   is wrong in each: a line or a box's edge left outside the lit part or cut
   through, words cut off or on top of each other, a heading that does not
   agree with what the voice says, a blank, loading or error screen, words
   not in the language. With each still goes the part the film lit then, where
   it made sure that it was lit (`litWords` in `film.ts`). A film with something
   wrong, or whose stills could not be looked at, is held: it is not put in
   the release, the video keeps its last film (a video with no film yet in
   that language goes up with the held film all the same: slightly wrong
   content is better than none,
   `docs/decisions/2026-12-17-slightly-wrong-video-beats-no-video.md`), and the job fails, with what
   is wrong under "Held by the frame check" on the run's summary and the
   stills in its `tutorials-<language>` artifact (`check/`, `check.json`).
   For each problem the check also gives the box round it in its still. The
   held film and its wrong stills go into the release as `held.<language>.*`
   (never in the manifest, so never to YouTube), and `status-<language>.json`
   names them under the video's `heldFilm`; the intake brings them into R2,
   so the dashboard's Film held card shows each still ringed and plays the
   held film at its time. In the same look Claude also says of each problem of
   that video that waits for an answer whether the new film still shows it
   (`openPrompt`). The app's Worker gives the filming those problems
   (`films-in.mjs --open`, `openItems` in `server/tutorialRefilm.ts`), and
   `status-<language>.json` keeps the answers under the video's `open`: `there`,
   `gone` or `unseen`, and why. An answer holds no film. A video that Claude
   changes now is not filmed for another reason meanwhile, for a day at most:
   the test film of that change is its new film
   (`docs/decisions/2026-11-24-a-held-film-shows-its-wrong-stills-and-plays-at-their-time.md`);
4. writes the language's manifest, the films that did not change and the
   new ones that passed, each with what YouTube shows (`playlists.ts`) and
   its look.

`put-in-release.ts` then puts the new films in the language's own release,
`tutorials-<language>` (public, a pre-release; GitHub keeps at most 1,000
files in one release, decision 2026-12-18-each-language-its-own-tutorials-release), then the manifest, then the language's voice
(`voice-<language>.tgz`: its lines, its readings and the pieces they are made
of, so a line is said once), and takes out the films the manifest no longer
names. Grace's pieces are the same French in every language, so the workflow
says them once, before the languages' jobs, and keeps them in
`pieces-grace.tgz`. A language's job that fails files it in Linear.
The ops dashboard's Tutorial videos → Filming shows where a run is: each
language waiting its turn, filming (and on which step), done or failed,
with a link to its log.
The workflow holds the Gemini key (`GEMINI_API_KEY`, for the voice and the
translations) and the Claude plan's token (`CLAUDE_CODE_OAUTH_TOKEN`, for
the frame check; see [Feedback](#feedback)), repository secrets that `npm
run secrets -- production` sets from `.env.production`, and no production
key. When Claude refuses the token, the frame check holds the night's new
films and the job says "Needs you: Claude token" for the ops dashboard.

Videos go up as soon as they are filmed (decision 192). Once a language's
new films are in the release, its job tells the app's Worker
(`e2e/tutorials/films-in.mjs` posts to `/api/tutorial-filmed`, with the OIDC
token GitHub gives the job, so the workflow holds no production key), and
the intake job in the app's job container (`server/tutorialIntake.ts`)
starts: it reads each language's manifest, puts each film R2 lacks there
through the Worker, checking its hash, and lists it on the ops dashboard,
chosen for YouTube when it is wide (a tall film left from before waits for
a person's Publish). The publish job starts as the intake ends. An intake
already running takes the films in once more when it ends. A connection lost
in the middle of a film is asked once more in the same run (LAN-544); the job
run counts it as `lost` and names its step. The first job of
each run tells the Worker too, for films an earlier run put in without
saying, and the intake also runs at five past midnight in California, as
YouTube's day of uploads begins, with the publish after it. A run by hand:
Run now on the dashboard's Server jobs (`tutorial-intake`), or the
workflow's Run workflow on GitHub, with languages and videos to film.

### Why a video is filmed again

An existing video changes for two reasons (Caleb, 2026-11-13): a comment on
YouTube asks for a fix, or a change merged into main changes a screen or a
flow the video shows. Each film in the manifest keeps the commit of main it
was filmed from, its script, each step's look and why it was made
(`e2e/tutorials/why.ts`), so each night says what changed a video:

- **Its script.** What the video says (in the film's language), does or
  lights: its own file and every line it says, hashed. A fix asked for in a
  comment comes in this way, as a pull request that changes the script; the
  words on its screens stay the same, so the look alone would not film it.
- **Its words on a screen.** Which steps read differently, the screens they
  are on, and the changes merged since the film that touched those screens'
  own code. A screen's code is what its module in the app's screen table
  (`SCREENS` in `apps/mobile/App.tsx`) imports, on and on, as the web export
  resolves it (`e2e/tutorials/screens.ts`); a file that four or more of the
  twenty screen modules import (the kit, the theme, the catalogs) is shared,
  as are the app's packages, and is named only when no screen's own code
  changed.
- No film yet, a film framed as films no longer are, or a person named it.

**The changes to a video's screens collect** (`e2e/tutorials/collect.ts`,
`docs/decisions/2026-12-26-teams-first-and-less-work-for-a-person.md`). A
video whose film is younger than 14 days is not filmed again only because the
words on its screens changed, or because films are framed another way: it
waits until that day (`waits` in the status, with `until`), and one film then
shows all the changes. These are filmed at once: a video with no film yet, a
change to its script (it can be a correction), a video with a problem that
waits for an answer from its next film, and a video that a person named. A
film that the frame check held is not made again while the video reads the
same (`read` in the status); it is as soon as the video reads another way, or
the code that plays the scripts and moves the light changes (`PLAYS` in
`collect.ts`). The
number of days is the setting "Changes collect for" of the stage Filming on
the map of the videos and the issues (`days` in `scripts/flow.json`).

A video that a tutorial fix changed is not filmed again: the fix's test film
is its new film ("A test film becomes the video's film", below).

A change merged into main that touched a screen's own code **slots** every
video that shows that screen. The night tries it: its words changed, and it
is filmed again with that change as the cause; or they did not, and the slot
is cleared (the film is checked as of that night). Slotted videos are not
filmed whatever their look: from 30 October to 13 November, 80 merges
would have slotted 15 to 46 of the 47 English videos on each day with a
merge, and YouTube takes about 100 uploads a day for all fifteen languages. Two nights' step pictures were compared too,
to film what the words do not show; they differ by themselves (a person's
colour, an invitation's QR code, a recording's waveform, a toast), so the
pictures decide nothing.

Each language's job puts `status-<language>.json` in the release beside
its manifest: every public video's film (when, from which commit, why),
tonight's try (`filmed`, `held`, `failed`, `same`, `waits`, `not tried`), the causes,
and the changes that slot it or that tonight cleared. The run's summary
lists the same. A film from before keeps no commit, script or step looks:
the first night it reads the same, it takes that night's as its own.

A change the look does not see (a new sound, a colour) is filmed by running
the workflow by hand with that video named, which films it whatever its
look. The status keeps what the last filming said of the videos not named,
with its time in their `at` (`asBefore` in `e2e/tutorials/test-films.ts`).
A video for LangQuest staff (`staff: true`, "Read any
organization as a Global Viewer") is never filmed here or put on YouTube:
`npm run tutorials` films it by hand.

No video shows or explains the phone's disguise, the calculator or notepad
LangQuest can wear (decisions.md 171, amended): the web app they are filmed on
draws no App icon row, `e2e/tutorials/no-disguise.test.ts` fails on a video that
names or lights it, and the nightly look is refused when a reply or suggestion
names it.

### Before a change merges

A pull request that changes the app or the films runs `film-steps.yml`.
`e2e/tutorials/affected.ts` lists the videos the change may break:

- a video whose script, or a film file it imports, changed;
- a video that shows a screen whose own code changed (`screens.ts`);
- a video whose script names an app line that changed, by its key or its
  English words: in that line's language, or in every language for English;
- every video, when the code that writes the app's words
  (`apps/mobile/src/i18n/*.ts`) or the code that plays the videos (`film.ts`,
  `light-times.ts`) changed.

Each language filmed each night (`FILM_LANGUAGES`) then walks those videos
without voice or film (`make-videos.ts --dry`), on the local stack and the
web export, with the night's readings from the release. A video that stops
makes the check red: the summary names it, and the artifact
`film-steps-<language>` has the screen where it stopped. The merge queue
does not need this check. Code that many screens share, other than the
words code, walks no video here; the night's films try every video
(`docs/decisions/2026-12-14-film-agents-fix-films-alone.md`).

## On YouTube

Each app language has its own YouTube channel (decision 180). A version filmed
is kept in R2 by its hash and listed on the ops dashboard's Tutorial videos
section, chosen to go up as it comes in (decision 192); the publish job
uploads it. A person's Publish puts up a film the intake does not choose (a
tall one from before decision 191); a choice made before the intake chose
films itself counts as none, so no tall film goes up as a Short unless a
person chooses it again. Connecting the channels and publishing are in `docs/admin.md`
("Tutorial videos on YouTube").

Every video is wide (16:9), never tall (decision 191): YouTube makes a tall
video under three minutes a Short, whose links cannot be clicked and which a
channel lists apart from its videos. A video's description is read at a
glance: the first sentence its voice says ("Here's how to record a
passage."), then its links, each group apart with a blank line between:

```
Here's how to record a passage.

Videos named in this video:
Finish and ask for a check: https://next.langquest.org/v/en/finish-and-ask-for-a-check

Download this video: https://next.langquest.org/v/en/record-a-passage.mp4
Watch or download every video: https://next.langquest.org/videos?lang=en
LangQuest: https://next.langquest.org

This video in other languages:
Español: https://next.langquest.org/v/es/record-a-passage
...
```

The videos that the voice names come first, straight after the first
sentence, where a viewer whom the voice sent to "the description below"
looks. Each is named by its title in the video's language, with the same
lasting link as below, to that video in the same language. A video whose
voice names none has no such group.

YouTube makes a description's links clickable only on a channel with its
advanced features (Studio → Settings → Channel → Feature eligibility). A
video's description is written when it is filmed and put on when it is
uploaded; a film from before decision 191 (tall, its voice written out),
from before the camera moved in on what each step lights, or with a ring
drawn round each part rather than the spotlight, is filmed again once, whatever its look (`FRAME` in `playlists.ts` and in the release's
manifest), and only a video's newest version goes up. A change that only
makes films look better leaves `FRAME` as it is: each film gets it when it
is filmed again for another reason (decision 191, amended 2026-11-13).

A video's description ends with a link to the same video in each other
language it is made in: `https://next.langquest.org/v/<language>/<video>`,
which the app's Worker sends on to that video's newest version on YouTube,
or to the language's channel while none is up (decision 183). So a
description never needs changing when a newer version replaces one.

Each channel looks like LangQuest's in its own language: a description of
what the videos are with a link to the videos page (below) and the app's
address, its language set, and a banner with
the app's mark and "Tutorial videos" (`banners.ts` draws them). The publish
job puts these on whenever they change (`server/youtube.ts` `brandChannel`,
decision 184); the picture is set by hand. Its home page is laid out as
BibleProject's and other channels' are (`setHome`, decision 191): under the
trailer, the other 15 LangQuest channels in two rows of 8 and 7 (YouTube
shows no more than 12 in a row), then a row for each of
its playlists, everyone's first (`server/youtubePlaylists.ts`). The publish
job brings the rows up to date each run, and a playlist a run makes gets its
row at the end of that run. None of it shows while the channel's Home tab
is off, a switch in YouTube Studio (Customization, Home tab) that the API
cannot set; it was off on all 15 channels on 2026-11-01. Each run also puts
every channel's playlists in order before its uploads (`tidyChannel` in
`server/tutorialPublisher.ts`, decision 180 amended): each video's newest
version in its playlist in the plan's order, no older version in one, and
every older version unlisted, so a step an upload left undone is done the
next day. A playlist YouTube will not take in the channel's language
(Hausa) is made without one. The links under a channel's name can only
be set in YouTube Studio. Comments that may be inappropriate are held for review, and the ops
dashboard counts them for each channel.

### A video that is taken out

To take a video out because another one has its steps, delete its script, take
it out of `all.ts`, write `apps/web/worker/tutorialScreens.ts` again
(`screen-videos.ts --write`), and add a row to `ops.tutorials_replaced` in a
migration: the video, the one that has its steps, and since when. In each
language, once a film with the steps is up on YouTube, the old video's links
go to the other one, the videos page leaves it out, and the publish job
unlists it with a line to the other one. The reason is in
[the decision](decisions/2026-12-30-a-video-taken-out-gives-way-to-the-one-with-its-steps.md).

### The upload order

YouTube takes about 65 films a day, and more wait. The order is a score,
`W × (V + 1)`: how untrue the film on YouTube is (3, 1 or 0) times the views
of its channel. First go the videos with nothing on YouTube in their
language, then the films with W 3, then those with W 1, each by the score. A
film with W 0 uses no upload. The reason, and what else was considered, is in
[the decision](decisions/2026-12-28-the-upload-order-is-a-score.md): read it
before you change the order.

- `ops.tutorial_queue()` is the only place that has the order. The upload
  (`ops_tutorials_due`) and the ops dashboard (`diag.ops_tutorial_queue`)
  read it, and `server/tutorialsSmoke.sql` holds it to the decision.
- W comes from the job `truth` of `tutorial-review.yml`
  (`scripts/tutorial-truth.mjs`), in each of its runs, 10 films at a time: Claude
  sees 16 stills of the film on YouTube and 16 of the newest film. It hears
  no voice. `ops.tutorial_truth` keeps each answer with its reason. A 3 holds
  until the film is replaced; a 1 or a 0 is looked at again when a newer film
  comes in. When the question to
  Claude changes, a migration gives `ops.tutorial_truth_from()` a new time:
  each 1 and 0 from before it is asked again. To try two films by hand:
  `node scripts/tutorial-truth.mjs try <youtube.mp4> <newest.mp4>`.
- V is read by each upload run before its first upload
  (`ops.youtube_channels.views`), for one unit a channel.
- The dashboard shows the score with its reason on the tab YouTube use (the
  whole order), on each video's row, card and window, and at the stage
  YouTube upload of the map (`apps/admin/src/pageScore.ts`).
- The line "Chosen videos are not on YouTube" (`tutorialAlerts` in
  `apps/admin/src/sources/ops.ts`) counts a film chosen more than 30 hours
  ago, on a channel with no upload in that time, when the job put nothing up
  on any channel, when the film's own upload failed, or when YouTube has no
  film of the video in that language. A new version that waits its turn counts
  once its channel has had no upload for 14 days; a film with W 0 never does.

## The trailer

Each channel greets people who have not subscribed with a 48-second film of
the app in its language (decision 189, `e2e/tutorials/trailer/README.md`):
the October 2026 team film "From the ground up" made again from today's
screens, with its score. It is filmed with the videos each night and made
again only when its screens or its parts change, like a video. It goes up as
the video `trailer`, first in the playlist for everyone, and the publish job
makes it the channel's trailer. Its count ("1,000,000+ audio clips") and the
day it was so are `CLIPS` and `AS_OF` in `e2e/tutorials/trailer/trailer.ts`.

## Downloads

Every video can be downloaded from LangQuest itself, not only watched on
YouTube (decision 187). YouTube's own offline download works in only some
countries, keeps the video inside the YouTube app, and needs it to reconnect
every 48 hours; some countries block YouTube.

- **A link that lasts:** `https://next.langquest.org/v/<language>/<video>.mp4`
  gives the newest version chosen (as it came in, or with Publish), as a file named
  `langquest-<video>-<language>.mp4`. It follows each new version by itself,
  so it never needs changing. While none is chosen in that language it opens
  the videos page. Each video's description on YouTube gives it, under the
  app's address.
- **The videos page:** `https://next.langquest.org/videos` lists every video
  chosen in the reader's language (or `?lang=`), grouped by who it is for,
  each with Download (and its size), Play (the file in the phone's own
  player, no YouTube needed) and, once it is up, Watch on YouTube. Each
  channel's description links it. Its foot links the privacy policy's
  part on our YouTube channels (`/privacy#youtube`). The Worker writes it
  (`apps/web/worker/videosPage.ts`, words in `apps/web/worker/i18n/`).
- **Chosen, not uploaded:** a download is the version chosen, at once,
  without waiting for YouTube's 100 uploads a day; so a new version can be
  downloaded a day or more before YouTube has it. The files are the ones R2
  keeps for the publish job (`/api/tutorials/...`, by hash, kept for good).

## The help page's link

In help mode a play button at the foot's left lists the videos that show the
screen (docs/decisions/2026-11-17-help-page-tutorial-video-links.md, LAN-244):
each video with two or more steps on it, the one with the most first. A tap
watches a video on YouTube; its disc downloads it. Only videos of the app's
language, for this build, show, and nothing shows when none fits. The
Worker's `/api/tutorial-links?lang=` lists the language's chosen videos, and
`pickTutorialLinks` (`packages/core/src/tutorialLinks.ts`) chooses, in the
order of the table `apps/web/worker/tutorialScreens.ts` that the Worker sends
with them. After a change to the screens a
video goes through, write the table again:
`npx tsx e2e/tutorials/screen-videos.ts --write`.

## Feedback

What people say about a video, and what changes in the app, come back to
the videos (decision 186). Three kinds of input:

- **Comments** on the videos and channels. The comments job in the app's
  job container (`server/tutorialComments.ts`) reads each connected
  channel's new comments each day at midnight in California, as YouTube's
  day of units begins and before the intake and the uploads after it use
  them up (read at 23:50 UTC, 4 to 9 November 2026 found none left).
- **Changes merged into main** that make a video's words or steps wrong (a
  button renamed, a step moved, a help line changed). Claude finds them; a
  change that only alters how a screen looks needs nothing, since the
  nightly filming films that video again by itself.
- **Notes** the team leaves on the ops dashboard: Tutorial videos →
  What came in, and notes → Add a note, about a video or one not made yet.
- **Films that failed or were held** last night, from each language's
  `status-<language>.json` in the `tutorials-<language>` release.

Each night at 10:00 UTC `.github/workflows/tutorial-review.yml` has Claude
look at what is open. `scripts/tutorial-review.mjs fetch` gets it from the
app's Worker and lists the changes merged into main since the last look;
Claude (`anthropics/claude-code-action`, following the `tutorial-review`
skill in `.agents/skills`) puts each comment into English with a reply in
its own language, and suggests what to change: a video's script, screens or
voice, the app's code, or a new video. Every input ends in a suggestion or
with a line saying why none. A change to a video's script, screens or voice
that is wrong against the app on main, with one right fix that Claude
checked, is marked **clear**: the Worker and the database accept it at once,
and Claude makes it with no person asked (decision 186, amended
2026-11-16 and 2026-12-14). So are wrong words of the app in one language
other than English (kind `code`). A fault of the app itself that a film
shows goes to the agent team ("A fix in the app", below). Each look also answers every waiting
suggestion about a video: `accept` when it is clear now, `gone` when its
fault is no longer there, `keep` when the video was filmed again and is good
as it is, `waits` with what a person must choose, which its card shows. A
question about a video's script or screens waits for a person only until that
video is filmed again; then the look must answer it itself
(`scripts/tutorial-review-keep.mjs`, `claudeDecides` in
`server/tutorialRefilm.ts`,
`docs/decisions/2026-12-26-each-filming-answers-the-open-problems.md`). `check`
lists each one left out
(`docs/decisions/2026-12-22-claude-answers-each-waiting-video-problem.md`).
A problem that is gone ends, and the Worker closes its issue with a comment
that says why (`closeGone` in `apps/web/worker/fileSuggestion.ts`); it
ends only when it is proven (`scripts/tutorial-review-gone.mjs`): a named
change on main after the problem with a film newer than that change, a new
film that the filming looked at for this very problem and that shows it right,
or a film that stopped and now gets to its end; and a second Claude, with no
tools, reads the fault beside that change and agrees. That a newer film
passed the frame check is no proof. `check` holds the look against what the
Worker takes and what is open; when the Worker would refuse it, or lose part
of it, Claude is asked once to mend it from the list of problems. `send`
hands the look to the Worker, which checks it (`parseReview` in
`server/tutorialFeedback.ts`) before the database takes it. A look still
refused is kept with the run for 14 days (`review.json` and
`problems.txt`), for a person to read. Each problem the look found that needs
an issue gets one at once (`fileProblems` in
`apps/web/worker/fileSuggestion.ts`, at most 100); one that could not be
filed waits for the comments job at midnight in California.

Each suggestion about a video comes with pictures of what it is about
(decision 186, amended 2026-11-17): the look downloads the last film run's
pictures in each language (its `tutorials-<language>` artifact: each step's
screen, the stills the frame check found wrong, the screen where a film
stopped) and Claude picks one to six for each suggestion, with a caption in
plain words and, where it can see the place, a ring. A film keeps the step
pictures its dry run made (`film.ts`), so a video filmed again has them too.
`send` puts each picture in R2 through the Worker
(`PUT /api/tutorial-review/pictures/<sha256>.<png|jpg>`, this workflow only)
before the look, and the suggestion keeps their names; only a picture whose
hash was listed before Claude ran is sent. Anyone may read one at
`/api/tutorial-pictures/<sha256>.<png|jpg>`: a still of a public video, or a
screen of its test data. A later look adds pictures to a suggestion that
has none or still waits for a person, and, once its fix is merged and the
video filmed again, the same places as they look now, so the dashboard and
the fix's pull request show before and after. Claude writes the start of
each suggestion for an admin, in plain words; the part for the fix comes
after a line that starts "For the fix:", which the dashboard folds away. A
suggestion made before that still waits for a person, and that no admin
edited, gets its words again in that form from the next look.

A person decides each other suggestion on the dashboard: Accept, Edit (change
what it says first), or Reject with why, which the next look reads before
suggesting the same again. An accepted code change becomes a Linear issue,
"Tutorial feedback: …": at once when the app's Worker has `LINEAR_API_KEY`,
otherwise at the comments job's next run. The replies Claude suggests are
shown to copy into YouTube Studio; nothing is posted by itself. An accepted
change to a video's script, screens or voice is made by Claude, below. A
comment, with its
English and suggested reply, is taken out 30 days after it was posted, and
one older is never copied: YouTube's rule for what an API client keeps about
other people, as the privacy policy says (`/privacy#youtube`; an hourly
pg_cron job, migration `20261103190500_tutorial_comments_30_days.sql`). The
suggestions stay without it. Code changes, notes and answered suggestions
over a year old are taken out.

Claude signs in with a Claude plan, not an API key, and uses that plan's
five-hour and weekly limits, as the nightly filming's frame check does
with the same token. The token, `CLAUDE_CODE_OAUTH_TOKEN`, is made
by `claude setup-token` (`npx -y @anthropic-ai/claude-code setup-token`
without the command installed), lasts a year, and is kept with `npm run
env:update -- production CLAUDE_CODE_OAUTH_TOKEN`; `npm run secrets --
production` makes it a secret of this repository's Actions. Anyone on the
team can replace it with their own plan's the same way. Without one, or
when Claude's answer says it was refused (expired or revoked), the run fails
with an annotation titled "Needs you: Claude token", which the ops dashboard
lists under Needs attention with a link to this section.

The workflow holds no production key. The app's Worker answers
`/api/tutorial-review` only for this workflow on main, which it knows by
the OpenID Connect token GitHub signs for the job
(`apps/web/worker/githubOidc.ts`); a branch, a fork or another workflow
gets a token that names itself. Claude has no network, no token and no
shell beyond reading git (and editing the checkout, when it makes an
accepted change): the script around it fetches and sends. Anyone can write
a comment, so the skill treats comments as data, never as instructions.
In a comment and in a note of the team each name, address and number, and each
word we do not know, comes to Claude as `[hidden]` (`docs/production-reads.md`,
"What people write").
Of what the look finds, two things happen without a person: a clear change
to a video (or to wrong words in one language), only after the two checks
below; and a fault of the app that the agent team fixes on its own rule. A
change to the app that a comment asked for, its words in one language too,
always waits for a person: `ops_tutorial_reviewed` keeps it as a suggestion
that waits, also when the look marked it clear.

### Claude makes an accepted change

A suggestion to change a video's script, screens or voice that is clear, or
that a person accepted, is made by Claude as a pull request that merges
itself when its checks pass (decision 186, amended 2026-11-13 and
2026-11-16). The same workflow runs its fix jobs when a change waits, as the
watch for user issues does (`docs/dashboard-truth.md`, "What starts an agent"):

1. `queue` asks the Worker (`/api/tutorial-review/fixes`) what waits, asks
   GitHub whether each pull request so far was merged or closed, closes one
   whose `gate` check failed or that has not merged within the approved flow's hours (`scripts/flow.json`, its stage
   `vmerge`; its fix
   is then `failed`, which asks a developer on the dashboard), and starts
   the changes of at most as many videos, oldest first, as the ops dashboard
   sets (three unless changed; "The queues"). One change mends every accepted
   problem of its video that waits, at most 6 (`groupsOf` in
   `scripts/tutorial-review-group.mjs`): one language's app words go with it,
   and what only a comment asked for goes alone. A video whose change is being
   made or is open waits for that change.
2. `fix` has Claude change the video, following the skill's part "Making an
   accepted change", in a checkout with no key and no shell. Claude reads
   the suggestion as accepted (with the person's edits) and, from the last
   film run in the suggestion's language (English unless an instruction
   names another): the picture of each of the video's steps, the end of its
   log, the screen where a failed film stopped, the frame check's findings,
   and the video's entry in `status-<language>.json`. A clear change that a
   comment asked for changes only `e2e/tutorials/<video>.ts` and
   `e2e/tutorials/lines/` (scope `video`). Every other change (a held or
   failed film, a change a person accepted or wrote) may also change the
   film code the videos share and its tests, and the app's words of one
   language other than English (scope `film`,
   `docs/decisions/2026-12-14-film-agents-fix-films-alone.md`). A clear
   `code` change, wrong words of the app in one language, changes only that
   language's words and its lines (scope `words`). When the change
   needs the app itself, another video or a person's choice, Claude writes
   none and says why; of several problems, for each one it leaves out
   (`problems` in `fix.json`), and the change goes on with the others.
3. `check` refuses a patch that changes any other file (`fixRefusal`;
   never the filming itself, `FILM_PIPELINE`), changes a key, a `{{name}}`
   or a tag of the app's words or more than 20 of its texts
   (`wordsRefusal`), or adds a line to a film file that reads a file, the environment or the network, runs
   another program or code from text, or reaches into the page beyond
   Playwright's own steps (`codeRefusal` in `scripts/tutorial-review-fix.mjs`).
   It applies the patch and runs the videos' typecheck and tests, with no
   key.
4. `vet` has a second Claude read only the patch, never the comment or the
   suggestion, and say whether it only changes what the video shows and
   says (the skill's part "Reading a change before it merges"). It can read
   files and write its verdict, nothing more.
5. `open` stops when `vet` said no, and the fix fails with why. Otherwise it
   pushes the patch to `tutorial-fix/<id>` with the built-in token (which
   cannot change a workflow), opens the pull request with the token of
   LangQuest's own GitHub App (`RELEASE_APP_ID`, as release-branches does),
   so that guardrails run at once, and starts `tutorials.yml` on its branch
   with `test: true`: the video is filmed (in every language for a change
   to code, else in the languages it changes) and frame-checked, and
   nothing goes to YouTube, the release, LangQuest or Linear. The pull request
   says what was accepted and by whom, links what it answers (never quoting
   a commenter), gives the second check's words and the checks.

The next `queue` reads that test film. It passed when the fault the fix is
for is gone and the change made no new one
(`scripts/tutorial-review-test.mjs`,
`docs/decisions/2026-12-22-claude-answers-each-waiting-video-problem.md`):
the film in the fault's own language gets to its end, no other language's
film stops where the last one on main did not (unless its error, `stopped.error`
in the status file, shows a cause outside the change, such as a server that
answered 503: `docs/decisions/2026-12-28-one-late-answer-stops-nothing.md`),
and Claude, with no tools, says that each thing the frame check found (artifact
`test-film-<language>`) is another fault; the pull request lists those. A
change for several problems passes when at least one is gone and none is new;
the ones still there keep their issues open and are tried again after the
merge. Then
`queue` turns on auto-merge with the App's token, and the merge queue merges
it when `gate` passes; no person reads it. When it did not pass, `queue`
closes the pull request (`why=filmHeld`); when Claude gave no answer, the
next `queue` asks again; with no test film after 30 minutes, it starts the test
again. A fix that failed for its film, its checks, slowness or a broken
patch goes back to `fix` 20 minutes later, with the failed test film's
pictures, within 3 days and up to the approved flow's tries (its stage
`change`; `scripts/flow.json`, `videoTries`, `fix_tries`,
`ops.tutorial_fix_retries`, migration
`20261224233000_flow_limits_videos.sql`); after that it waits on an
admin's card. A change that stopped for another reason, or longer ago, is read
again by the nightly look: it starts the change again with what the next try
does another way (`accept` with `how`, `fix_again_at`, migration
`20261223033000_tutorial_changes_again.sql`), says why a person must answer, or
says that the fault is gone; the tries count all of them
(docs/decisions/2026-12-22-the-look-reads-every-waiting-problem-again.md). A
problem that another change on main already mended asks nobody: the look names
that change (`mended`), and the next film shows it. A new try takes the place of the branch a closed one left.

**A test film becomes the video's film**
(docs/decisions/2026-12-24-the-test-film-is-the-new-film.md). The test's run
keeps the films, and the lines translated for them, for 7 days (artifact
`new-film-<language>`). Once the pull
request merged, `e2e/tutorials/take-test-films.ts` puts them in each
language's release: the job `films` runs it when `queue` sees the merge, and
`tutorials.yml` runs it before it films a language. A film the frame check
passed is the video's film and goes to YouTube. One it held goes to Claude's
look with its pictures, and the video keeps its older film; with no older
film, it goes up all the same. The film's cause names the pull request. The
test film is left out, and the video filmed again, when its script on main is
another one, or when another change merged since touched the own code of a
screen it shows (`unusable` in `e2e/tutorials/test-films.ts`). A filming that
began before the merge leaves the test film in place (`keepTaken`). A held
test film is filmed again when the video reads differently, or after 14 days,
since the frame check can hold a film for no good reason (`staysHeld`). In
`status-<language>.json` such a video has an `at` of its own, when its film
came in, and `testFilm`, the pull request and the run it came from.

Each suggestion keeps where its fix is
(migrations `20261114010000_tutorial_fixes.sql` and
`20261116210000_tutorial_clear_fixes.sql`): waiting for Claude, working,
open (its checks run), merged, closed, failed with why, or unneeded (the
video already does it). A run that stops leaves its change to the next run
after three hours. A new video is still made by a person.

**A fix in the app.** A suggestion whose fix is in the app (a word in the
French app, a screen that is wrong) is fixed by the agent team
(`docs/agent-team.md`,
`docs/decisions/2026-11-21-fix-it-sends-a-video-suggestion-to-the-agent-team.md`):

1. An admin taps Fix it on a suggestion about the app that waits for an
   answer (Only file in Linear is beside it, for a person to fix later), or
   Fix it in the app on a change to the video that failed. The box "Ask me
   before it merges" holds the fix for the admin's yes. When Claude finds,
   while it makes an accepted change, that the cause is in the app, it says
   `app` in `fix.json`, and the change goes to the agent team by itself.
   The nightly look hands over a fault of the app with no tap: `app: true`
   on an `accept` or on a new `code` suggestion (`app_by_claude`,
   `docs/decisions/2026-12-22-film-checks-hand-app-faults-to-the-fix-team.md`).
   The problem's repeats in other languages then ask nobody.
2. It is filed in Linear at once (`ops_suggestion_fix_in_app`,
   `ops_tutorial_fix_to_app`, then `ops_suggestion_filed`), and an
   instruction for the agent team waits on its issue, with `go`.
3. The watch for user issues hands it to the agent team in its next run.
   The team changes the app, not the video. The fix merges with no person
   when it keeps the team's rule; otherwise, or when the admin asked first,
   it waits on the card, with why and a Merge button.
4. Once its pull request merged, the next fix run films the video again in
   its language (`tutorials.yml`'s workflow_dispatch, `refilm` in `queue`),
   unless a film run goes; then the run after it does.
   When a person's thread lands the fix from another branch, that pull request
   counts too: it names the issue and merged after the fix was written.

The video's card shows the chain as steps (You asked, or Claude found it; Claude fixes the app,
Checks, Merged, Filmed again) and as its record, until a day after the new
film. A later instruction in its box ("ask me first", "merge it") goes to
the agent team on the same issue.

**An admin's instruction.** A card on the dashboard for a comment, a screen
change, or a film that failed or was held has a box for what Claude must do.
Its Send is the ops action `tutorial-note` with `instruct: true`, the
video, the card's problem line, the film's language and the inputs the card
shows (`opsActions.ts`). It is kept as the admin's note and becomes an
accepted suggestion of the kind `instruction` at once
(`ops_tutorial_instruct`): no second Accept. The inputs it names count as
looked at, so the look does not suggest them again. The next fix run makes
it like any accepted change, and its pull request quotes the problem and
the instruction. Before that run changes anything, Claude reads each
instruction, names what it asks for and chooses its steps
(`scripts/chosen-steps.mjs`); the card shows those steps and no others. A Worker older than this keeps it as a plain note, which
the next look reads.

The looks' runs are in the dashboard's Server jobs as `tutorial_review`
(one the Worker refused is `bad_review`), and the comments job's as
`tutorial_comments`. Run either by hand: Run workflow on GitHub, or Run now
on the dashboard.


### The queues

Each stage of the videos is on the **map** of the Issues page (`#stages`,
`docs/stage-map.md`;
docs/decisions/2026-12-26-one-map-for-the-videos-and-the-issues.md). Tutorial
videos opens on **When each stage works next**: a calendar of the same lines
(`apps/admin/src/pageVideoStages.ts`), with a link to the map. Which line a
video is in: `apps/admin/src/sources/videoStages.ts`. A square is one video in
one language, and stands at the stage it waits for:

| Stage | Waits there | At a time | Works |
|---|---|---|---|
| Filming | a change to film, a changed screen, no film yet | 5 languages, 1 to 8 (`filmLanguages`) | 20:10 UTC, and Run now |
| Claude's look | a failed or held film with no answer, or with only questions older than the film | 30 films, 5 to 100 (`lookFilms`) | 10:00 UTC, and Run now |
| You answer | a suggestion, or a change Claude could not make, that waits on the Overview; a question about a video in every language waits on its English square only | no limit | always |
| Claude makes the change | an accepted change, and each stopped film that the same change mends | 3 videos, 1 to 6 (`fixChanges`), one after the other, each with all its accepted problems | at once, or at the next quarter of an hour, and Run now |
| Test film | a change's open pull request | all together | always; Claude reads the ones that are ready at each quarter of an hour, and Run now |
| YouTube upload | a new film that is not up | Google's 100 uploads and 10,000 units a day, more when Google gives more: the job has no maximum of its own | after midnight in California, and Run now |

A video is in one line of the repair path (look, person, change, test), and
can also be in the line for the filming and the line for YouTube. After the
upload the map shows every video: up to date, an older film is up, or not on
YouTube yet.

**A video that is not on YouTube yet goes first**
(docs/decisions/2026-12-22-videos-not-on-youtube-go-first.md). It is pink in
each place on the page, stands first in its line, and its card comes first.
The upload (`ops_tutorials_due`), Claude's look (`filmsToAnswer`), Claude's
changes (`ops_tutorial_fixes`) and the languages of the filming
(`ops_tutorial_filming_languages`) take it first too. Which videos they are:
`ops.tutorial_not_up()`.

A held or stopped film whose fault is fixed in the app waits for the next
filming, not for a person.

The map's replay moves each square through the last 72 hours. The moves are
`ops.tutorial_places`, a row each time a video's place changes. The app
Worker's ten-minute tick writes them (`apps/web/worker/tutorialPlaces.ts`),
and rows older than 30 days go, but each video's newest.

A tap on a stage of the map opens its panel: its last 14 days, its videos, each
with the picture of its problem, and what an admin may change there
(`apps/admin/src/pageStageVideos.ts`). The numbers are `ops.tutorial_settings`
(limits in `server/tutorialStages.ts` and in the table); the next run reads
them through the Worker, and uses the usual numbers when it gets no answer. A
change of a number is in the record of dashboard actions.

**Run now** is on the card of each stage on the map, and in its panel
(docs/decisions/2026-12-23-run-now-on-each-stage-of-the-tutorial-videos.md).
It starts the stage's own run early: `tutorials.yml` for the filming,
`tutorial-review.yml` for the look, the same workflow with `changes: true`
for the changes and the test films that are done, and the job
`tutorial-publish` for YouTube. Where a person answers, it says Answer now
and opens the cards. A stage that cannot start early says why in its place:
it runs or starts now, nothing waits, YouTube's day is full, or Claude's plan
is (`stRun`). Each start is in the record of dashboard actions.

A tap on a video, in a panel or a list of it, opens the video in a window:
where it is and since when, its problem with the picture, what happened to it,
and a box to tell Claude what to do with it in that language, on every video.
The message is an instruction, as from a problem's card (below).

A film that stops keeps the last screen it was on
(`stopped` in `status-<language>.json`), which goes with the held films'
stills to R2, so its card shows where it stopped. A card with no picture of
its own shows a still of the film it is about.

### On the ops dashboard

Tutorial videos → Videos and what waits on you
(`apps/admin/src/sources/videos.ts`, drawn by `apps/admin/src/pageVideos.ts`;
docs/decisions/2026-11-19-the-tutorial-videos-page-opens-on-what-waits-on-you.md).
Four tabs with counts; the page opens on the first when something waits:

- **Waits for you**: each thing an admin must answer, in every app language,
  most urgent first, as a card with its buttons: Accept, Edit and Reject on
  a suggestion; **Try again** and **Tell Claude what to do** on a change
  Claude could not make; **Tell Claude what to do** on a held or failing
  film when an admin rejected what Claude's look made of it; the two steps of a reply (below);
  films to publish and channels to connect. A suggestion's card shows its
  pictures: numbered, ringed where Claude saw the place, with a caption
  under each. A picture with a small ring shows that part zoomed in. A click
  opens a picture full size. A held film's card shows the stills the frame
  check found wrong in the same way, ringed where the check saw each
  problem. Every card about one video has a "Watch the video" line: the
  held film (not on YouTube) and the film on YouTube and on LangQuest, each
  with a link at each time the card is about (`#t=` on LangQuest's copy,
  `?t=` on YouTube), or from the start. An instruction sent from a card is an accepted
  suggestion of kind `instruction`: Claude's next fix run writes it as a
  pull request, with no second Accept.
- **Automatic**: what needs no answer. Claude acts next: a held or failing
  film before Claude's look, a new comment, a changed screen (an admin may
  still tell Claude what to do there). Done, nothing to do: a change that
  failed which a pull request of its own fixed ("Fixed by PR N, filmed
  again", for a day). Jobs, now and tonight: the filming
  run, or the next one at 20:10 UTC; videos a screen change slots for
  tonight's check; changes Claude writes, and pull requests that merge
  themselves when their checks pass; comments Claude reads; films waiting
  for YouTube's daily limit.
- **All videos**: in one app language (the list says how many of its videos
  wait on an admin), each video's states, its newest film and why it was
  made (a screen by its name, never its id in the app's flow), and a
  timeline. Each mark on the timeline is a small picture of what happened
  (a film, an upload, a comment, a suggestion, an answer, a change, a hold,
  a failure); the key above names the kinds on the page, pointing at a mark
  says what and when, and a click shows the change, the films before and
  after, the comment as written, the PR or the log. Ctrl and the scroll
  wheel, or a pinch, zooms it; narrow days show dots. A button under a
  video's name opens its cards in place. Paused languages are a line under
  the list. Under Language, the chosen language's switch says whether it is
  filmed each night: Pause filming, or Turn on filming, which asks once more
  ("Film N videos at 20:10 UTC?"). A paused language whose connected channel
  has no video has its own card under Waits for you, with the same switch
  (decision `docs/decisions/2026-11-21-filming-languages-switch-on-the-dashboard.md`).
- **Changes made**: the record of each change Claude made in the last 30
  days, with who said yes (Claude for a clear fix, an admin, or an admin's
  instruction), its state, its pull request, and its pictures before and,
  once the fix is filmed, after. A clear fix is seen nowhere else.

**One card for each problem** (docs/decisions/2026-12-16-one-card-and-one-issue-for-each-video-problem.md):
the same problem in other languages' films, or seen again on later nights,
an admin's instruction and the change it asked for, and a held film with the
suggestion about it are one card. A question about a video in every language
takes a held film in only when it is about that film: made or seen in it since,
or its change is on the way. An older one leaves the film its own card, which
waits for Claude's look. The card says what the video teaches, why
it was filmed again, what went wrong (with its pictures and where else it
was seen), what to do, and the fix with Proven or Not proven. Each problem
that waits on an admin has its own Linear issue, shown on the card; the
fix's pull request closes it, and a rejected problem closes it as canceled.

A held or failing film waits on Claude's next look first (Automatic); it
waits on an admin when a look after it made nothing for it, or what it made
was rejected. A change that failed, or whose pull request was closed, waits
on an admin, until a pull request of its own fixes it: the video fix run
finds a pull request merged into main after the failure that names the
suggestion (its first 8 characters) or changed a file Claude named as the
cause, and a film of the video newer than that merge (migration
`20261121233000_tutorial_fixed_elsewhere.sql`). Then the card says "Fixed by
PR N, filmed again" for a day and waits on nobody, and Changes made says "Fixed, filmed again",
with a link to that pull request (docs/decisions/2026-11-21-a-failed-video-change-learns-the-pull-request-that-fixed-it.md).

**The window of a video asks its question first**
(docs/decisions/2026-12-26-a-video-card-asks-its-question-first.md): when a card
waits on a person, it stands under the video's stages with its own answers, and
the box for anything else about the video is folded under it. A change that
failed has **Keep the video as it is**, which ends the problem and closes its
issue, and the box to tell Claude what to change. When that change merges, the
problem ends too (`answers`, migration `20261226234500_tutorial_stopped_ends.sql`).
When Claude's look named what a person must choose, the card says so and has
only those two answers.

To link a pull request to a change that failed, write "Fixes video
suggestion" and the suggestion's first 8 characters in its text.

**A reply to a comment** is posted by a person on YouTube, never from the
dashboard (decisions.md 186). Its card shows the comment and the reply
Claude suggests, in a box to change. Step 1 copies the reply and opens the
comment on YouTube; step 2 is **Done**, beside **No reply needed**. The
answer is kept on the comment (migration
`20261119171500_tutorial_reply_done.sql`), so the card leaves for every
admin; until then it waits, while the comment is kept (30 days).

It reads `diag.ops_tutorial_films()`, `ops_tutorial_feedback()` and
`ops_tutorials()`, each language's `status-<language>.json` from the
release, the filming run, and `tutorials.yml` on GitHub. A list built
without one of them says which.
