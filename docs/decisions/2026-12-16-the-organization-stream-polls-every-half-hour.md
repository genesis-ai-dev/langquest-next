# The organization stream polls every half hour while its channel is up

Date: 2026-12-16 · By: Carl Sauder · Status: accepted

Reason: once the fleet ran the app's own sessions (decision of 2026-12-15),
it showed the organization stream pulled nearly as often as the language:
in `normalDay`, 20,977 organization syncs in a week against 24,976 of the
language, for 21 organization events (`docs/fleet-simulation.md`, What it
found). Carl asked for that cost to be cut. Each phone's `OrgSession` has a
`SyncScheduler` of its own, with the language's fallback poll of five
minutes while the realtime channel is up, so nearly every organization
sync was a poll that found nothing.

What brings a change to the organization's memberships, roles, languages
and library to a phone does not need that poll. A poke on the
organization's channel brings it at once; every member may hear that
channel (decision 117). The channel coming back up syncs at once, and so
does the app waking: coming to the screen, or the network returning
(decision 90). The poll only catches a poke lost on a channel that stayed
up. So `OrgSession` now polls every half hour while its channel is up
(`ORG_LIVE_POLL_MS`). Half an hour is the same ceiling decision 90 gave
the safety-net poll with no signal. The language keeps its five minutes.
A channel that is down keeps the one-minute poll on both streams, since
that poll then carries the changes.

In the fleet's nightly scenarios:

- **`normalDay`:** organization syncs went from 20,977 to 5,104. All pulls
  the server answered went from 41,907 to 25,931 (38% fewer).
- **`membership`:** organization syncs went from 6,892 to 1,189. Work
  refused while its person was off the team still reached the server
  within a minute of their being put back.
- **`orgWeek`:** organization syncs went from 4,615 to 3,362, a smaller
  cut because its apps are closed most of the day.

Other counts moved by a few in a thousand: a phone's sync at another moment
moves when its person acts, as with the snapshot rule's runs
(`fleet-baselines.md`).

Not chosen: the language's pull telling the phone where the organization
stream is, so that the organization stream is pulled only when it has
moved. A phone would hear of a change as soon as with the five-minute poll,
with no organization polls at all. But it changes what `pull_events`
answers, which takes a new function on the server, deployed apart from the
apps, to save the 4,000 or so organization syncs a week still left in
`normalDay`.

Reverse if: a change to the organization reaches phones whose channel is
up only on the half-hour poll, that is, pokes are lost on channels that
stay up. Then shorten the poll, or have the language's pull say where the
organization stream is.
