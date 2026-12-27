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
without `--upgrade`. Preserve the generated `public/objects` directory.
On a new machine recover earlier objects from `/v1/inventory.json` and
verify their names before deploying. A release replaces the entire static
site. The upgrade check refuses to omit any preceding object.

Publish only the public directory through the separate static Worker.
No database, secrets, per-reader computation or private bucket are bound.
Keep logins and drafts outside that directory. After deployment check
the pointer, 304 response, a book, its transcript and the ZIP against
the reviewed release. To roll back, repoint the pointer to a previously
verified root while keeping the complete inventory.
