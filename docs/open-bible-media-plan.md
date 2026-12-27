# Open Bible Media in LangQuest

Kind: plan · Status: in progress

See [Open Bible Media](./open-bible-media.md) for the published format.
The proposals and measurements below describe the exploration.

We propose offering the [Open Bible Media Library](https://bibletranslation.org/en/)
by default when a team sets up a Bible language. When a team chooses another
resource, keep its choice first and fill specific gaps with Open Bible Media.

This draft covers reference material. Teams still choose their Scripture
edition, passage boundaries, review steps and words. Existing teams keep
their settings. See [Reference material](./reference-material.md),
[The library](./library.md) and [Publisher imports](./publisher-imports.md)
for today's behavior and where each part belongs once built.

## What you see in Ruth

- **Ruth** offers a 13:13 book overview. You can open its transcript.
- **Ruth 2:14–23** keeps your team's guide. **What helps here** shows a
  picture of the grain measure and one of barley beside verse 17.
  Tap either picture to see it whole, compare another view or read its credit.
- **Ephah** opens the word's definition, pictures and your team's recording.
  A separate 9:28 discussion explains the measure. **Barley** has its own
  pictures and a 6:20 discussion. Neither discussion replaces a recording of
  how to say the word.
- If your chosen set has no guide, you still see which guide is missing.
  **Listen to the passage discussion** offers the 9:07 episode for Ruth 2:1–23.
  You see its full range before playing it. It never counts as a completed
  guide step or changes the recording workflow.

Show one small preview per subject in **What helps here**. Put the rest
behind **See the pictures**. Reuse the picture on a key word's sheet,
its page, and the sheet above the recorder. Keep the recording controls
clear. Give each preview a spoken label, an accessible full view and credit.
Never autoplay media.

## What the source data supports

We measured the [published catalog](https://bibletranslation.org/api/library)
on 2026-12-26 in Edmonton, with LangQuest at `e038de456`. The catalog held
4,984 individual images of 1,660 subjects. Its 3,125 English recordings
comprised 66 book overviews, 2,609 passage discussions and 450 topics.
Of those topics, 144 share an exact subject ID with a pictured entry.
Keep the other topics searchable even without a picture or verse link.

**Pictures on passages.** The image feed exposes at most six example verses
per subject. For instance, its [barley entry](https://bibletranslation.org/media/flora-barley.json)
stops at Ruth 2:7. The UBS entry explicitly includes Ruth 2:17. Using the
examples alone would miss the picture where the team needs it.

We joined the 1,238 subjects with an unflagged cover to
[ACAI](https://github.com/BibleAquifer/ACAI/tree/c50565436b5ee0cae4a2e392ab7990be45a876bc)
by exact ID. We counted a passage once when any of its verses matched.

| Source of candidate pictures | Passage discussions out of 2,609 | FIA ranges out of 2,375 |
| --- | ---: | ---: |
| Example verses from the catalog | 1,170 | 1,143 |
| Example verses plus links from matching UBS words | 1,976 | 1,794 |
| Full ACAI references for pictured subjects | 2,450 | 2,205 |

The last row measures potential reach. ACAI can associate a subject with
an entire context. A grain reference can suggest barley even where the
verse names no particular crop. Prefer reviewed placements, then exact
lexicon links. Keep broader matches as review candidates until checked.
Do not turn a whole chapter's pictures into verse matches.

We used `orgVerses` and LangQuest's additional Paratext mappings. We
treated the episode labels and UBS links as English numbering, and ACAI
and the image samples as original numbering. Confirm these assumptions
with the publisher before import. Report unmapped references, especially
Psalm titles. Require an explicit numbering scheme on each release.

We used [FIA's checked-in divisions](../library/fia/pericopes.tsv), which
describe boundaries in 46 books. They don't measure published guide
availability. One of 2,376 rows runs backwards (`isa-p122`). We excluded
it. All remaining ranges intersect an episode, and 345 intersect several.
Ruth 1:19b–2:2, for example, spans two episodes. Offer both in order and
keep each recording once.

**Pictures on key words.** We ran `ubsTerms` from
[`server/aquiferUbs.ts`](../server/aquiferUbs.ts) on the locally cached
English Aquifer articles. We matched ACAI's corresponding
`alternate_sources` IDs to the imported word IDs, normalizing case.

| English UBS list | Words | Direct matches | With an unflagged cover |
| --- | ---: | ---: | ---: |
| Animals | 99 | 95 | 84 |
| Plants | 105 | 102 | 96 |
| Human-made things | 429 | 128 | 122 |
| Total | 633 | 325 | 302 |

The cached English FIA list tells a different story. Of 302 words, 52
have a possible pictured match and 40 have an unflagged candidate.
Every one of those links comes from a score or an embedding. For example,
the entry for John points to four people. Use those results to prepare a
review list. Keep them out of automatic word illustrations.

These are source snapshots. They do not establish what teams have installed
or which illustrations a reviewer will accept. Keep every image in the
import inventory. Check each view's own flag. The catalog marks 422 covers,
and even an unflagged cover can have a flagged alternative.

## How a default fills a gap

In **New language → Reference material**, preselect **Open Bible Media**
for the available reference languages. Show separate choices for pictures,
passage discussions, book overviews and topics. Make the same group easy to
add to an existing language. Show what each choice costs separately when
someone downloads a book.

Use the normal adoption and pinning path when an organization takes an item.
Use the existing recommendation and hide controls. Resolve the default for
each purpose, subject and span separately. A team's guide can supply the
study steps while Frontier supplies an image the guide lacks.

| Situation | Result |
| --- | --- |
| No other choice for this purpose | Show eligible Open Bible Media first. |
| A team links a particular resource here | Keep that choice first. Keep another selected source under **More**. |
| The chosen source covers only some verses or subjects | Keep its matches. Offer clearly credited supplements for the remainder. Show overlap when a recording covers more than the gap. |
| The chosen source has no matching item | Show the available alternative with its real purpose, language and source. Keep any missing-guide message. |
| A lookup is pending or failed, or a file is absent offline | Distinguish loading, retry and download states. Offer a saved alternative explicitly. Never change the selection because the phone lost its connection. |
| Someone hides an item here or switches it off | Exclude it from automatic suggestions and gap filling. A download switch only controls storage. |
| The team has no English reference language | Offer suitable localized sets and pictures without embedded words where eligible. Never silently introduce English speech or captions. |

Apply the check's allowed helps, team languages, personal language order,
field visibility and explicit hides before ranking. Preserve personal picks.
Keep the source Bible separate from commentary. Do not use a retelling,
song or commentary to fill missing Scripture audio. Never invent a guide,
definition or translation where none qualifies.

Today [newLanguageOffers](../apps/mobile/src/org/newLanguageOffersModel.ts)
suggests one Bible, a guide set with FIA first, and its related words.
Add the media suggestions independently of those choices. Identify starter
items by their published identity and local subscriptions, never title text.
[recommendedFor](../packages/core/src/references.ts) returns membership.
Treat selected alternatives as primary over the
starter for their purpose. Let an explicit passage choice override that.
Use stable IDs to break ties. Persist no inferred priority or gap.

Resolve coverage locally in one pure function shared by presentation and
download planning. A book in a set's index only means the book has some
content. Check matching rows before declaring a particular verse covered.
Deduplicate by subject, role and file hash. Record the actual library
item and version offered or opened with `v1.ReferencesUsed` where its kinds
fit. Its record groups by item. If exact per-asset history becomes necessary,
use a new versioned event.

## How to bring the library in

1. **Publish a fixed release from BibleTranslation.org.** Use the catalog,
   image detail and episode scripts for discovery. Export stable source IDs,
   revisions, per-view review flags, subjects, ranges with numbering,
   languages, credits, transcripts, timings and files with hashes and sizes.
   Keep a release inventory of included, withheld and unresolved entries.
   Reject incomplete, stale or backup snapshots for publication. The live
   catalog can return a backup with HTTP success. Check `X-Library-Images`,
   `X-Library-Audio` and `X-Library-Detail`. For example, read the
   [Ruth 2 script](https://bibletranslation.org/media/script-f-rut-2-1.json)
   by episode ID. Its timings identify speech turns, not verse boundaries.
2. **Import through the official LangQuest organization.** Use the staff
   import path in [Publisher imports](./publisher-imports.md#langquests-own-imports).
   Process bounded, resumable batches. Verify files before publishing
   immutable versions. Keep the last good version on failure. Review
   removals and flag changes before a staff run can auto-publish. Repeating
   one release should produce the same hashes and no duplicate items.
   Phones read their own library and never depend on the site at record time.
3. **Publish passage pictures first.** Use a `helps@1` picture set per
   caption language with `helpBook@1` rows, `pictureFile` and credit.
   Separate subject identity from individual views. Translate titles and
   alt text independently of the underlying picture. Resolve the source
   language to a LangQuest languoid. Reuse identical files across languages.
4. **Add media directly to publisher-controlled word lists.** Join
   `ubs-flora.eng / FLORA:3.1.1` to `flora:Barley` and
   `ubs-realia.eng / REALIA:11.3.1.3` to `realia:Ephah`.
   Publish approved files in `KeyWordDoc.media` with their own credits.
   Keep the original IDs, definitions and recordings. A phone with just
   the list must have the pictures. Switching off the separate picture
   set leaves a list's own media intact. **Pictures and videos** controls
   their display. Follow [the key-word media decision](./decisions/2026-12-18-a-key-word-shows-pictures-and-videos.md).
5. **Extend coverage with reviewed ID mappings.** Keep a versioned mapping
   from publisher, list and word ID to an exact ACAI sense. Confirm ambiguous
   or similarity-based FIA matches with the publisher. A person named Lot
   and an object used for casting lots are different subjects. Never assign
   pictures by shared verse or spelling alone. A team's independent word
   needs an explicit identity link. Never rewrite a partner's list or a
   team's work behind their back.

Keep Frontier's original first-release illustrations and recordings under
the [published CC0 terms](https://bibletranslation.org/en/sources/).
Retain separate credits and licenses for ACAI, UBS, Scripture, transcripts
and other sources. Check reuse, adaptation and nearby sharing for each
component. Reuse existing Aquifer imports for the site's shared reference
works. Flag any missing works for their own import. Label AI-assisted drafts
and keep unresolved or flagged views out of automatic display.

## Audio now and more media later

Keep three questions separate. **Where** does the item apply, **what**
does it help with, and **which file** can this device play?

| Example | Attached to | Purpose | Available files |
| --- | --- | --- | --- |
| Ruth introduction | Book | Overview | Speech, transcript |
| Ruth 2 discussion | Verse range | Study | Speech, timed transcript |
| Ephah | Subject and confirmed word IDs | Explanation | Pictures, topic audio |
| A future song | Subject or passage | Song | Audio, lyrics, performance video |
| A future animation | Passage | Illustration | Poster, video, captions |
| A future rendering | Passage, language and edition | Rendering | Text, audio or video |

Give each work a stable ID, each translation or performance its own
identity, and each file its own hash, format, dimensions or duration,
byte count and quality. Preserve links to the exact revision. Treat an
adaptation as a distinct work. A smaller encoding keeps the same identity.

We tried representing all 2,609 discussions as minimal `study@2` documents
with audio URLs in one `collection@1`. LangQuest's `validateDoc` accepted
them. The collection took 522,449 bytes. But
[`bestGuide`](../apps/mobile/src/study/guideMatch.ts) picks one guide.
That misses additional recordings and puts discussion in competition
with the team's study steps.

We propose an optional list of media on verse helps and dictionary
articles. Use `front:intro` for book overviews, verse rows for discussions,
and searchable articles for topics. Keep meaningful text for older readers.
Carry one shared media shape with the purpose, stable ID, credit and file
choices. Use it for future pictures, audio and films as each reader gains
support. Keep transcripts and subtitles out of the small search index.
Do not turn all 1,660 subjects into words a team must translate.

This needs new validation, rendering, file discovery, access checks, size
accounting and nearby transfer tests. Today's help rows have no audio player.
If old readers cannot safely ignore new fields, use versioned documents
and teach the server, library reader and offline starting copy about them
before publishing. Keep every document below the 4 MiB limit.

## Storage is a separate choice

The same release can support a whole-Bible picture index and per-book audio.
These estimates use decimal units and exclude database, filesystem and
temporary download overhead.

| Scope | Approximate size | Basis |
| --- | ---: | --- |
| Published catalog | 0.97 MB raw, 0.20 MB gzip | Measured response, no files or full verse index |
| One small picture per unflagged subject | 5.96 MB | Measured all 1,238 WebP covers at 200 px |
| English transcripts alone | 6.49 MB | Brotli by book and topic, speakers and lines only |
| Prototype ZIP for all 66 books | 15.04 MB | Covers, 3,125 timed transcripts, catalog, candidate verse links and checksums |
| One larger picture per unflagged subject | 78 MB | 1,238 × 63.30 KB at 720 px |
| All 4,984 views at 200 px | 24 MB | Illustrative extrapolation including flagged views |
| All current audio | 10.6 GB | Sampled bytes per second by recording type |
| All speech at 16 or 24 kb/s | 2.57 or 3.86 GB | 1,285,042 seconds before container overhead |

The ZIP excludes audio and larger views. We verified every file against
its hash and compared all transcripts with the English source snapshot.
The files total 31.51 MB after extraction. Read one group at a time.
The larger picture estimate uses 32 random unflagged covers.
The audio sample used response lengths for 12 passages, four overviews and
eight topics. These are estimates. Test whether people can recognize the
subject at 200 px and see enough detail to translate a word. Test speech
on field phones and speakers before choosing a codec or bitrate. Give music
and video independent quality settings.

Start with a small index and previews, then offer larger views, speech
and video by book with the actual additional bytes. Give long discussions
their own download choice. Keep current video defaults. Use the same
hashes and rights checks for download, nearby sharing and cleanup.
Protect recordings and keep a shared file until nothing still needs it.
Avoid using `lowHash` for WebP today. [`mediaFileOf`](../packages/core/src/libraryDocs.ts)
assumes a phone image there is JPEG. An explicit `hash` and `format`
worked for both sampled WebP files.

## Keeping the public API inexpensive

Build the common answers once per release. Publish small, static indexes
at `api.bibletranslation.org`. Put immutable media and packs on an R2
Standard bucket behind `media.bibletranslation.org`. Reserve dynamic
search for questions a downloaded index cannot answer. LangQuest imports
a release once. Teams subscribe to versioned items as they do today.
Keep private files on LangQuest's existing access path. Offer the public
store as a download source for verified files in adopted versions.
Keep an independent copy available for pinned versions.

**First download.** Offer one small pack of previews and transcripts.
For audio and video, offer resumable parts, initially 8–32 MB, by book
and quality. Publish a few common combinations. Let other collections
reference the same files. Do the encoding when publishing. Give speech,
music and video their own listening or viewing tests. Keep a compatible
alternative until each phone can play a smaller format.

**Updates.** Use a shallow Merkle tree. Each manifest contains the hashes
of its children. Share the same file across subjects, books and languages.
Keep indexes, captions and media separate so fixing text never changes a
picture's hash. Use stable grouping and deterministic serialization.

1. Publish and verify the files first, then manifests, then the signed
   release pointer. Retain earlier versions for devices with pinned items.
2. Check the small pointer occasionally with `If-None-Match`. An unchanged
   root ends the check. Cache immutable objects by SHA-256 for a year.
3. Fetch only changed branches the device uses. Compare missing files
   against each pack's cost in bytes and requests. Choose individual
   files for small corrections and a pack for bulk updates.
4. Verify the release and each downloaded file before switching locally.
   Keep the previous version usable after an interruption. An old phone
   can compare directly with the latest release without replaying patches.

**Local experiment.** We split all 3,125 transcripts, with timings and
mentions, into 66 books and ten topic groups. Brotli compressed them to
7.52 MB. A one-character change to the Ruth 2 transcript affected only
Ruth. The pointer, root index, Ruth manifest and one updated transcript
totaled 11,049 bytes before HTTP headers or signatures. Applying the change
gave the same group as a fresh build. The 16 kb/s mono Opus test reduced
the Ruth 2 recording from 4.51 MB to 1.03 MB. It decoded successfully.
We have yet to check listening quality or mobile player support.

**Budget.** A million downloads of one pack cost no extra reads within
the [R2 Standard allowance](https://developers.cloudflare.com/r2/pricing/).
The same million downloads as 1,238 individual previews would cost $442.08
in reads if every request reached R2. Both estimates assume the full free
allowance, one read per object and no retries. At the announced 2027 rate,
100 GB of retained files costs about $1.67 per month after the free 10 GB.
This excludes encoding, other copies and LangQuest's own delivery.
Track origin reads, cache misses, retained bytes and publishing costs.
Set usage alerts and limit abusive requests. Use
[static assets](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)
for the release pointer. Set explicit [cache rules](https://developers.cloudflare.com/cache/interaction-cloudflare-products/r2/)
for immutable indexes and packs. Allow mirrors to use the same hashes.

## Pilot and checks

1. Start with Ruth. Check barley and ephah at 2:17, plus both episodes at
   1:19b–2:2. Exercise a new language, a team with FIA, a gap, an explicit
   hide and a team that hasn't selected English. Test a Psalm title and
   a cross-chapter numbering change before widening the import.
2. In the local probe, the three UBS lists and 66 picture books passed
   document validation. The phone's word and passage file planners each
   returned the same two hashes for Ruth 2. Verify real device storage,
   display, offline rejoin, nearby transfer and cleanup with a second phone.
3. Compare a full release against the previous inventory. Require every
   source item to have a destination or a reason for withholding it.
   Test interrupted imports, unchanged releases, an old client, and
   a provider outage. Check that no choice or progress changes on retry.
4. Before rollout, review the default with teams, confirm the publisher's
   review policy and check both store declarations. Record accepted design
   decisions with the implementation. Move built behavior into the reference
   documents linked above.
