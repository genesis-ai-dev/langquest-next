# The stage map lists what waits at a stage, and shows stuck work when a person asks

Date: 2026-12-24 · By: Caleb Koster · Status: accepted

Reason: Caleb wants issues and videos in and out as soon as possible. The map
gave each stage a count, but not which issues wait, which run takes them, which
are old, or which go around the same stages and waste tokens.

Decided:

- **A press on a stage opens its list first, and its settings second.** From
  the list, an issue opens the way it went, and a video its window.
- **The signs of stuck work are behind one button, "Show throughput", off at
  first** (Caleb: they "should only be shown if 'show throughput' is toggled
  on"). The list of a stage is always there.
- **Darker is worse, from green to red, with no browns.** While the signs show,
  the color of a kind of stage is only in its small icon, so that one color
  never means two things.
- **A thick line is much work; its color is the share that came back.** With
  thickness for the returned work only, a busy line looked like a quiet one.
- **The next runs come from the fix team's own order and limits**, held to
  them by a test, so that the page never promises a run that does not come.

Rejected: a heat map of the whole screen and a queue that fills its box. Both
were shown on real data; the first hides which stage is which, and the second
needs a limit for each stage, which most stages do not have.

Reverse if: the team leaves "Show throughput" on all the time (then it is the
normal look of the map), or nobody opens the list of a stage.
