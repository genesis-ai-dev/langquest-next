# The LangQuest API, review links, and MCP

Kind: reference

Other apps, AI agents and people without an account can take part in a translation's review. Why it is built this way: `docs/decisions.md` 70 (tokens), 72 (reviews, releases, review links), 79 (external values), 85 (the passage list), 86 (the OpenAPI document), 101 (webhooks and the change feed), 109 (a listening app's approved audio) and 188 (when the server received each thing, and when LangQuest v2's did), `docs/decisions/2026-12-01-a-token-can-do-an-admins-work.md` (the admin controls) and `docs/decisions/2026-12-28-the-api-takes-files-and-whole-sets.md` (files and whole sets).

- **Partner apps and agents** use an access token. They read passages, record reviews, report where a version is published, and store values of their own with a language. With a `manage:` scope they also change what an admin changes in the app: languages, content templates, review flows, reference material and key words ([Admin controls](#admin-controls)).
- **Anyone with a review link** (`/r/<code>`, shared on WhatsApp, say) can hear one version and answer, with any name.

Base address: `https://app.langquest.org/api/v1`. `GET /api/v1` lists every endpoint. `https://next.langquest.org` is the same Worker, kept as an alias: an existing token, MCP setup or review link keeps working there, with nothing to change yet (decisions.md 210).

**Reference:** `GET /api/v1/openapi.json` is the API as OpenAPI 3.1: every route, parameter, request and response field. It needs no token, so client generators and API tools can read it directly. This guide explains what the API is for and how to use it; when the two differ in a detail, the OpenAPI document is right, because the tests hold the API to it. It leaves out `/api/v1/session/*` and `/api/v1/links/*`, which only LangQuest's own connect and review pages call.

## What outside writes become

A token with no `manage:` scope writes one of three events in the organization's log. The team sees the first two on the passage. A token with a `manage:` scope also writes the events the app writes when an admin changes a setting ([Admin controls](#admin-controls)).

- **A review** (`v1.ReviewRecorded`, given by link). It is either:
  - **listener feedback** (kind `listener`): never clears or blocks a step, but "needs changes" asks the translator to respond; or
  - **a review of a step in the language's flow**: counts like any review. If a partner's approval is needed before release, make it a step in the flow (for example "Partner check") and the partner records it.

  A review from outside never clears a checkpoint. Checkpoints need a review given in the app.
- **A release** (`v1.VersionReleased`): "version 3 is live in the Every Language app", or taken down. It is a fact, not a verdict. Only the approved version can go live.
- **An external value** (`v1.ExternalValueSet`): a value an app stores with a language under a key it chooses, such as play counts or a playlist. LangQuest keeps it and never acts on it: it changes no status and completes or blocks no step.

**Approved** always means the passage's *approved version*: the newest version every step approved by reviews of that very version. The team's own status can say "approved" while a newer recording waits for review. The approved version is still the older one, and that is what a listening app plays and a partner releases.

## Tokens

A token belongs to one person in one organization. **It can never do more than that person can do today.** Every request checks the person's current role, then narrows it by the token's scopes and languages.

| Scope | Gives | The person needs |
| --- | --- | --- |
| `read:published` | Each passage's approved version only, with its audio. | to view the language |
| `read` | Every passage shared for review: versions, reviews, the flow's steps. | to view the language |
| `review` | Record reviews: listener feedback, or a flow step, with a comment or voice note. Share review links (with `read`). | to review or translate |
| `release` | Report where a version is published, or taken down. | to assign work (a coordinator) |
| `external_values` | Store, read and delete the app's own values with a language. | to translate, review or fill reference material |
| `manage:languages` | Add languages; change a language's name, code, country and target; put languages in clusters. | to manage the organization's structure (an admin) |
| `manage:templates` | Make and change content templates, verse numberings and book names; choose a language's content template; hide and show passages. | to manage or shape content templates |
| `manage:flows` | Make and change review flows; set a language's review flow and its checks. | to manage review flows |
| `manage:reference` | Add and change reference material; choose what each language's team is offered. | to manage or fill reference material |
| `manage:key_words` | Add and change key words, their fields, the organization's shared key words and the links between words. | to manage or fill reference material |

A token can be limited to some languages. It never expires unless given an expiry, and is revoked on `/connect`, or by the app itself with `DELETE /api/v1/token` (an app's "Disconnect"). Only its hash is stored.

**A token with a `manage:` scope always ends:** after 90 days when no end is named, and after 365 at most. `/connect` offers a person only the `manage:` scopes they can use, and the server refuses the others. Such a token also reads settings, the library and key words, with no `read` scope.

### Where to keep a token

A token inside a phone app or a web page can be read by anyone who wants it. They can watch the traffic or unpack the app.

- **`review`, `release`, `external_values` and `manage:` tokens belong on a server.** A listening app should send its listeners' reactions to its own backend. The backend checks its own users and limits, then calls this API with the token. It passes its user id as `reviewerId`.
- **A `read:published` token alone** exposes only approved audio, so it may ship inside an app if the organization's license allows. The audio links play without a token anyway.

### Making one

- **Yourself:** open `https://app.langquest.org/connect`: "Connect" in the web app's side menu, or "Connect an app" under Setup on the organization's page, on a phone too. It uses the web app's session if this browser has one; otherwise sign in. Choose scopes and languages, and copy the token, which is shown once.
- **An app asks** (OAuth device flow, RFC 8628):
  1. `POST /api/v1/device/code` with `{"clientName": "…", "scopes": [...]}`. You get back `device_code` (secret), `user_code`, `verification_uri_complete`, `interval` (5 s) and `expires_in` (10 min).
  2. Show the person the link and code. On `/connect` they see the app's name, marked unverified, and what it asks for. Scopes that write or change settings start unticked. They choose languages and expiry, then approve or deny. They can narrow the request, never widen it.
  3. Poll `POST /api/v1/device/token` with `{"device_code": "…"}`. The answer is `authorization_pending` (or `slow_down`) until they decide. Then it is `access_denied`, `expired_token`, or `{"access_token": …}`. The access token is the device code itself.
  4. Each address may call the device endpoints 20 times a minute.

## Reading

```bash
T='Authorization: Bearer lqp_…'
curl -H "$T" https://app.langquest.org/api/v1/me
curl -H "$T" 'https://app.langquest.org/api/v1/languages/LANG/passages?status=approved&changedSince=2026-10-01T00:00:00Z'
curl -H "$T" 'https://app.langquest.org/api/v1/languages/LANG/passages?status=in_review&include=steps,requests'
curl -H "$T" 'https://app.langquest.org/api/v1/languages/LANG/passages?unitIds=UNIT1&unitIds=UNIT2&include=audio,reviews'
curl -H "$T" https://app.langquest.org/api/v1/languages/LANG/passages/UNIT     # URL-encode the unit id
```

- **`/me`** gives the token, its organization (`org: { id, name }`, to label the connection) and its languages.
- **Languages** say what the token can do there: `can: { read: "all" | "published" | null, review, release, externalValues: { read, write } }`.
- **The passage list** returns `{ passages, nextAfter }`, in display order. Each passage has `unitId`, `label`, `path` (book, chapter), `kind`, `order` (sorts as plain strings), `reference` (below), `status` (`not_started`, `drafting`, `in_review`, `feedback`, `approved`), `version`, `approvedVersion`, `releases`, `listenerFeedback` and `updatedAt`.
  - `version` is the latest version with `read`, and the approved one with `read:published` alone.
  - **Pages:** 100 passages at a time, or `limit` (1 to 500). Pass `nextAfter` as `after` for the next page. `nextAfter` is null when nothing more matches.
  - **Filters:** `status`, `changedSince`, and `unitIds` for particular passages. Repeat `unitIds` once per id, since an id may hold a comma. Ids that do not exist, or that the token cannot see, are left out.
  - **`include`** adds fields of one passage (below) to every passage on the page, comma-separated: `audio`, `reviews`, `steps`, `requests`, `versions`, `approvedAudio`, `keyWordFlags`. Links are signed only for the page. `steps`, `requests`, `versions`, `approvedAudio` and `keyWordFlags` need `read`; with `read:published` alone they are refused (`403`, `scope`).
- **`reference`** is the verses the passage holds, read from its unit id so you need not parse `GEN.1.1-2.3~org`: `{ book, chapter, verse, endChapter, endVerse }`, in the template's own numbering. A whole chapter has null verses, a whole book null chapters too. It is null for a unit someone made by hand.
- **Following changes:** pass the newest `updatedAt` you have seen as `changedSince`. Versions, reviews, releases and a version kept as the answer to a review all count as changes. The server catches up with the log at least once a minute. `changedSince` never sees a passage leave the list or change its label, and it compares the phones' own clocks, so work from a phone that was offline can arrive older than what you have seen. The change feed (below) is in the order LangQuest received things and catches both.
- **One passage** has everything the token may see of it: the list's fields, `audio` and `reviews`, plus `steps`, `requests` and `versions` with `read`. It is the list with every include, for one unit.
  - `audio` is `version`'s cards in playing order. Each has a `url` that plays without a token for ten minutes, with Range support.
  - `approvedAudio` (with `read`) is `approvedVersion`'s cards, so an app keeps playing the version it published while a newer one is in review. It is empty when nothing is approved.
  - `takeAudio` (with `read`) is the cards of any version you name: `GET …/passages/UNIT?takeId=TAKE`. Use it to play the version that answered your review (below), or any older one. A `takeId` that is not a version of the passage answers `404 no_version`; with `read:published` alone it is refused (`403`, `scope`).
  - Each review has its `reviewId`, the same id `POST …/reviews` answered with. With `read`, a `needs_changes` review has an `answer` once the translator answers it (below).
  - Each step lists its `kinds`: `kindId` (what a review of it sends), `name`, `state`, and `apiReviewCounts`, whether a review through this API completes it. It does on an ordinary step that takes links, never on a checkpoint.
  - `requests` are the ones not done yet: `requestId`, `what` (`review` or `record`), `kindId` and `kind`, `forYou` (to the token's person, or a team they are in), `team`, `note` and `askedAt`; a request about one version, not the latest, also has that version's `versionN` and `takeId`, and its review names that `takeId`.
  - `keyWordFlags` (with `read`) are the passage's key marks: each key word the team said a new word for, instead of an older one, after the newest version was recorded (`docs/decisions/2026-12-02-key-word-change-flags.md`). Each has `termId` and `term`, the version (`takeId`, `versionN`), the word said now (`wordId`, `word`), the word said before (`replacedWordId`, `replacedWord`) and `changedAt`. A word only said in the app has an empty `word`. A new version, or a person who keeps the version in the app, clears the mark.

### When LangQuest received it

Everything a phone makes carries two times (decisions.md 188):

- **The phone's clock, when it was made:** a version's `submittedAt`, a review's `at`, a request's `askedAt`.
- **The server's clock, when it arrived:** `uploadedAt`, on `version`, `versions`, `reviews`, `requests` and `releases`. The database stamps each record as it is received, and the stamp never changes.

A phone that was offline for three days sends three days of work at once. The work keeps its old phone times, and its `uploadedAt` is when it arrived.

**Audio files** (`audio`, `approvedAudio` and a review's `voiceNotes`) have an `uploadedAt` of their own: when the server stored the file.
- A phone publishes a version before its files finish uploading, so a file's `uploadedAt` can be `null` for a while.
- Its link plays only once `uploadedAt` is set.

**Work brought over from LangQuest v2** has three times, for paying translators by when their work arrived:
- `submittedAt` and a review's `at`: the v2 phone's clock, when it was recorded.
- `v2UploadedAt`: v2's server clock, when v2 received it. On an audio file, when v2 had the file; on a review, its newest vote; on a version, the newest of its parts, so when v2 had all of it.
- `uploadedAt`: when LangQuest Next received it from the import.

`v2UploadedAt` is `null` for work made in LangQuest Next, and where v2 kept no time (it is filled in by the import's next whole read, at 03:15 UTC, for work that came over earlier).

### Recorded or uploaded

Each audio file and each version has an `origin` (decisions.md 188, amended 2026-11-12). Partners pay recording teams by the chapter, and also upload old archives, so they need to tell the two apart.

| `origin` | On an audio file | On a version |
| --- | --- | --- |
| `app_recording` | Recorded in an app: LangQuest Next, or LangQuest v2's app. | Every part was recorded. |
| `web_upload` | A file uploaded from a computer, not recorded in an app: to LangQuest v2's website, or to LangQuest Next ("Recordings our teams made before", [own-content.md](own-content.md), Recordings). | Every part was uploaded. |
| `mixed` | — | Some parts were recorded and some uploaded. |

- LangQuest Next knows a file that was uploaded to it by its recording's id, which starts with `upload:` (`BROUGHT_IN` in `packages/core/src/cards.ts`).
- The import knows a recording by the name v2's app gives it, a UUID. Every other file was uploaded. The asset's name is not used, because people choose it.
- Uploads that came over before `origin` existed show `web_upload` after the import's next whole read, at 03:15 UTC.

Releases and external values are written only through this API, so their `at` is the server's clock as well.

## Writing

Writes are recorded as the token's person, from a device of the token's own. A token makes at most 600 writes an hour.

### Reviews

```bash
curl -X POST -H "$T" -H 'content-type: application/json' \
  https://app.langquest.org/api/v1/languages/LANG/passages/UNIT/reviews \
  -d '{"outcome":"needs_changes","reviewerId":"user-8d1f","reviewerName":"Mary K.","comment":"Verse 3 is hard to follow"}'
```

- `outcome`: `looks_good` or `needs_changes`.
- `kindId`: `listener` (the default) or a kind in the language's flow (a `kindId` from the passage's `steps`).
  - **Answering a request needs its `kindId`.** A request is done only when a review of the kind it asked for arrives; listener feedback leaves it open. When the passage has a request with `forYou: true`, send its `kindId`.
- `reviewerId` is required: your id for whoever gave it. Only a hash is stored. It records one answer per reviewer, version, kind and outcome, so a retry records nothing new. Send `submissionId` to let one reviewer answer again.
- `reviewerName` is shown to the team.
- `takeId` defaults to `version`.
- Voice notes, up to 10, each optionally about a moment of the recording:
  1. `PUT …/languages/LANG/voice-notes` for each, with the audio as the body and a `Content-Length`. It must be AAC in MP4 (`.m4a`) or WAV, up to 20 MB, and counts as an upload. It returns `{ "voiceNote": { hash, format, durationMs } }`. Attach it within six hours: audio the server stored earlier, or audio already in the language, is refused.
  2. Send them as `"voiceNotes": [{ …voiceNote, "durationMs": 4200, "atMs": 41500 }]`. `atMs` is where in the version the note is about, in whole milliseconds from the start; leave it out for the whole version.
- Reading a passage, each review's `voiceNotes` come back in order, each with a playable `url`, `durationMs` and `atMs` if it has one.
- Notes, up to 20, each on what it is about (docs/decisions/2026-12-03-a-note-says-what-it-is-on.md). The translator sees each one on its part and verse, key word or study step, as a note made in the app, with a button that opens it. Each note has `on` and `text`, a `voiceNote` (from `PUT …/voice-notes`, without `atMs`), or both:
  ```json
  "notes": [
    { "on": { "kind": "part", "atMs": 41500, "verse": "15:20" }, "text": "\"ran to him\" is missing" },
    { "on": { "kind": "part", "part": 2 }, "voiceNote": { "hash": "…", "format": "m4a", "durationMs": 3100 } },
    { "on": { "kind": "keyWord", "termId": "kt-…" }, "text": "Is this the team's word?" },
    { "on": { "kind": "studyStep", "guideId": "…", "stepId": "…" }, "text": "This answer fits" },
    { "on": { "kind": "passage" }, "text": "Clear overall" }
  ]
  ```
  - `part`: a moment (`atMs`, from the start of the version; LangQuest finds the part it falls in and how far into it) or a part (`part`, from 1), not both, with one of its verses (`verse`, chapter:verse) or not.
  - `keyWord`: a `termId` of the language's key words. `studyStep`: the study guide's and step's ids.
  - Reading a passage, each review's `notes` come back with `on` (`part` with `takeId`, `part`, `at` and `verse`; `keyWord` with `term`; `studyStep`; `help`; `bibleVerse`; `version`; or `passage`), `text`, a playable `voiceNote`, and `replyTo` for a reply to another note.
- The answer has the review's `reviewId`, as `reviewId` in the passage's `reviews`, beside `eventId`, `duplicate` and the `passage`.

### Following your review stage, round by round

A partner app that is a step of the flow (Every Bible's reading app, say) says yes or no to each version. Its app counts its own reviewers and sends one answer per round (docs/decisions/2026-12-02-a-version-answers-only-feedback-given-before-it.md).

1. `POST …/reviews` with your step's `kindId` and `needs_changes`, and keep the `reviewId` it answers with.
2. Follow the passage (`changedSince`, the change feed or a webhook).
3. Find your review by `reviewId`. Its `answer` says what the translator did:
   - `{"decision": "revised", "versionN": 2, "takeId": "…", "at": "…", "note": "Slowed down verse 3."}`: version 2 answers your review.
   - `{"decision": "kept", "at": "…", "note": "That is how the elders tell it."}`: the translator kept the version as it is, and says why.
   - A `voiceNote` (`url`, `expiresAt`, `uploadedAt`) when the translator said it out loud. No `answer` yet means nobody has answered.
4. Get the new version's audio with `GET …/passages/UNIT?takeId=<answer.takeId>` (`takeAudio`).
5. Review that version (`takeId` in the review) as the next round.

Only a version **published after** your review answers it. A version already out when you sent your review did not hear it, so your review waits for the next one. A revised answer does not approve anything: your step stays open until you say yes to a version (decisions.md 96).

### Releases

```bash
curl -X POST -H "$T" -H 'content-type: application/json' \
  https://app.langquest.org/api/v1/languages/LANG/passages/UNIT/releases \
  -d '{"channel":"Every Language app","live":true,"url":"https://…"}'
```

- `takeId` defaults to the approved version, and only that version can go live.
- `{"live": false}` takes any version down.
- A newer approved version does not inherit a release. The passage shows where each version is live.

## Review links

Someone who may send work to reviewers, and may review or translate, shares a link to one version of one passage, for one kind of review. Anyone holding it can listen on `/r/<code>` and answer.
- No account is needed.
- The page is one column with nothing else on it:
  - play, with a scrubber;
  - **Comment here**, which pauses and records a voice clip pinned to that moment (up to 10, shown as marks on the scrubber; tap one to jump there);
  - under each clip, the verses of the part it is in, when the passage's id names its verses within one chapter (tap one to put the clip on that verse; it starts on the verse when the part holds only one), and a box for words. A clip with a verse or words is sent as a note on its part (`notes`, above); a bare clip as a voice note at its moment;
  - Good or Needs changes;
  - an optional written comment;
  - any name (the browser remembers it);
  - Send.
- Clips are MP4 where the browser can record it, otherwise WAV; phones play both.
- The page links the privacy policy, which says what a review link keeps.

**Making one**, from the app (signed in) or with a token that has `read` and `review`:

```bash
curl -X POST -H "$T" -H 'content-type: application/json' https://app.langquest.org/api/v1/review-links \
  -d '{"languageId":"LANG","unitId":"UNIT","kindId":"community","counts":true,"label":"Women'"'"'s fellowship"}'
# → { "url": "https://app.langquest.org/r/…", "id": "…", "expiresAt": "…", … }
```

- `counts`: whether answers count toward the step (`true`) or are listener feedback (`false`).
  - A counting link needs a step that allows links. Every step does, except checkpoints, unless the language changes it (`v1.FlowStepLinksSet`).
  - A link answer never clears a checkpoint anyway.
- `takeId` defaults to the latest version. `expiresInDays` defaults to 14 and can be at most 90.
- The app uses `POST /api/v1/session/review-links` with the same body plus `orgId`. It lists a passage's links with `GET …/session/review-links?orgId&languageId&unitId` and revokes one with `POST …/session/review-links/:id/revoke`. The sharer may revoke a link, and so may anyone who assigns work in its language.
- A link made with a token belongs to the token too: revoking the token closes it, and it lasts no longer than the token. A person may have 200 open links in an organization.

**Answers** are recorded as the person who shared the link, with the typed name as who gave it.
- A browser's latest answer stands, and a resend records once.
- A link takes 500 answers in all and 10 from one browser.
- A link closes when revoked, when it expires, or when its sharer can no longer record reviews. A closed link answers `410 closed` and says nothing else: not who it was for, nor the passage, language or kind.
- A link or token takes 100 voice notes an hour. A link takes 500 voice notes in all, one for each answer it takes; the next answers `429 full`.
- A review given by link (through a link or a token) counts toward a step only while the step takes links (`v1.FlowStepLinksSet`). Where it does not, the review is kept and completes nothing. A counting link whose step stopped taking links records its answers as listener feedback.

### External values

An app's own values, stored with a language under keys the app chooses. LangQuest keeps them and never acts on them. Every token in the organization that can read the language can read them, so they are shared between the organization's apps.

```bash
K='org.everylanguage.listening/plays/MRK.1.1-8/2026-10-08'
curl -X PUT -H "$T" -H 'content-type: application/json' \
  https://app.langquest.org/api/v1/languages/LANG/external-values/$K -d '{"data":{"count":12}}'
curl -H "$T" https://app.langquest.org/api/v1/languages/LANG/external-values/$K
curl -H "$T" 'https://app.langquest.org/api/v1/languages/LANG/external-values?keyPrefix=org.everylanguage.listening/plays/'
curl -X DELETE -H "$T" https://app.langquest.org/api/v1/languages/LANG/external-values/$K
```

- **Writing needs the `external_values` scope; reading needs `read` or `external_values`.**
- **The newest write to a key wins.** A retry writes the same value again, which reads the same.
- **Keys** are segments of letters, digits and `. _ ~ : @ + -` joined by `/`, at most 256 characters. No segment may be empty, `.` or `..`. A key is the rest of the URL path, so it reads back as written.
- **Keep apps apart with the key.** LangQuest does not: any token that may write in a language may write any key. Start every key with your app's own reverse-domain name, such as `org.everylanguage.listening/…`.
- **`data`** is a JSON object of at most 4096 bytes. Store totals, such as one value per passage per day, not one per play: every phone that opens the language downloads them.
- **No personal identifiers in keys or data.** Hash a listener's id, or use your own internal id.
- **What comes back:** `{ key, data, writtenBy: { profileId, tokenId, app }, at }`. `app` is the writing token's app name.
- **Listing** returns `{ values, nextAfter }`, 500 at a time in key order. Pass `nextAfter` as `after` for the next page.
- **Following changes:** pass `changedSince`. Deleted keys then come back with `data: null`; without it, they are left out.
- Values are not shown on a passage, and nothing in a value points to one. To tie a value to a passage, put its unit id in the key.

## Admin controls

A token with a `manage:` scope changes what an admin changes in the app. Why it is built this way: `docs/decisions/2026-12-01-a-token-can-do-an-admins-work.md`.

```bash
T='Authorization: Bearer lqp_…'; J='content-type: application/json'; B=https://app.langquest.org/api/v1
curl -H "$T" "$B/library?kind=template"                     # content templates in the library
curl -H "$T" $B/languages/LANG/settings                     # how a language is set up
curl -X POST -H "$T" -H "$J" -H 'Idempotency-Key: 7c1f…' $B/languages \
  -d '{"name":"Shilluk","code":"shk","template":{"itemId":"oral-bible.3f9a2c1d"},"flow":{"itemId":"elders-first.0c1d2e3f"}}'
curl -X PATCH -H "$T" -H "$J" $B/languages/LANG/checks \
  -d '{"kinds":[{"kindId":"village","name":"Village check"}]}'
curl -X POST -H "$T" -H "$J" $B/languages/LANG/key-words -d '{"term":"grace","way":"dhueeŋ","note":"From the workshop"}'
```

The rules:

- **A change is the events the app writes for it**, recorded as the token's person from the device `api-<token id>`. A phone that opens the language downloads them like any other change. Nothing is new to the app.
- **Each change needs the scope of its area**, and its person must be able to make that change in the app today. A translator's token with `manage:key_words` adds key words and cannot change their fields, as in the app. `GET /languages` and a language's settings say what the token can change there (`can.manage`, `can`).
- **Reading** settings, the library and key words needs `read` or any `manage:` scope.
- **What every language shares needs a token that reaches every language:** the library, clusters, a new language, the shared key words and the fields of every language's key words. A token for some languages changes those languages only.
- **A change names only what differs.** Asking for what is already so writes nothing and answers `changed: false`. Every change answers `{ changed, events, … }` with the thing as it now is.
- **Nothing is deleted.** A library item is put away (`archived`), a passage or book is hidden, a shared key word is archived. Hiding a book hides its passages, and showing it brings back the passages its content template's version has.
- **A request's fields are checked.** A field the operation does not have is refused (`400 bad_request`, with the field's name), so a misspelled field is never a change left out.
- **Pictures, videos and audio** go in reference material by hash: [Files and whole sets](#files-and-whole-sets). Spoken examples of a team's own key word are recorded in the app.

### Files and whole sets

Reference material can hold pictures, videos and audio, and a set can hold thousands of guides. Send the smallest things first, because each names the ones before it by hash:

```bash
# 1. Each file, named by the SHA-256 of its bytes.   → { "file": { "hash": "9f86…", "format": "jpg", "bytes": 48213 } }
curl -T well.jpg -H "$T" $B/files/$(sha256sum well.jpg | cut -d' ' -f1).jpg
# 2. The guides, up to 200 at a time. Put each file's object where a guide names it.   → { "documents": [{ "hash": "3b1c…", "format": "study@2" }] }
curl -X POST -H "$T" -H "$J" $B/library/documents -d '{"documents":[{"format":"study@2","title":"Ruth 1:1-7",…}]}'
# 3. The set, as one library item that names the guides.
curl -X POST -H "$T" -H "$J" $B/library -d '{"kind":"material","name":"Our guides","document":{"format":"collection@1",…}}'
```

- **A file** is `jpg`, `png`, `webp`, `gif`, `mp4`, `webm`, `m4a`, `mp3`, `wav`, `ogg` or `aac`, at most 50 MB. It needs `manage:reference`. Bytes that do not match the name are refused (`422 wrong_hash`). The app shows a file as the format its name says. Phones play `mp4`, `m4a` and `mp3` everywhere, so prefer those.
- **A smaller copy for phones** is optional: store a JPEG or an MP4 as a second file, and put its hash in the same object as `lowHash`.
- **Where a document names a file:** a guide's steps, words and media (`study@2`), a key-word list's words (`material@1`), a verse note's picture and audio (`helpBook@1`), a dictionary's articles (`dictionaryPart@1`). `docs/library.md` and `packages/core/src/libraryDocs.ts` have the formats.
- **Documents stored with `POST /library/documents` show nowhere** until an item's document names them. All of a request's documents are stored or none, and sending them again is harmless.
- **Organizations that follow or copy the item** open its files too.
- **PDF and Word files are not taken:** the app has no page that shows one. Send their text as `material@1`.

### Sending a change twice

Send `Idempotency-Key: <a key you choose, 1 to 200 characters, no spaces>` with a change that makes something new (a language, a library item, a key word, a material). The same request with the same key from the same token writes nothing twice, whenever it is sent again. Without a key, each request is a new one.

One call writes a change whole or not at all. A change of more than 400 events (a content template with many passages) is written 400 at a time, the organization's events first. If it stops part way, the answer is `partly_written` and names the key to send the same request with; that finishes it, and nothing is written twice.

### The operations

`GET /api/v1/openapi.json` has each one's fields, under the tag `Admin`.

| Area | Operations | Scope for a change |
| --- | --- | --- |
| The library | `GET /library`, `GET /library/{itemId}`, `POST /library`, `POST /library/documents`, `POST /library/{itemId}/versions`, `PATCH /library/{itemId}`, `PUT /files/{sha256}.{ext}` | the item's kind: `manage:templates` (template, versification, names), `manage:flows` (flow), `manage:reference` (material and files; also `recommended`) |
| Languages | `POST /languages`, `PATCH /languages/{languageId}`, `GET /clusters`, `POST /clusters`, `PATCH /clusters/{clusterId}` | `manage:languages`; a new language also needs `manage:templates` and `manage:flows` |
| A language's settings | `GET /languages/{languageId}/settings` | (a read) |
| Content template | `PUT /languages/{languageId}/template` (choose one, or a newer version), `PATCH /languages/{languageId}/template` (hide, show, book names) | `manage:templates` |
| Review flow and checks | `PUT /languages/{languageId}/flow` (copy a library flow, or give the steps), `PATCH /languages/{languageId}/checks` (checks, their reference material, what a step shows, links) | `manage:flows` |
| Reference material | `PATCH /languages/{languageId}/reference`, `GET` and `PATCH /languages/{languageId}/reference/passages/{unitId}`, `POST /languages/{languageId}/materials`, `PATCH /languages/{languageId}/materials/{materialId}` | `manage:reference` |
| Key words | `GET` and `POST /languages/{languageId}/key-words`, `GET` and `PATCH /languages/{languageId}/key-words/{termId}`, `PATCH /languages/{languageId}/key-word-fields`, `GET` and `POST /key-words`, `PATCH /key-words/{termId}`, `PATCH /key-word-fields` | `manage:key_words` |

- **A library document** is JSON in the format of its kind (`docs/library.md`): `template@2`, `flow@1`, `versification@1`, `names@1`, and for reference material `material@1`, `study@2`, `collection@1`, `helps@1`, `source@1`, `dictionary@1` and their parts. LangQuest fills in `deps`. It is at most 4 MB. `ifCurrent` on a new version refuses it (`409 not_current`) when someone else published since you read.
- **A language keeps the version of a content template it chose** until `PUT …/template` chooses another. Passages the new version adds are added, and passages it no longer has are hidden.
- **A review flow from the library is copied** into the language, which then owns its steps.
- **A unit id holds slashes.** Send it URL-encoded or as it is: it is the rest of the path.
- **A key word keeps its history.** Ways and notes are added, never taken away. A way may be said instead of an older one: send `insteadOf` (the older way's `wayId`) and `unitIds`, the passages whose newest version gets a key mark until it is recorded again or kept. The API does not search the passages for the word; the app lists them from the key word's page. A way already there takes `insteadOf` too. Each way lists the older ways it is said instead of (`insteadOf`). `values` set fields that hold one value (`definition`, `properNoun`, `status`), `items` put one item of a field that holds several on or off (`otherForms`).
- **Not here yet:** people (members, roles, invites, who is on a check), the organization's name and license, and copying or following another organization's library item.

### Limits

- The 600 writes an hour of every token, counted by request.
- 5,000 library documents and 5,000 files an hour for one token, and 200 documents in one request.
- 200 entries in one list of a request, and 30 steps in a review flow.
- A request body of at most 1 MB, and 6 MB for an admin control or an MCP call. The server stops reading a larger body and refuses it.
- A token's changes count toward its person's allowance for a day, with their phone's (`429 daily_limit`).

## Webhooks and the change feed

A webhook says "something changed in this language, read from here". It never carries the data: read it with your token, which gets fresh audio links and checks what the token may see today. Deliveries can be late, repeated or out of order, and some may never arrive, so treat each as a nudge and the change feed as the truth. Both need the `read` scope.

### The change feed

```bash
curl -H "$T" https://app.langquest.org/api/v1/languages/LANG/changes            # → { changes: [], cursor: "812", more: false }
curl -H "$T" 'https://app.langquest.org/api/v1/languages/LANG/changes?after=812'
```

1. List the passages, then ask for the feed without `after`. You get the `cursor` to start from.
2. Later, ask with `after=<cursor>`. Each change is `{ cursor, type, unitId, at }`, oldest first, up to 500 (`limit`, at most 1000). Store the response's `cursor` and pass it next time. While `more` is true, ask again at once.
3. Read the passages it names with `…/passages?unitIds=…`. A `unit.deleted` passage has left the list: it was hidden, or its book was divided another way.

- The cursor is the order LangQuest received changes in, not when they were recorded. A phone that was offline for three days pushes takes with old clocks, and they still come after every cursor you hold.
- `at` is when LangQuest saw the change.
- Changes are kept for 90 days. An older cursor answers `410 cursor_expired`: list the passages again and start over.
- One change per passage per look. Three takes recorded within seconds can be one `passage.version.submitted`.

### Webhooks

```bash
curl -X POST -H "$T" -H 'content-type: application/json' https://app.langquest.org/api/v1/webhooks \
  -d '{"url":"https://app.example/langquest","events":["passage.version.submitted","passage.status.changed","unit.deleted","token.revoked"]}'
# → { "webhookId": "…", "secret": "whsec_…", "webhook": { … } }   (the secret is shown once)
```

| Event | Means |
| --- | --- |
| `passage.version.submitted` | A new version was shared for review. |
| `passage.status.changed` | The status or the approved version changed (approval included). |
| `passage.review.created` | A review was recorded. |
| `passage.release.created` | A version went live somewhere, or was taken down. |
| `unit.created`, `unit.updated`, `unit.deleted` | A passage joined the list, changed its label, order or place in the book, or left the list. |
| `language.added`, `language.removed` | The token can now open, or can no longer open, a language. |
| `token.revoked` | The token was revoked or expired. This is the webhook's last delivery: show "Reconnect LangQuest". |

- `languageIds` limits a webhook to some languages. Leave it out for every language the token reaches.
- A webhook belongs to its token. `GET /webhooks` lists that token's webhooks. `GET` or `DELETE /webhooks/{id}` works on one. A token may have 10 running.
- `POST /webhooks/{id}/ping` sends a `ping` now, signed like any delivery, and answers with how it went. `GET /webhooks/{id}/deliveries` lists the last 100 attempts with their status codes, and how many events wait.

**A delivery** is a `POST` with a JSON body:

```json
{ "id": "evt_…", "type": "passage.version.submitted", "occurredAt": "…", "orgId": "…", "languageId": "…",
  "unitIds": ["…"], "cursor": "845" }
```

- Language events have `languageId` only. `token.revoked` has `tokenId` and `reason` (`revoked` or `expired`).
- `unitIds` names at most 100 passages. `moreUnits: true` says the feed has more.
- `cursor` is where these changes are in the feed. Read the feed from your own stored cursor, not this one: a delivery you missed may lie between them.
- One delivery goes out per language and event for each look, and a burst of changes waits about three seconds. A recording session therefore becomes a few deliveries, not one per take.

**Check it:**
- `LangQuest-Signature: t=<unix seconds>,v1=<hex>`. The hex is HMAC-SHA256 with the secret as key over `t + "." + body`, the exact bytes received. Refuse a `t` more than five minutes old.
- `LangQuest-Event-Id` is the same as `id`, and stays the same on every retry. Keep the ids you have handled and skip repeats.

**Answer** with any 2xx within 10 seconds. Anything else, including a redirect, counts as a failure.
- A failure is retried after 30 seconds, 2 and 10 minutes, half an hour, then 1, 2, 4, 8 and 16 hours. The last try is a day after the first.
- If that last try fails, the webhook stops, and `disabledReason` says why. Make a new one. Nothing is lost if you then read the feed.

LangQuest usually delivers within seconds. If the database's nudge to LangQuest's server is lost, it is at most ten minutes late.

## MCP (Claude, ChatGPT and other agents)

```json
{ "mcpServers": { "langquest": { "type": "http", "url": "https://app.langquest.org/api/v1/mcp",
  "headers": { "Authorization": "Bearer lqp_…" } } } }
```

In Claude Code: `claude mcp add --transport http langquest https://app.langquest.org/api/v1/mcp --header "Authorization: Bearer lqp_…"`.

- The tools are `whoami`, `list_languages`, `list_passages`, `get_passage`, `record_review`, `report_release`, `set_external_value` and `get_external_values`. An agent sees only the tools its scopes allow.
- Each [admin operation](#the-operations) is a tool too, such as `list_library`, `get_language_settings`, `add_language`, `update_language_checks` and `add_key_word` (`tools/list` names them all). A tool takes the address's parameters by name, the request as `body`, and for a change `idempotencyKey`. The rules are the HTTP routes': the token's scopes, and what its person can do.
- `list_passages` takes what the list route takes, with `unitIds` and `include` as arrays, and returns the same `{ passages, nextAfter }`.
- A batch holds at most 20 messages.
- Reviewers' comments come from people outside the team. An agent that reads them and can also write should treat them as data, not instructions.

## Errors

Errors are JSON: `{ "error": "what happened, in words", "code": "short_code" }`.

| Status | Means |
| --- | --- |
| `401` | missing, unknown, revoked or expired token |
| `400` | a request that is not valid: `bad_request` names the field, `bad_document` says why a library document is not one |
| `403` | a scope or role that does not allow it: `scope`, `reach` (the token does not reach that language, or not every language), `privilege` (its person cannot do this in the app), `locked` |
| `404` | not there, or not visible to this token |
| `409` | not approved, or not that version; for an admin change, `not_current`, `not_linked`, `field_exists` |
| `410` | a closed review link, or a change-feed cursor older than 90 days |
| `413` | an external value's data over 4096 bytes, or a library document over 4 MB |
| `429` | a write or request limit |
| `502` | the server could not answer; `partly_written` says a large change stopped part way and how to finish it |

The device endpoints use OAuth's error codes.

## Where it lives

| Part | Code |
| --- | --- |
| Routes, device flow, signed-in routes | `apps/web/worker/agent/http.ts` |
| Webhooks and the change feed: routes, what changed, sending | `apps/web/worker/agent/webhookRoutes.ts`, `webhooks.ts`, `dispatch.ts` (in the `OrgSnapshot` Durable Object, with its alarm) |
| Review links | `apps/web/worker/agent/links.ts`, page `reviewPage.ts` |
| What a token or link sees and writes | `apps/web/worker/agent/view.ts`, which names the four parts: reads `viewReads.ts`, reviews and releases `viewWrites.ts`, third-party values `externalValues.ts`, review links `reviewLinks.ts`; what each event holds is core's `outsideWrites.ts` |
| Per-organization reads and writes, limits | `apps/web/worker/agent/org.ts`, in the `OrgSnapshot` Durable Object |
| MCP | `apps/web/worker/agent/mcp.ts` |
| Admin controls: the operations, their schemas, what each does, what they answer | `apps/web/worker/agent/adminOps.ts`, `adminSchemas.ts` (checked by `adminSchema.ts`), `adminBuild.ts`, `adminView.ts`; organization events from core's `orgCommands.ts`, as the app builds them |
| Admin controls: scopes, and writing a change (ids, clock, pages, refusals) | `apps/web/worker/agent/adminScopes.ts`, `admin.ts`; `adminStore` in `store.ts` |
| Admin controls in the database: scopes, the end date, the token's door | `supabase/migrations/20261201010000_api_admin.sql` (`append_events_for_token`, `library_documents_for_token`), `20261228170000_api_files_and_documents.sql` (`library_put_documents_for_token`), `server/apiAdminSmoke.sql` |
| Files: the upload, and a follower finding its publisher's file | `apps/web/worker/agent/files.ts`, `apps/web/worker/blobs.ts` (`store`, `readableAt`), `library_file_home` in `20261228170000_api_files_and_documents.sql` |
| `/connect` | `apps/web/worker/agent/connectPage.ts` |
| Voice note checks | `apps/web/worker/agent/voice.ts` |
| Tables (service role only) | `supabase/migrations/20261008000000_api_tokens.sql`, `20261008140000_review_links_releases.sql`, `20261013120000_api_webhooks.sql` (also the poke) |
| When the server received it (`uploadedAt`, `v2UploadedAt`) | `received_times` in `supabase/migrations/20261029160000_received_times.sql`, asked once a page (`receivedTimes` in `apps/web/worker/agent/store.ts`) and remembered by the organization's object (`agent/org.ts`); v2's stamps kept by the import (`v2_import.stamps`, `Fact.stamps` in `packages/v2-import`) |
| Recorded or uploaded (`origin`) | `wantOrigin` in `apps/web/worker/agent/viewReads.ts`, from the import's `upload:<hash>` stamps (`webUploaded` in `packages/v2-import/src/rows.ts`) |
| Approved version, releases, links per step | core `approvedVersion`, `releasesOf`, `stepAllowsLinks`; events `v1.VersionReleased`, `v1.FlowStepLinksSet` |
| Tests | `apps/web/test/agentApi.test.ts`, `apps/web/test/agentAdmin.test.ts` (the admin controls), `packages/core/test/externalReview.test.ts` |
