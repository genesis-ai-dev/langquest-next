# The ops dashboard says when Claude's plan is used up, and sends nothing Claude would lose

Date: 2026-12-21 · By: Carl Sauder · Status: accepted

Reason: on 2026-12-20 the week of the Frontier Claude plan was used up. The
dashboard did not say so: the hourly reading said only "No reading: Claude
Code stopped (exit 1)", the watch failed every 15 minutes, and a tap on a
card ("merge it", an instruction) was answered "Claude wrote no fix" and had
to be sent again after the week started again. Carl: "when the Claude
account has hit a usage limit, the dashboard should indicate that. Plus, all
the dashboard buttons/actions that use Claude should either be disabled or be
stored in a way that will cause them to be acted on automatically when
Claude limits are reset."

- **A full plan is a reading.** While a window of the plan is full Claude
  Code refuses the hourly question (`status` "rejected") and names the window
  and when it starts again. `scripts/claude-plan.mjs` `readingOf` reads that
  as the window 100% used. It also keeps, for each window, the newest number
  any event of the session gave: before, the last event won, and the last
  event of a refused session has no number. `status` goes to the page
  (`sources/claudePlan.ts`). When a session gives no reading, the run's log
  says what kinds of lines Claude Code printed (`shapeOf`, names only), so a
  new shape of the event can be read from the log.
- **Every page says it.** One line under the top bar (`pageLimit.ts`
  `claudeLimit`, `limitSaid`): which window is full, when it starts again,
  what is kept and what is off. With both windows full it lasts until the
  later one starts again. The Overview's row under Needs you stays.
- **Kept, where the workflow keeps it.** A question from Ask Claude and a
  line marked resolved wait in the database, and each run of
  `card-questions.yml` takes them again until Claude answered
  (`scripts/card-questions.mjs` `finalAnswers`). They stay on, and the answer
  to a tap says Claude takes it after the plan starts again.
- **Off, where the workflow would lose it.** An instruction or a choice on a
  user issue ("merge it" too), an instruction on a video, its Try again, Fix
  it and a suggestion accepted for a change Claude makes are taken once: a
  run that cannot start Claude answers them with no work done. Their buttons
  are off until the plan starts again (`CLAUDE_OFF`), and `perform()` sends
  none (`claudeHolds`), so the words stay in the box.
- **Only on a reading young enough.** A reading over 3 hours old holds no
  button (`LIMIT_TRUST_H`): the plan may have been filled again, and a button
  that is off with no way around it is worse than a tap sent again.

Not chosen: keeping the instructions too. That needs the watch and the video
review to ask the plan before they start Claude and to leave what waits
untaken, as the merge checks do
(`2026-12-15-a-merge-check-proves-the-fix-before-it-closes.md`); it is a
change to the agent team's workflows, not to the dashboard. Not chosen: an
alert line for a full plan, because every line becomes a Linear issue through
the watch (`2026-11-21-the-overview-shows-the-frontier-claude-plan.md`).

Reverse if: the workflows leave an instruction untaken while the plan is full
(then nothing is lost and no button need be off), or Claude Code stops
saying which window is full.

Amended (2026-12-21, Carl Sauder): the workflows now leave what waits
untaken while the plan is full
(`2026-12-21-work-waits-while-claudes-plan-is-full.md`), so the second
reason to reverse came true the same day. No button is off any more:
`CLAUDE_OFF`, `claudeLoses`, `claudeHolds` and the check in `perform()` are
gone. The line under the top bar stays, and says that everything sent to
Claude is kept and taken when the plan starts again. "Kept, where the
workflow keeps it" was not true of a question when it was written: each run
that took a question counted one of its two tries, so a question was spent
after ten minutes of a full plan. The gate in `card-questions.yml` makes it
true.
