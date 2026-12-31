# An iPhone is asked to join one Wi-Fi Direct network a session, has a minute to answer, and is told to expect it

Date: 2026-12-23 · By: Carl Sauder · Status: accepted

Reason: extends docs/decisions/2026-12-11-nearby-links-end-sooner-and-ask-less.md
and docs/decisions/2026-12-08-share-nearby-is-one-switch.md. In Carl's test of
2026-12-23 two Androids and an iPhone shared Genesis and Exodus with no
internet, and the iPhone asked to join an Android's Wi-Fi network several
times. iOS asks its person before each network an app joins. One session could
ask three times: for the Android's Wi-Fi Direct group at 5 GHz, for the group
on any band, and for its hotspot. Each question had 25 seconds, which went by
while a person read it or looked at the other phone, and the next question
then came for a new network. The records of the test's three links with the
iPhone show the first group working twice, and in the third both groups
failing and the hotspot working. So a second group added a question and
brought nothing. Nothing on the screen had said that a question would come.
Carl chose:

- **One group, then the hotspot.** Between an iPhone and an Android that both
  say `one-ask`, the plan has one Wi-Fi Direct attempt. An Android that cannot
  make the group at 5 GHz makes it on any band before anyone is asked.
- **A minute for each question** (`askMs`), in place of 30 seconds an attempt.
- **The screen says so first**: when the iPhone asks, tap Join, and it asks
  each time the phones connect.
- **Fewer sessions**, so fewer questions: a guide's files come in the session
  that brings the guide (the amendment of the same day to
  docs/decisions/2026-12-07-a-session-sends-the-work-first-and-the-library-last.md).

Not chosen: one name and passphrase for an Android's group at every meeting,
so that iOS might join it again with no question. Apple's documentation does
not promise it, no phone has shown it, and a name that stays the same marks the
phone to anyone near. It needs a test on phones first.

What was built is docs/nearby-sync-plan.md 15.31. It is JavaScript only, and
both phones need it; with an older phone the plan and the times are as before.
Nothing here was run on phones. What it costs: where nobody answers, the phones
go on over Bluetooth after two minutes, where it was a minute and a half, and an
iPhone that cannot hear a 5 GHz group goes to the hotspot without trying the
other band.

Reverse if: iPhones reach the hotspot attempt often where the group on any band
used to work (then the one group is on any band, or the second comes back);
sessions with iPhones often end or are walked away from in the two minutes
nobody answers (then a shorter `askMs`); or people still do not know what to do
when the question comes.

Amended (2026-12-23, Carl Sauder): the two minutes are now only for a question
nobody answers. In the next test that day the iPhone's joins failed within
seconds, and both phones still waited out the minute of each, because only the
one that failed knew. A phone whose side of an attempt is over now says so
(`no-link`), and whichever of the two makes the next network, or stays on
Bluetooth, goes on at once. A phone from before ignores the message, and the
two wait as they did. And no network is made for nothing: a new person's phone
that only looks for someone to finish its starting copy stays on Bluetooth with
a phone that gives none, which every iPhone is
(docs/decisions/0256-iphones-share-nearby-the-advert-goes.md), so its person is
not asked.
