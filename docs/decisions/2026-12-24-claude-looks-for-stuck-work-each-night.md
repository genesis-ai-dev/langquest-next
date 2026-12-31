# Claude looks for stuck work each night, and its warnings change nothing

Date: 2026-12-24 · By: Caleb Koster · Status: accepted

Reason: Caleb wants "a claude agent" to "look at the process and the history of
each issue and make warnings/recommendations accordingly". The signs of the map
show where work is stuck, but not why: one issue had 40 tries, and only its
history can say what each of them ended with.

Decided:

- **One look at all of it each night, and when a developer presses "Look
  now".** One look sees that ten issues are stuck for one reason, and costs one
  session of the team's Claude plan. A look at each issue on its own would cost
  the most on exactly the work that already costs too much.
- **A script reads the facts, and Claude gets them as a file.** Claude has no
  production reads, no web and no key, so nothing in an issue's title can make
  it read or send more.
- **A warning only advises.** It does not stop, start or change work: a person
  decides, or changes the flow on the map.
- **It says at most 12 things, and an empty list is a good answer.** A long
  list is one more line of work that waits.
- **The warnings show only while "Show throughput" is on**, as all signs of
  stuck work do (`2026-12-24-the-stage-map-shows-stuck-work-on-request.md`).

Rejected: a look each three hours. The history of an issue changes a few times
a day, and most looks would say the same again.

Reverse if: people do not act on the warnings for a month, or the warnings
repeat what the numbers on the map already say.
