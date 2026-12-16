# A team's library files move between teammates' phones as reference files, after needed and review recordings and before backups, and a phone never passes on a file any language's recording names

Date: 2026-11-24 · By: Carl Sauder · Status: accepted

Reason: a phone that joined offline must do what its inviter's does, and
Carl asked for "all the ref material, key words, and other files that the
carrier's device has stored" (2026-11-24). The documents now come
(2026-11-24-a-starting-copy-carries-every-library-document-a-language-uses),
but not the files they name, so a team's guide showed no pictures and played
no audio until first contact. The files do not go in the starting copy: the
copy runs before the person is set, partly over Bluetooth, and as text through
JavaScript, while files move natively, one at a time, resumably and from any
teammate. So they become wanted files of step 7 between any two members, on
Share nearby and while LangQuest is open, on links that move files.

What counts is core's `libraryFilesOf`, from the documents on the language's
list that the phone holds: a team's guide's (`study@2`) step and word audio
and the phone's copy of each picture, map and illustration, as the app reads
them (`mediaFileOf`, which `guideMatch.mediaFile` now uses), and a key-word
list's audio that has no address. Only audio and picture formats, so never a
film and never a carried build's file. Not FIA's media, which documents name
only by address and a later change carries, and not a source's audio, which
waits for its own change (the source index must learn a chapter that arrives
offline).

Both phones' Hellos name a new ability, `library-files`. At step 7's start
each says which library files it holds (`lib-held`, in parts like holdings),
so neither asks in vain, and each asks for those it lacks after needed and
review recordings and before backups (Carl, 2026-11-24: small files first),
with the ordinary `file-ask` and the native hash check. A library file lands
with no nearby mark: nothing nearby deletes it, no holdings entry counts it,
and it never makes room by deleting. With less free than every file keeps,
it waits and the rest go on.

A phone serves one only if a document on its list names it, it is here, it
is not a teammate's recording marked here, and no recording of this language
or of any language kept on this phone names it (`keptIdsAnywhere` over the
`audio` rows). So a library manager, or an organization whose items are
followed, who names a recording's hash in a guide never makes a phone hand
that recording to a teammate as a library file. This replaces the plan's
record of where each library file came from: that would have kept back every
guide file a phone already held, Carl's test phones among them, and the
`audio` rows already say which files are recordings. A recording still goes
only by the rules for recordings.

No event changes and the protocol range stays where it is: an older phone
names no `library-files`, so it is sent no `lib-held` and asked for no
library file.

Amends 2026-11-24-a-starting-copy-carries-every-library-document-a-language-uses,
whose files were left out, and decision 242's "no source audio or guide
media", now true only of source audio and FIA's media.

Reverse if: a team's phones run short of room for guide files they never
open (then only the files of passages a phone keeps offline go), or a
recording reaches a teammate as a library file in some way the `audio` rows
do not see (then a phone keeps a record of where each library file came from,
as the plan first proposed).

Amended (2026-11-24, Carl Sauder): FIA's media move too, on a teammate's
word, as Carl chose. FIA's guides name their step audio, pictures, maps and
word audio only by web address, and a phone keeps them by address in its
study folder, so no hash can hold the bytes to them. Core's `libraryLinksOf`
lists the https addresses of audio and pictures a guide names, as the app
takes them along (`studyUrls`), never a film; a key-word list's audio is
played from its address and never kept, so it is not among them. A phone
lists the SHA-256 of each address it holds in `lib-held`, never the address,
and asks with `file-ask` under that key after the team's own library files
and before backups, what its kept passages need first, then the rest only
while the study folder's room for files no kept passage needs lasts, so the
folder's clearing never throws away what a teammate just gave. The bytes are
not checked against anything: they land under the address's name in the
study folder, as if downloaded, and the address is written down
(`study-files:nearby`). Once the phone is online it fetches each one again
from its address, replacing the teammate's word, and one its source refuses
goes. Reverse if: a teammate's word is found to matter, a picture or audio
passed off as FIA's (then FIA's media wait for an import that names them by
hash, as a team's guides are).

Amended (2026-11-24, Carl Sauder): a library source's chapter audio
moves too, named by hash in its `sourceBook@1` (`kind: 'source'`), but only
for chapters this phone's kept passages want and lack, exactly what its
sources' pass would download online within the sources' 1 GB share
(`sourceAudioWanted`), so never a stream-only source's and never Bible
Brain's. It comes last, after backups, as Carl chose. The pass now indexes a
chapter already in the store under its document's hash while offline too;
before, only a pass that could fetch did, so a chapter a teammate gave would
have stayed hidden. And a phone under a cover (decision 171) takes no library
file its own kept passages do not need: none of a team's guide files, which
are not known by passage, and only the FIA files and source chapters its kept
passages want. It still serves what it holds.

Amended (2026-11-24, Carl Sauder): after the security review of that day,
the `audio` rows did not see every recording, which this decision's
"Reverse if" foresaw. A redacted recording is in no plan and no row, yet its
file stays on the phone; another language's unsent recording and one not yet
in a checkpoint are in none either. So a phone now keeps a record of where
each library file came from (`LibraryFileOrigins`, a `library_files` table in
the file ledger's database): a guide file fetched from the organization's
guide files or uploaded from the guide editor, a library source's chapter
downloaded with its hash checked, or a library file taken from a teammate. It
passes on as a library file only a file in that record, and the `audio` rows
still hold back any recording besides. A file from before the record began is
passed on once it is fetched again, and Bible Brain's audio never enters it.
Files taken on a teammate's word are bounded: each at most 8 MB, all of them
not yet fetched again within the study folder's 256 MB spare room, needed or
not, and only bytes that begin as a picture or audio of the address's kind.
The address is written down before the file takes its name, so a crash
between never leaves a teammate's bytes passing as the source's.

Amended (2026-11-24, Carl Sauder): after the review of nearby sync that day
(items 19 to 25, P12). The BSB's chapters are named by hash as well as by
address once `npm run library:bsb-audio` has hashed each MP3 into
`library/bsb-audio.json`, which the seed reads; a timing made from other bytes
is left out. Before, the seed named them by address alone, so no phone could
pass one on. A chapter a phone downloaded by its address moves to its hash's
entry once its document names the hash, and is recorded as the library's. A
team's own guide files are now downloaded ahead for kept passages, and a
passage is ready only once they are here, so they are known by passage: they
are asked for before other library files, and a phone under a cover takes
those its kept passages need. Audio the web guide editor recorded as webm
moves where a document names audio, never as a picture, which may be a film.
FIA files a kept passage needs have a room of their own, 512 MB, besides the
256 MB the rest share, and the rooms are worked out each session from the
files present. Online, only those a kept passage needs are fetched again; the
rest go once the wish list is whole. Library files no kept passage of any
language needs (kept passages' guide files, as each language last listed them
whole, and every source chapter the sources keep) are spare: a teammate's
come only within 256 MB of them, and when the phone runs short they go after
the server's copies and before teammates' recordings. A library file that
waits for room is counted, and Share nearby says how many. An open guide
shows what arrives without being reopened. Reverse if: the 512 MB room for
FIA files a kept passage needs is found too small for a whole book kept
offline (then it grows), or spare library files are found deleted while a
language not opened since this build needs them (then each language's list
is kept from the first run, as the study folder's is).

Amended (2026-12-01, Carl Sauder): with the library files it holds, a phone now says which addresses its documents name that their source refused, and the other takes its word for them (`links-refused`, docs/decisions/2026-12-01-offline-a-phone-stops-waiting-for-files-no-teammate-can-bring.md), so a phone that never asked the source stops waiting for files no teammate can bring.

Amended (2026-12-02, Carl Sauder): a library file bigger than what is left of its room waits, and that room takes no more that session. No `lib-held` says a file's size, so a phone asks for each with what is left of its room as the most it may be, and its radio refuses one bigger. Before, it went on asking for every file after one at a time and counted each refusal as a failed file: a phone let in offline was refused 258 of its teammate's library files that way, with 15 GB free, and a later session 228. Once one is refused, the spare 256 MB, the study folder's spare room or the 512 MB for FIA files a kept passage needs takes no more until the next session works it out again, and the refused file is counted as waiting for room, not failed. One over the most any file may be (50 MB, or 8 MB by address) is still a failed file and leaves its room as it was. The teammate's no to such an ask can come after the asker has left the files step, and is dropped there; before, it ended the session as a protocol error. Reverse if: files that would have fit are found left behind for want of asking (then `lib-held` says each file's size, in a new versioned message, and the asker skips only those that do not fit).

Amended (2026-12-09, Carl Sauder): a guide's file now comes to a phone only when one of its own kept passages needs it, on every phone, as under a cover before; a source's chapter as before, and a key-word list's audio within the spare room, not under a cover. Carl let someone in offline and the join filled the new phone with the guides of every book the inviter held; a carrier that keeps three books no longer passes the other two's guides to a phone that keeps one. Files already on a phone stay and are still served. On a join the newcomer takes the guide files of the book it was given, as its own, before its app has worked out what its passages need (docs/decisions/2026-12-09-guide-files-go-only-to-phones-that-keep-the-book.md).

Amended (2026-12-11, Carl Sauder): "never a film" is reversed. Carl's strategy of this date is that only a licence keeps material from a teammate, and the films' licences allow it; their size is the person's to judge on the download sheet, where Videos is a type with its own switch (docs/decisions/2026-12-11-reference-material-downloads-by-type-and-each-person-chooses.md). A film's phone copy and still picture will go by hash, over Wi-Fi as every file does. FIA's pictures and recordings will go by the hash of LangQuest's copy (docs/decisions/2026-12-02-langquest-keeps-the-files-its-fia-guides-name.md), checked, not by address on the teammate's word. Until phase 7 of docs/offline-content-plan.md is built the code stands as above.

Amended (2026-12-11, Carl Sauder): phase 7 of docs/offline-content-plan.md is built, so the amendment above now describes the code. A document's files (`libraryFilesOf`) include a film's phone copy and its still picture (`kind: 'film'`, an MP4 only there, never a film with no phone copy), taken only for kept passages whose download includes videos, last, with a source's chapters; a key-word list's audio by its hash whether or not an address stands beside it; LangQuest's copy of a picture on verses; and, named by no document, the organization's shared key words' recordings, which each phone asks for only as its own copy of the organization names them. An address beside a file named by hash is no longer passed by address (`libraryLinksOf`): only a file with no hash still goes on the teammate's word. A key word's recording or a picture that a kept passage's download wants comes as a guide's file does, under a cover and outside the spare room. On a join, films wait with Bible audio for the newcomer's list.
