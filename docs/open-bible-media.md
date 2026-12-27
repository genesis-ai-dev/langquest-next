# Open Bible Media releases

Kind: reference

Read [the current release](https://api.bibletranslation.org/v1/latest.json)
over HTTPS. Anyone can read these public files. Never send credentials,
organization names, language work or device identifiers.

## What a reader relies on

- The only moving entry point a reader needs is `GET /v1/latest.json`.
  It returns `{version: 1, root}`. Keep its ETag for `If-None-Match`.
  After a 304 or the same root hash, a reader with a complete copy stops.
- Every local object reference has `path`, `sha256` and `bytes`. Fetch
  `/objects/<sha256>.<extension>` from the same origin. Verify the decoded
  response length and SHA-256 before use. The digest covers the exact bytes,
  including JSON whitespace. Treat the ETag only as an HTTP validator.
- The JSON root has `version`, `credit`, `books`, `groups`, `images` and
  `packs.pocket`. Books use three-character Scripture codes. English
  recording groups use those codes or `topics-<category>`. Each group has
  `language` and `items`. Each item names its `id`, `kind`, `title`,
  `seconds`, `transcript` and `variants`. A passage or overview has `book`
  and `ref` in English numbering, including `front:intro`. Topics have
  `subject`. Transcripts hold speaker and text pairs in `lines`, timed
  `turns` and `mentions`. Timings mark speech, not individual verses.
- Image groups use category names. Each item has a stable `id`,
  `subject`, `title`, `cover`, `views`, `examples` and `direct`.
  The last two are example and direct references in Original numbering.
  Each view has a `number`, `caption`, verified `preview` and `variants`.
  Only unflagged views appear. The images are AI-assisted drafts.
- A variant has a role, MIME type and URL. These publisher links can
  change. Only hash-addressed objects carry the immutable byte guarantee.
  Ignore unknown fields, variants and types. A breaking change gets its
  own path. Preserve v1 and its objects through upgrades. A codec, storage
  or delivery change can add a variant without replacing an existing one.
- `packs.pocket` is a ZIP with a cover per subject, transcripts by book
  and topic group, credits, an index of subjects and book names. It
  excludes audio. Use this for bulk transfers. A reader can also take
  just one group and compare leaf hashes on later visits.
- On unreliable connections, pass that ZIP reference to `savePocket`.
  Its optional `parts` reference names a JSON index with ordered `chunks`.
  Each chunk is a verified binary object of 256 KiB except the last,
  which can be shorter. The reader rechecks saved pieces on restart,
  fetches only missing or damaged pieces and verifies the whole ZIP
  before renaming it. Use one writer per directory. Older releases
  without the index still support the single request.

[The reference reader](../scripts/open-media/client.mjs) limits response
sizes, rejects redirects, verifies each object and switches a group only
after all its transcripts verify. The server provides authenticity through
HTTPS. A digest obtained with the bytes cannot authenticate an untrusted
mirror. LangQuest pins a separately reviewed root in
[`approved.json`](../scripts/open-media/approved.json). A signed, independently
verifiable public release pointer remains future work. A phone uses its
organization's authorized library and the normal verified nearby transfer.

## Build and publish

Use a fresh private cache for each source snapshot. Save the live
[site catalog](https://bibletranslation.org/api/library) as `catalog.json`
there. Require both `X-Library-Images` and `X-Library-Audio` to say
`live`. Use the matching BibleTranslation.org checkout for `site/media`.
The build reads the image details and English transcript snapshot. Check
the source revision and review flags before approving a new digest.

```sh
cd scripts/open-media
node pictures.mjs "$CACHE/catalog.json" "$SITE/details.json" "$CACHE/pictures"
node release.mjs "$CACHE" "$SITE"
node check.mjs --upgrade
../../node_modules/.bin/wrangler deploy -c wrangler.jsonc --dry-run
../../node_modules/.bin/wrangler deploy -c wrangler.jsonc
```

`CACHE` and `SITE` are absolute paths. The release command prints the
digest. Compare coverage and credits, then update the approved digest
and counts in the same change. The check validates the objects and
rejects extra files. Only a first publication uses `node check.mjs`
without `--upgrade`. Preserve the generated `generated/public/objects` directory.
On a new machine recover earlier objects from `/v1/inventory.json` and
verify their names before deploying. A release replaces the entire static
site. The upgrade check refuses to omit any preceding object.

Publish only the public directory through the separate static Worker.
No database, secrets, per-reader computation or private bucket are bound.
Keep logins and drafts outside that directory. After deployment check
the pointer, 304 response, a book, its transcript and the ZIP against
the reviewed release. To roll back, repoint the pointer to a previously
verified root while keeping the complete inventory.

## What a team sees in LangQuest

The official publisher offers five independent choices for English readers.
**New language** suggests the first three. An admin can change each choice
and add any of them to an existing language.

| Resource | Contents | Offline behavior |
| --- | --- | --- |
| Pictures | 1,238 illustrated subjects, 11,822 placements | A kept chapter takes its covers. A passage previews up to three already on the phone. |
| Illustrated words | 2,297 views with captions | The list names the files directly. The same cover uses the same stored bytes. |
| Transcripts | 66 book introductions and 2,609 passage discussions | A phone can read the chosen parts without the recordings. |
| Recordings | Those introductions and discussions as mono AAC | An optional download takes the chosen chapters. Play can request a missing recording. |
| Topics | 450 searchable discussions with transcripts and recordings | One article per part. Only an explicit reference places one on a passage. |

A recorded discussion never replaces Scripture audio. **What helps here**
keeps the team's other sources first within each kind. It skips duplicate
pictures from the suggested set, using the file hash or original address.
A passage link takes precedence. Admins keep their visibility controls.
A missing study guide remains visible as missing. The illustrated list
carries the 302 matched UBS word identifiers directly. It does not alter
another publisher's lists or infer a word from shared verses or spelling.

The first release excludes 2,687 flagged views, including every view of
422 subjects. The remaining views are drafts, without a claim of human
review. The public ZIP includes all the transcripts and one picture per
subject in 15,043,953 bytes. It is for mirrors and bulk copies. LangQuest
uses normal scoped library downloads and nearby sharing. It does not
import this ZIP. The full set of phone recordings takes 4,742,086,970
bytes. It is separate from the ZIP.

## Publish to the LangQuest library

Use the same catalog and the corresponding resource factory cache. The
latter contains ACAI identifiers and the English UBS links from Aquifer.
Keep the original recordings and the phone copies outside this checkout.
Use curl, ffmpeg and ffprobe. From the repository root, run the following
with absolute paths in `CACHE` and `ENTITIES`.

```sh
node scripts/open-media/speech.mjs "$CACHE/catalog.json" "$CACHE/speech"
npx tsx scripts/open-media/publish.ts \
  --entities "$ENTITIES" --speech "$CACHE/speech"
```

This reads the local stack and checks every file and document. Run the
local Worker and add `--publish` for a rehearsal. Repeat the command and
check for zero uploads and zero new events. For the hosted comparison,
provide the service role through the normal private environment and add
`--hosted` alone. Never save a key here.

For a new release, review the changed sources, counts, prior item versions
and new document hashes. Pin the previous hosted hashes in `previous` and
the new values in `hosted` in `approved.json`. The speech pin covers the
canonical array of recording metadata sorted by id, including both hashes,
duration and byte counts. A different encoder can change that digest.
Review the result before accepting it.

After the migration and reader ship, publish with the owner's approval
from a clean checkout at current main. Use both `--hosted` and `--publish`.
The importer checks the pins and uploads missing files first. It stores
dependencies before their parents and publishes the versions together.
It then reads all five versions back. After interruption repeat the same
command. Existing versions remain readable. A correction gets a new
version. Never remove an object while a supported client can name it.
