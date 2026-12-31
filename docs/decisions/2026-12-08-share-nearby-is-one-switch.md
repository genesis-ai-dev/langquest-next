# Share nearby is one switch, turned on once, and asks the person only through cards

Date: 2026-12-08 · By: Carl Sauder · Status: accepted

Reason: supersedes docs/decisions/2026-12-04-a-meeting-switch-and-share-nearby-a-view.md,
and amends docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md,
docs/decisions/2026-12-04-the-switch-and-share-nearby-differ-less.md,
docs/decisions/2026-11-23-share-while-langquest-is-open.md,
docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md and
docs/decisions/2026-11-30-share-nearby-in-every-header.md. With two switches,
Automatically and Meeting, a person had to know which to turn on and when, and
their words had to explain Bluetooth, Wi-Fi and guide files that people do not
think about: they know the recordings they made, not when a radio is used
(Carl, 2026-12-08). Carl asked whether the two could be one on/off switch, and
chose a plan in which the switch is turned on once and the phone asks for
something only when it is truly needed. He chose to keep the 14-day window,
renewed by a tap, to have clear names, to drop a "Share now" button, and to
build it all in one release, since sharing nearby is still in test and no phone
in the field runs an older version that must keep working. Where only field
records can set a number, it starts from a reasonable guess and is tuned once
they come in. He chose:

- **One switch, Share nearby,** in place of Automatically and Meeting. It shares
  by itself on any screen while LangQuest is open and the phone has no internet,
  as Automatically did. Turning it on asks every question the phone has at once:
  Bluetooth (or Android's), and on an iPhone Local Network, which before came up
  only once a link did.
- **Cards say when the person is needed,** on Share nearby, and the header's
  button says "needs you" while one waits: recordings that need a faster
  connection than the switch makes by itself (an iPhone with an Android phone,
  or Wi-Fi Direct that failed), with Share recordings, or a line asking the
  teammate to tap where only their tap would help, or the iPhone's settings
  where Local Network was refused; a teammate here whom the switch is about to
  stop taking, with Keep sharing (one card for everyone here with two or more);
  and Connect for a phone that never answered.
- **A card's button shares at full speed for a while and ends by itself:** the
  screen on, looking all the time, the hotspot and an iPhone joining an
  Android's Wi-Fi, no limit on files, for the teammates the card names. It ends
  two minutes after they are up to date, ten minutes after the last transfer,
  and within 30 minutes, never during a session; Stop ends it sooner. It is what
  Meeting did, without a switch to remember.
- **The 14-day window stays, renewed by a tap.** A share a person tapped for
  takes the teammates it names whatever their certificate's age and notes the
  day met, on the phone that tapped; every other teammate is held to the window
  as before, so a taken phone still cannot keep itself in.
- **Under the switch an Android makes a hotspot for a teammate whose person
  tapped,** for 15 minutes at most, so recordings between an iPhone and an
  Android phone need one tap on either phone that can bring the link up, not a
  switch on both.
- **The battery sets the limits** (starting guesses): files with no limit on the
  charger or at half the battery and above, about 100 MB a session down to a
  fifth, and below a fifth 25 MB of recordings alone; the screen kept on while
  the switch shares or a card waits, up to ten minutes, never below a fifth. A
  recordings card goes ten minutes after its teammate leaves range.

What was built, the security review and the field records that tune the
numbers are docs/nearby-sync-plan.md 15.24.

Reverse if: people ignore the cards and recordings between iPhones and Android
phones wait for days (the field records' `cardsRecordings` against
`waitingMine`), the screen kept on for cards or the battery tiers drain phones
(`awakeWorkMin`, `limit`, the battery fields), teams let the window lapse
because nobody taps Keep sharing, or the hotspot made for a tap is abused
(`hostedForRun`).

Amended (2026-12-10, Carl Sauder): Connect is for a phone that never answered,
and a teammate that answered and then stopped for a while no longer counts as
one. A phone's salt turns every four to six minutes and at each start of Find,
and its echo goes with it. A teammate listening in bursts at "Up to date" (six
seconds a minute), or in a session with another phone, echoes the new salt
only when it next listens. The minute before the tap counted from when the
teammate was first heard, so the card, and the header's "needs you", came at
once for a teammate met minutes before and went with its next echo, as in
Carl's test with two Android tablets. Now a teammate that echoed this phone in
the run still shows, and is offered the tap only after `tapAfterLapseMs` (five
minutes, a starting guess) with no echo; one that never echoed waits a minute
as before. Only an echo or a tap connects, as before.

Amended (2026-12-11, Carl Sauder): the Local Network check that turning the
switch on runs, and that each room runs as it starts, looks over Apple's direct
Wi-Fi as well as the Wi-Fi network the phone is on, under a name made as a
link's is. The audit of that day found that a phone on no Wi-Fi network had
nowhere to see its own service, so the answer stayed not known and two iPhones
kept off direct Wi-Fi under the switch
(docs/decisions/2026-12-11-nearby-links-end-sooner-and-ask-less.md). Not yet
seen on a phone.

Amended (2026-12-16, Carl Sauder): a full-speed share also starts from "Download from Sam's phone" on the Map, where a session with Sam left the save's files waiting for this phone's tap. The person's tap on Download counts as a card's tap. The share records its card as `recordings` (docs/decisions/2026-12-16-an-iphone-calls-an-android-and-a-save-starts-the-fast-share.md).

Amended (2026-12-21, Carl Sauder): the recordings card also asks the person to check Wi-Fi, where before it said nothing. In Carl's test two iPhones shared the changes and the recording stayed behind, with nothing on Share nearby to say why: Wi-Fi was off, an app on an iPhone cannot read that, and between two iPhones no tap alone brings a link up, so there was no card. Now, when recordings wait, no tap alone would help and an iPhone is one of the two, the card says to check that both phones have Wi-Fi on and to tap Share recordings on both. And a tapped share meets each teammate it is for once, whatever the two last finished with: the session that left the recordings behind had counted the pair as finished, so a tap within days of an earlier one could meet nobody. Under the switch alone the two still do not try again by themselves, since the phone cannot tell that Wi-Fi came on. Not yet seen on a phone.

Amended (2026-12-21, Carl Sauder): a tapped share goes on trying while recordings wait, and ends once the phone has internet. In Carl's next test, two iPhones both sharing at full speed took a long time to bring one recording across. A share met each teammate once, so when direct Wi-Fi did not come up in that one try, nothing tried again. Now, while a teammate the share is for has recordings that wait for want of a Wi-Fi link no tap alone brings, the room meets them again after ten seconds, then twice as long each time up to a minute, until the recordings are across or the share ends. It does not say "Up to date" meanwhile. The switch alone still does not try again by itself. The share's card also stayed for up to ten minutes after both phones were online, with the radios long off: a share now ends with its room, a minute after the internet comes back, or when a session still under way then finishes, and its card goes as soon as the phone is online with no session under way. Not yet seen on a phone.

Amended (2026-12-22, Carl Sauder): two iPhones no longer wait for a tap to share recordings, and what an iPhone needs from the person is settled when Share nearby is turned on. Carl reinstalled LangQuest on one of two iPhones, and both then had to tap Share recordings, under a dot on the header's button that a person must notice and understand. An iPhone used Apple's direct Wi-Fi under the switch only once it knew that Local Network was allowed; a reinstall forgets that, a look with Wi-Fi off cannot tell, and a phone whose page missed the question was never asked again. Now an iPhone uses direct Wi-Fi once the question was asked, unless it was refused: not known counts as yes, since iOS has nothing more to ask and a try that cannot work ends by itself. The question comes as soon as the switch is on and Bluetooth is allowed, however that came about, or as sharing first starts where the page never got to ask, and sharing waits for the answer. A refusal, or an answer the phone cannot tell, is said on Share nearby at once, before any recording waits. The cost is a few seconds of trying direct Wi-Fi in a session where Wi-Fi is off on one of the two. Three taps stay, because nothing can ask them ahead: iOS asks each time before an iPhone joins an Android's Wi-Fi, Keep sharing renews the 14-day window, and Connect is for a phone that never answered. Not yet seen on two phones.
