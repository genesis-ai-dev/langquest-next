# Two phones that share nearby stop after three minutes of files when a third waits, and each phone says and asks for what is true during the session

Date: 2026-12-23 · By: Carl Sauder · Status: accepted

Reason: in Carl's third offline test (2026-12-24 UTC, two Android phones and an iPhone, 4.5 GB in 3,200 files) everything
arrived, in 49 minutes, and it did not look stable. One pair shares at a time, and for as long as it has files, so of any
three people one or more saw nothing happen: two of the three phones went 12 and 40 minutes with nothing arriving, phones
were told `busy` 60 times, and people stopped and started sharing nine times. Carl asked whether the feature is stable
enough with more than two devices, and for tests that say how it will behave. A room of simulated phones that runs the
app's own code (docs/fleet-simulation.md, Rooms) replayed the test within 5 minutes of its length, and each rule below was
tried in it, with and without. Chosen:

- **A turn is three minutes of files when somebody waits** (`turnMs`), counted from the first file. The pair ends its
  session done, the phone that waited goes next, and the pair meets again for the rest. A pair with nobody waiting is
  never cut, nor is a join.
- **An iPhone that waits counts as waiting.** It leaves an Android to connect to it, so nobody turned it away: a phone in
  a session counts one it hears that has something new for it, and an iPhone calls the Android back to it by name.
- **A phone that waits is told so, for as long as it waits** (`busyWaitMs`), where the room said "Up to date" to a phone
  that lacked a whole book.
- **A phone in a session listens now and then** (`lookUp`), once its files go over Wi-Fi, so one that comes later can
  say that it waits. The rule that a phone dials only a teammate that has echoed it (docs/nearby-sync-plan.md 5.12) stays.
- **A phone asks again in the same session** for what it has come to want since the files began (`lookAgainMs`).
- **A file has the time its size needs** (`fileSlowest`), not ten minutes, before the session counts as stalled, so a
  person who walks off does not hold the rest of the team.

In 12 simulated rooms of each kind, the longest a phone waited fell from 18.6 to 4.4 minutes with three phones and a whole
book, from 17.5 to 6.1 with five, and from 12.7 to 6.0 in the replay (the middle room). The whole takes about as long as
before. When a person walks off mid-file, the slowest rooms in ten finish in 13 minutes, not 22.

The cost, taken knowingly: more, shorter sessions ask an iPhone's owner to join a network more often, 9 times against 4
in the replay, since iOS asks for each new network. Five-minute turns save one to three of those questions, and every
phone in the replay then waits over five minutes at least once, against 64%, so three were kept.

Not chosen: one phone that serves several at once, which is the only thing that would make the whole much shorter with
five phones or more, and is a far larger change to the sessions and the radios; and dialing a teammate that has not echoed
this phone, which would make waiting phones quicker to find and weakens a rule kept for security.

What was built is docs/nearby-sync-plan.md 15.33.

Reverse if: a real test with three phones or more shows turns that cost more than they give (links that take long to come
up again, or iPhone owners who stop answering the Join question), phones that listen during a session slow its files, or
one phone comes to serve several at once, which would make turns pointless.
