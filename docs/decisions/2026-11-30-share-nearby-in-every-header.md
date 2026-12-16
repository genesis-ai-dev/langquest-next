# The Share nearby switch and the sync status are in every header, Sync has two rows for nearby, and holding teammates' recordings follows the cover

Date: 2026-11-30 · By: Carl Sauder · Status: partly superseded by 2026-12-04-a-meeting-switch-and-share-nearby-a-view

Reason: amends docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md,
which put the switch on Work while offline and on Sync and offline, over a
button at the top of every screen, and supersedes decision 227 in part. Once
the switch was built, Carl wanted it in the header like the help button, with
the online and offline status beside it, which only Work's header had; the
bell at least on Work and Me; no Share nearby card on Work; Sync and offline
with one line for Share nearby and one to give LangQuest to a new person;
and no "Hold teammates' recordings" switch, since the Share nearby switch
already is that choice: a phone that shares holds its teammates' work
(2026-11-30). He chose:

- **In every header**, left to right: the sync status (the cloud with its
  ring and count), which opens Sync and offline; the Share nearby button,
  wherever the organization has `nearby` as the phone keeps it (a phone, no
  cover); the screen's own button, such as the bell; and the ?. Where this
  phone cannot share the open language (a language it was never online with,
  no certificate yet, a phone too old, a viewer who only reads), the button
  is grey with a slash and its sheet says why: Carl saw it go with no word
  twice and chose it never to go while the organization has Share nearby
  (`nearbyButtonOf`). Both
  open their screens from wherever they are, as chrome does (`openChrome`),
  with no route per screen.
- **The button shows the switch and its radios at a glance**
  (`nearbyButtonLookOf`), all four header buttons one size with one outline.
  Purple says it works now or soon, grey that it does not: off is grey with a
  slash, as the sync status's cloud is offline; on with internet is grey with
  a slash and a globe badge, since it does not share and waits until there is
  no internet (the globe alone did not say it was not sharing); on and offline is pale
  while the radios rest between their runs and filled while they find (the
  room says each change, `NearbyRoom`'s `radios` event); a green dot is
  sharing with a teammate now, and an amber dot needs the person. Carl chose
  this over white for off and pale for "has internet", which did not read
  as two different things, and over words on the button, which would need
  every language in tiny type.
- **The button opens a sheet**, not a toggle: the switch with its line, what
  it needs straight under it, and a row that opens Share nearby. One tap
  shows the state and offers both changing it and the details; a long press
  for the details would be hard to find. Experimental sits beside the sheet's
  title, not on the switch. What the switch needs asks for action now, in the
  switch's own card: one paragraph, its line and why the phone will ask ("On,
  but it cannot share yet. Give permission now. Android will ask…"), then
  the button, Give permission, not Continue ("request permission" would read
  as asking an admin, as a join request does). The paragraph says LangQuest
  uses the permission only while LangQuest is open, since the switch shares
  on every screen; Share nearby's own screen keeps "while this screen is
  open" and Continue.
- **Two separate buttons**, not one combined: on a phone's screens with Back,
  the header's buttons now count in the rule that moves the title onto its
  own line when they leave it too little room (decisions.md 139), so those
  headers often take two lines on a phone.
- **The bell** on Work and on Me, for someone with a My Work; someone without
  one has an Inbox tab.
- **Work** has no Share nearby card. **Sync and offline** has two rows: Share
  nearby, saying what the switch is doing, and Give LangQuest to a new person,
  which opens Give the app, where Share nearby would offer it (`joinRows`). The
  Teammates fold stays.
- **Holding teammates' recordings follows the cover**, with no row: always,
  unless the phone wears a cover (`holdsTeammates`), which takes what it
  needs and a few passages open for review, as decision 227 chose by default
  for it. A choice pressed on the old row (`nearbyHold`) is no longer read, so
  a phone that had it off holds again; when room runs short, teammates'
  recordings are the first to go (5.6). Carl first asked for no Share nearby at
  all under a cover, then kept decision 231's press per opening there.

What was built is docs/nearby-sync-plan.md 15.17.

Reverse if: people do not find the switch or misread its look, the two-line
headers cost too much room on phones, or phones fill with teammates'
recordings their people would rather not hold.

Amended (2026-11-30, Carl Sauder): the Teammates fold does not stay. Sync and
offline keeps its two rows, and each teammate is a row in Share nearby's one
Teammates list (docs/decisions/2026-11-30-teammates-on-share-nearby.md).

Amended (2026-12-04, Carl Sauder): Share nearby's own page no longer says
"while this screen is open" on a phone with no cover. It asks only once the
switch is on, and the switch uses the permission on every screen, so it says
the switch's words; a phone with a cover keeps the page's
(docs/decisions/2026-12-04-the-switch-and-share-nearby-differ-less.md).

Amended (2026-12-04, Carl Sauder): the button opens no sheet. A tap opens
Share nearby, which has both of its switches, Automatically (the switch renamed)
and Meeting, with what they need now; during a meeting the button has a small
people badge. Where this phone cannot share here, Share nearby says why
(docs/decisions/2026-12-04-a-meeting-switch-and-share-nearby-a-view.md).

Amended (2026-12-08, Carl Sauder): the button says "needs you", with
attention's amber dot, while a card on Share nearby waits on the person, and
its small people badge marks a share they tapped for, in place of a meeting
(docs/decisions/2026-12-08-share-nearby-is-one-switch.md).

Amended (2026-12-10, Carl Sauder): Sync and offline has one row for nearby,
Share nearby. Giving LangQuest to a new person is on Share nearby alone
(docs/decisions/2026-12-10-sync-and-offline-says-each-thing-once.md).
