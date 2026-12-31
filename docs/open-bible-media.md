# Open Bible Media releases

Kind: reference

Read [the current release](https://api.bibletranslation.org/v1/latest.json)
over HTTPS. Anyone can read these public files. Never send credentials,
organization names, language work or device identifiers.

## What a reader relies on

- English readers continue to use `GET /v1/latest.json`.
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

## Read one or more languages

`GET /v1/languages.json` uses the same version, root and ETag rules.
The root indexes `languages` by edition code. Each entry has a display
`name`, a BCP 47 `tag`, counts of `labels`, `transcripts` and `recordings`,
and a `manifest` reference. English points to the unchanged v1 root.
A reader that already knows a code can revalidate just
`/v1/languages/<code>.json`. Its `root` is that manifest. Its `base` is the
English root containing the shared images.

Each additional manifest names its language, tag, name, credit, version,
`groups`, `labels` and `packs.pocket`. A missing group, label, transcript
or recording means the edition lacks it. Each label group has `language`
and `labels` keyed by subject. Each label has a title and may include a
description and captions keyed by view number. Keep the picture and its
hash even when nobody has supplied a title. The catalog's `art` ZIP holds
the shared covers and subject index. The additional ZIPs contain text
and metadata. Each uses the same verified, resumable pieces as English.

```js
import { reader } from './scripts/open-media/client.mjs';

const client = reader('./cache');
const release = await client.languages();
const order = ['fr-CA', 'sw', 'en'];
const text = await client.editions(release, order, 'RUT');
const audio = await client.editions(release, order, 'RUT', 'audio');
const flora = await client.editions(release, order, 'flora', 'pictures');
```

The reader matches codes or tags and tries the parent of a regional tag.
It never guesses another script. It resolves each episode by id and each
picture by subject. Text and audio can use different languages. An audio
result identifies a publisher variant. It does not download the recording.
The text reader verifies the selected transcripts. Read one with
`client.json(item.transcript)`. Unknown kinds and variants remain optional.
An incompatible root requires a new version and path.

For disconnected use, open `reader('./cache', fetch, { offline: true })`.
Calling `languages()` and repeating the same selection uses its last
verified release, even after an interrupted update. A caller that passes
an explicit pointer always reads that release. A missing cached translation
can fall back to another cached language. No offline call uses the network.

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
node acai.mjs "$ENTITIES/acai" "$CACHE/editions"
node editions.mjs "$CACHE/editions"
node check.mjs --upgrade
../../node_modules/.bin/wrangler deploy -c wrangler.jsonc --dry-run
../../node_modules/.bin/wrangler deploy -c wrangler.jsonc
```

`CACHE`, `SITE` and `ENTITIES` are absolute paths. The ACAI exporter
checks the source revision, matches subject identifiers and writes one
private JSON file per edition. Run it after approving the English root.
Review the second root and pin it as `languages` in `approved.json`.
Keep all published editions and tags when rebuilding this index.

Additional profiles use this shape. This example is a test fixture.

```json
{
  "language": "fra",
  "tag": "fr",
  "name": "Français",
  "credit": "Test",
  "labels": { "flora:Barley": { "title": "Orge" } },
  "episodes": [
    { "id": "f-rut-1-1", "title": "Premier", "lines": [["A", "Bonjour"]] }
  ]
}
```

Use the actual subject and episode ids from the source release. An
existing episode inherits its placement. A new one needs its kind and
either a book and reference or a topic subject. A recording can omit
`lines`. Give it positive integer `seconds` and an HTTPS variant with
role `original` and type `audio/mp4`. Add other encodings as variants.
Each edition code starts with three lowercase letters and may include
lowercase script or region subtags. Reserve `eng` and `zxx` for the base
and caption-free pictures.

The release command prints the digest. Compare coverage and credits,
then update the approved digest and counts in the same change. The check validates the objects and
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

The first multilingual release adds 19 editions of picture labels and
illustrated words, including separate Simplified and Traditional Chinese.
The ACAI source supplies 23,522 names and 23,370 descriptions. Each
edition covers 1,238 subjects. A name stands in for a missing caption.
The ZIPs range from 47,906 to 64,162 bytes per edition. All reuse the
same 6,336,479-byte cover ZIP. Discussions remain in English.

New and existing teams get five resources by default. An organization
admin can turn **Open Bible Media** off or on for every language under
**Manage → Setup → Reference material**. This leaves copies, other
publishers and the team's settings intact. Phones learn the change on sync.

| Resource | Contents | Offline behavior |
| --- | --- | --- |
| Pictures | 1,238 illustrated subjects, 11,822 placements | A kept chapter takes its covers. A passage previews up to three covers. It only requests previews of 16 KiB or less. |
| Illustrated words | 2,297 views with captions | The list names the files directly. The same cover uses the same stored bytes. |
| Transcripts | 66 book introductions and 2,609 passage discussions | A phone can read the chosen parts without the recordings. |
| Recordings | Those introductions and discussions as mono AAC | An optional download takes the chosen chapters. Play can request a missing recording. |
| Topics | 450 searchable discussions with transcripts and recordings | One article per part. Only an explicit reference places one on a passage. |

**New language** suggests each available picture set, illustrated word
list and transcript in the team's reference languages. Where several
scripts share a language, it suggests one and offers the others. It
suggests caption-free pictures (`zxx`) if no selected edition covers all
subjects. An existing team can change these choices in **Reference material**.

A reader's **Languages I know** come first, followed by the team's main
and additional reference languages, English and caption-free pictures.
Each picture, word, discussion and article can fall back separately.
Offline, an available recording takes priority. Default recordings and
topics open on demand. Choose them explicitly to include them in downloads.

A phone gets the edition names and document hashes from LangQuest on
first connection. It keeps the last catalog offline and checks daily.
The server grants access to the published documents and files without
adding subscriptions. Existing pins and explicit hides still apply.

A recorded discussion never replaces Scripture audio. **What helps here**
keeps the team's other sources first within each kind. It skips duplicate
pictures from the suggested set, using the file hash or original address.
A passage link takes precedence. Admins keep their visibility controls.
A guide keeps its steps. When a guide is missing, **Study** opens
the available material without adding a required step. The illustrated list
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

For one additional edition, use `--language fra` with the same entities.
For all additional editions and caption-free pictures use the following.

```sh
npx tsx scripts/open-media/publish.ts \
  --entities "$ENTITIES" --language localized
```

When adding translated recordings, supply each reviewed
`<id>.source.m4a` in a new directory for that edition. Run
`node scripts/open-media/speech.mjs <profile.json> <directory>`.
Pin its approved index under `audio[code]`. Pass the directory as
`--speech` for one edition, or its parent for a batch with one folder
per code. A publisher never fetches a URL from a translation profile.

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
It then reads every selected version back. After interruption repeat the same
command. Existing versions remain readable. A correction gets a new
version. Never remove an object while a supported client can name it.
