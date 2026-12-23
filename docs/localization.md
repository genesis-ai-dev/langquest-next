# Localization

Kind: reference

The app's own words are in the person's language (LAN-42, decisions.md 81).
English is the source. Library documents (templates, flows, reference
material, study guides) are the organization's content and are shown as
written (decision 36); so are names people typed and anything stored in the
event log.

## How a word reaches the screen

- `apps/mobile/src/i18n/en.json` holds every word, nested by area
  (`account.signOut.title`). The other catalogs beside it (`es.json`,
  `ar.json`, ...) hold the same keys. Three parts keep their words apart,
  in catalogs of the same shape: the disguise (`src/disguise/i18n`), Share
  nearby (`src/nearby/i18n`) and backups (`src/backup/i18n`). The web loads the last
  two only with the screens that show them, and of backups' English only what a
  browser shows (`src/backup/webWords.json`, a copy the test below holds alike).
- Code says `t('account.signOut.title')`, with `t` from `src/i18n`. Keys are
  typed from `en.json`, so a wrong key fails `npm run typecheck`.
- `apps/mobile/test/i18n.test.ts` (part of `npm test`) fails when:
  - a word is written straight into the code where a person would see it
    (text in JSX, a string in a shown prop such as `label` or `title`, or a
    string anywhere that reads like prose: two words, or one capitalised
    word); `npx tsx apps/mobile/test/uiText.ts` lists them;
  - `t()` runs at module scope, before the language is known;
  - a key is used but not in `en.json`, or in `en.json` but used nowhere;
  - a catalog lacks a key, has one English does not, has the wrong plural
    forms for its language, or drops a placeholder or tag.

## Writing words

- **Whole sentences, with placeholders.** `t('passage.recordedBy', { name })`
  with `"Recorded by {{name}}"`, never `'Recorded by ' + name`: each language
  puts the name where it belongs. Name placeholders for what they hold.
- **Counts.** `t('map.passages', { count })` with `passages_one` and
  `passages_other` in English; `{{count, number}}` formats the number for the
  language. Other languages have the forms their language needs (Arabic six,
  Chinese one); the test knows which. Never build plurals by hand (`${n}
  passage${n === 1 ? '' : 's'}`).
- **Dates, numbers, sizes** go through `src/i18n/format.ts` (`formatNumber`,
  `formatDay`, `formatAgo`, `formatClock`, `formatBytes`, ...), never
  `toLocaleString('en-US')` or month tables.
- **Bold or linked words inside a sentence** use `Trans` from `src/i18n`:
  `"Tap <b>Start</b> to begin"` with
  `<Trans i18nKey="work.tapStart" components={{ b: <Text style={bold} /> }} />`.
- **Never at module scope.** A table of labels is a function (or a `switch`)
  so it is read in the language showing.
- **Help counts.** `accessibilityLabel` and help mode's details are words
  too.
- **Short and plain.** The words are read by people new to phones and then
  translated; shorter English translates better.

## What is not translated

Mark a string that a person never reads with an `i18n-ignore` comment on its
line or the line above, saying why:

- ids, storage keys, log labels (the first argument of `noteExpected`,
  `reportError`, `failureMessage`), test ids;
- words written into the event log or sent to the server: translate them
  where they are shown, not where they are stored;
- a language's name in its own script (the language picker).

Developer-only files may skip the check with `i18n-ignore-file` and a reason
in their first lines (`DevMenu.tsx`, `dev.ts`, and the Bible text samples).

## Words from core and the server

`packages/core` stays pure, and where it decides something a person reads
it answers with a key, not English: a passage's one-line state
(`passageSummary` returns which line it is and the ids it names) and a
command's refusal (`CommandError.code`; its English message is for logs, the
admin API and tests). `src/i18n/coreText.ts` says them in the language
showing, with review states, the shipped kinds of review (unless an
organization renamed them), licenses and the books of the Bible; it never
matches core's English. A refusal whose code has no words in the catalog yet
shows core's English. A server message (a Supabase error) is shown through a
key for its code, or a general message.

## Right to left

Arabic lays the app out right to left. On a phone the app restarts once to
change direction (`src/i18n/start.ts`); React Native mirrors rows and swaps
left and right. Icons that point along the line (chevrons, arrows, send,
undo) mirror in `Ico`; media controls do not. New styles use `start`/`end`
(`marginStart`, `paddingEnd`) rather than `left`/`right`, so the web mirrors
too.

## Languages

`src/i18n/languages.ts` lists them, each with its own name, direction and
who approved it for release. The app follows the phone's language into any
approved catalog, and Me → Language (and the globe on the sign-in screen)
offers every language. The first fourteen, and Tagalog (LAN-223), are
machine translations approved as they are (decision 81): corrections come
from the teams using them. A language not yet approved is a draft: it can be
picked by hand and says so, and the phone's language never switches to it.

Tagalog's code is `tl`, but phones and browsers call it Filipino (`fil`):
its `locale` is `fil` (dates, numbers, plurals, the iOS folder), Android's
folder is `values-tl`, and the library's code is `tgl`. `catalogFor` takes
`fil`, `fil-PH` and `tl-PH`.

To add a language: add it to `packages/core/src/uiLanguages.ts`, add
`<code>.json` with every key, add its line to `catalogs.ts` and its plural
rule to `plurals.ts`, add it to `supportedLocales` for `expo-localization` in
`app.json` and to `scripts/native-locales.mjs`, then run that script (a new
build). The test says what is missing. The same language also wants its
invite email (`apps/invite-email/src/i18n/`), its alert
(`server/pushWords.ts`, which does not compile without it), the Worker's pages
(`apps/web/worker/i18n/`), Bible book names and library labels
(`library/names/`, `library/labels/`, `npm run library:seed`), and its
YouTube words and playlists (`server/youtube.ts`, `server/youtubePlaylists.ts`,
`e2e/tutorials/trailer/words.json`). Its channel goes in `CHANNELS` only once
it exists on YouTube: until then no video description links to it.

To correct a translation, change its catalog; the test checks the keys,
placeholders and plural forms. To release a draft, put who approved it and
the date in its `approved` field.

## Emails, alerts and the Worker's own pages

- Emails (`apps/invite-email/src/i18n/`) go in the sender's app language: the
  phone sends `locale` with an invite, `send-invite` passes it on, and the
  Worker writes the invite in that catalog (English when it has none). The
  Forgot password email (`passwordResetContent`) goes in the language the
  app showed when it was asked for (decisions.md 200).
- A phone's alert (`server/pushWords.ts`, one line for each language) goes in
  the language the app shows on that phone, which the app tells the server
  while notifications are on (`tellPushLanguage`,
  [2026-12-23-an-alert-comes-in-the-language-the-app-shows](decisions/2026-12-23-an-alert-comes-in-the-language-the-app-shows.md)).
  It calls the Inbox what that language's catalog does. After a change to it,
  `npm run build:edge`.
- The shared review link page (`/r/<code>`), the connect page
  (`/connect`) and the tutorial videos page (`/videos`) are written by the
  web Worker (`apps/web/worker/i18n/`). They
  follow `?lang=`, then the browser's languages (approved catalogs only),
  then English, and offer every language in a picker at the top.
- `apps/web/test/pages.test.ts` and `apps/invite-email/test/message.test.ts`
  hold these catalogs to English's keys and check the pages write no English
  of their own.

## Help audio

Help mode's tooltip shows a part's name and explanation, and its play button
says them. Where a line has been recorded in the app's language the button
plays the recording; otherwise a browser reads the words aloud, and a phone
shows no play button.

- A recording is named by the first 16 hex digits of SHA-256 over
  `<language>\n<words>`, so changing the words retires it.
- `npm run help-audio -- lines <lang>` writes the sheet of lines to record,
  each with its file name.
- `npm run help-audio -- upload <lang> <folder>` puts
  the recordings in the blobs bucket under `help-audio/<lang>/` and rewrites
  that language's list; the Worker serves them at `/api/help-audio`.
- Phones keep every recorded line of their language once online, so help
  speaks offline too.
