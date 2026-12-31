# The web app offers nothing to keep for offline, and its Sync screen says what to do when the connection drops

Date: 2026-12-23 · By: Carl Sauder · Status: accepted

Reason: Carl saw that the web app offers the "Offline storage" card and a
download button on every passage, and asked for them and the Sync and offline
screen to be checked for sense in a browser. They made a promise the web
cannot keep. It has no service worker, so it needs a connection to open (58):
a person who downloaded a book, closed the tab and went to the field had
nothing. Only a tab left open works on. Carl chose to remove the offer rather
than explain it. In a browser (`OFFERS_OFFLINE`,
`apps/mobile/src/sync/offersOffline.ts`):

| Gone | What a browser shows |
|---|---|
| The "Offline storage" card and the line on it in a book's header | the passages, straight under the header |
| Download buttons on passage rows, chapter tiles, sections and My Work, and their key under Filter | the row's chevron, or the tile alone |
| "On this device" and the like at the top of a passage | nothing |
| "Ready for offline" on the Sync screen, with what works offline and what a person's passages take along | a card, "If the connection drops": keep the page open, don't reload it, and use a phone to work offline |
| "Sync and offline" as the screen's name, on Me and in the tab's title | "Sync" |
| "{n} passages on this device" on Me | "All uploaded", or what waits |

On a wide window the Sync screen's picture is a computer, no larger than on a
phone, where it filled the window.

**What a browser still does.** It keeps the recordings of the person's own
passages (asked of them, or worked on) without being asked, and all their
work, so that a tab open when the connection drops goes on working and sends
later. A passage chosen in a browser before this change is let go
(`useNoneKept`), since nothing on screen could stop keeping it now. Uploading
a backup stays on the Sync screen.

**Phones do not change.** The web build also stands in for a phone in the
tutorial films and in the web tests of what phones offer. A page asks for that
before it loads (`e2e/asPhone.ts`), and only a local test build answers.

Considered: keeping the buttons with a warning that the page must stay open,
which offers a thing and takes it back in one breath. Making the web app open
offline with a service worker, which is what would make the buttons true; that
is a larger piece of work, and 58 already names field use as the reason to do
it.

Amends 58, 61, 166, 201 and
docs/decisions/2026-11-18-sync-and-offline-one-screen.md,
docs/decisions/2026-11-20-a-book-has-its-own-download-button.md and
docs/decisions/2026-12-11-reference-material-downloads-by-type-and-each-person-chooses.md.

Reverse if: the web app comes to open without a connection (then all of it
comes back, by one line in `offersOffline.ts`), or people who work in a browser
lose work or time because the tab they left open lacked a passage's audio.
