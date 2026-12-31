# Reference material downloads by type: a person sees each type's size and chooses, admins turn types on and off, and only a licence keeps material from a phone or a teammate

Date: 2026-12-11 · By: Carl Sauder · Status: accepted

Reason: Carl set the strategy on 2026-12-11. Everything a team makes, and
all reference material its licence allows, can be downloaded for offline
and passed between phones with Share nearby, joining offline included. On
2026-12-10 the app fell short of that for reasons that were not licences:
study notes and dictionary articles came only when a passage opened them,
and films, Aquifer's Bible audio, UBS pictures and FIA's key-word
recordings never passed between phones. Taking all of it can be a very
large download (Berean Standard Bible audio is 127 MB for Matthew and
4.2 GB for the whole Bible), so a person must see what each part costs and
leave parts out, and an admin must be able to keep a part from being
offered at all. Videos already had such a choice
(docs/decisions/2026-12-08-an-admin-chooses-whether-phones-download-videos.md);
this makes it the rule for all reference material.

What was chosen (the plan, and each phase, is docs/offline-content-plan.md;
nothing in it is built on this date):

- **Five types, by what the material is for:** Bible text, Bible audio,
  Study guides, Notes and dictionaries, Videos. Each library item belongs
  to one, and an item's films also count as Videos. Bible audio is apart
  from Bible text, and Videos from the items that show them, because those
  two are the largest and the reason a person leaves something out. The
  language's own setup and the team's own work are not reference material
  and always come.
- **The types are one table in core**, and a type's id is a plain word in
  events, saved choices and messages, so a type is added or split with an
  entry there and no new event version. Carl: the five are good for now,
  and must be easy to extend.
- **A download's sheet lists the types with their sizes and a switch
  each**, after the team's recordings, which always come. A type with more
  than one item configured for the language lists each item, so a person
  can take one Bible and leave another. The choice is made for each
  download and kept with the passages it downloaded; the phone remembers
  the last one, which a person's own work follows, since that downloads
  with no sheet. In a first list every switch is on except Videos.
- **An admin turns each type on or off, at the organization and at the
  language.** A type is offered only when both are on: the organization
  limits and a language narrows. Both are written with Manage Reference.
  Until an admin chooses a type is on, except Videos at the language. A
  switch stops new downloads and leaves what a phone holds.
- **The same sheet from a teammate's phone**, with the sizes of what that
  phone holds, and for a newcomer joining offline, who chooses on their own
  phone after the starting copy has brought what they need to begin.
- **Only a licence keeps material back.** Bible Brain is kept only where
  FCBH allows and never passed on; a DBL Bible stays in its organization.
  Every other publisher's open licence is enough to keep its material and
  pass it between a team's phones, so LangQuest names their files by hash
  where it does not yet (Aquifer's Bible audio, UBS pictures), and films
  pass between phones.
- **Room, not a fixed cap, limits reference material.** The 1 GB of
  reference audio and the 256 MB of spare room for key-word recordings
  give way to the check of the phone's room that a book's recordings have,
  since the person now chooses what comes.

Considered:

- **Types by the kind of file** (text, pictures, audio, videos). Any future
  material fits and the sizes differ cleanly, but a person thinks of "the
  Bible" or "the study guide", not of its pictures, and could not take one
  Bible and leave another.
- **The organization's setting as a default a language overrides either
  way.** An organization that pays for its phones' data could then not keep
  a type off.
- **Three settings a type, as videos had** (always, never, each person
  chooses). With a sheet before every download nothing needs "always", and
  a phone's room is its owner's to judge.
- **The teammate letting a newcomer in chooses for them**, or nobody does
  and everything comes. The newcomer's phone is the one that must hold it.
- **One standing choice for the phone**, set on Sync and offline. Carl
  chose a choice for each download, so one book can have its audio and
  another not.

Partly supersedes
docs/decisions/2026-12-08-an-admin-chooses-whether-phones-download-videos.md
(its three settings, and its turning down an organization's setting), and
amends the decisions docs/offline-content-plan.md lists in its section 11.
Organization changes still reach a phone only from the server
(docs/nearby-sync-plan.md, section 10), and no shipped event changes shape:
`v1.VideoDownloadsSet` stays readable and the switches are new events.

Reverse if: people turn most switches off because five rows are too many to
judge (then fewer types, or one switch for "everything"); teams ask for a
type split that the table cannot express; admins ask to force a type onto
every phone (then "always" comes back for that type); or a publisher asks
that its files not pass between phones (then that item says it may be kept
and not passed on, as Bible Brain's do).

Amended (2026-12-16, Carl Sauder): Stop keeping frees nothing at the tap,
Bible recordings included. As built, Stop keeping (a book's or a passage's)
asked the sources to free the Bible recordings no kept passage wanted, as
taking an item out of a kept book's list does. So a passage let go and
downloaded again fetched its Bible audio again every time, while its other
files stayed. That went against
`2026-11-20-a-book-has-its-own-download-button.md` (amended 2026-11-23),
where Carl chose that Stop keeping deletes nothing at the tap and its sheet
says what it lets go is cleared when the device needs room. Only taking an
item or type out of what is kept frees its recordings now.

Amended (2026-12-16, Carl Sauder): a teammate's phone says the size of each
library file it holds. After a join and a session with the phone that let
them in, a newcomer's download list from that phone still said "Size not
known yet" for Study guides and Notes and dictionaries: FIA names its
guides' and key words' files without a size, the newcomer had never asked
the server for its averages, and it asks a teammate for sizes only of the
documents it lacks, while a join brings them all. The phone holding the
files knows their real sizes, so with a new ability, `lib-held-sizes`, each
`lib-held` says each file's size beside it and the other phone keeps them
with that phone's list. Only when both phones name it; an older phone's
list is kept as before, and a file nobody can size still says so.

Amended (2026-12-22, Carl Sauder): offline, a kept book is added to from a teammate's phone.
Carl found that "What it includes" offline had switches and a Save that brought nothing, and no
sign that a teammate near had what he asked for. Now, with a teammate in range, its rows say
what that phone has, and where that phone can bring something that is on, Save is "Download
from Sam's phone", the same download the book's button gives
(`2026-11-30-save-from-a-teammates-phone-on-the-map.md`). With nobody in range the list says
when what is turned on will come. What the book already takes keeps its switch whatever that
phone has, so it can be turned off. Such a download asks for the text first and then for the
files that text names, since a session brings text last. And a type that needs another's text
now brings it: Bible audio its Bible's books, and videos their guides, which offline were never
asked for when only Bible audio or only videos were on. Reverse if people take the button for a
way to change the list and are surprised that a download starts.

Amended (2026-12-23, Carl Sauder): a browser no longer shows the
list, since it has no Download button to open it
(docs/decisions/2026-12-23-a-browser-offers-nothing-to-keep-for-offline.md).
