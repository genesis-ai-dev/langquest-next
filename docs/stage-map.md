# The map of the videos and the issues

Kind: reference

The page **Videos and issues map** of the ops dashboard (`#stages`,
`docs/admin.md`) shows every stage a tutorial video or an issue of the app
goes through, with what waits at each stage now. An admin can change the map
as a draft, by hand or by telling Claude. A draft is a plan: nothing on it
changes the real process
(`docs/decisions/2026-12-23-the-stage-map-is-a-page-the-team-can-change.md`).

```
 apps/admin/map/ ──npm run build:map──► src/generated/stageMapPage.ts
                                              │ /ops-dashboard/stage-map-<version>.js
                                              ▼
 diag.ops_stage_map() ──► sources/stageMap.ts ──► the map in the browser ──► OpsActions map-save ──► ops.map_drafts
 GitHub, tutorial places ─┘  (which stage)          │        ▲                                       ops.map_versions
                                                    ▼        │ answer, tool calls
                                        POST /ops/api/mapchat (mapChat.ts) ──► the Claude API
```

## The parts

| File in `apps/admin/map/` | What it owns |
| --- | --- |
| `model.ts` | the six kinds of stage and their settings, exits, groups of rules, areas, own kinds, and which lines are allowed (`refusal`). No drawing |
| `today.ts` | the map of the real process, written by hand. Change it in the pull request that changes the process |
| `checks.ts` | what is wrong with a map: circles that never stop, work that never ends, work with no limit of tries or tokens, long waits |
| `steps.ts` | the 19 steps that change a map. Claude's chat and the suggestions use only these. All steps of a change work, or none does |
| `shape.ts`, `route.ts`, `spread.ts`, `arrange.ts` | the lines: their shape, their own way, side by side, and the places of the stages |
| `view.ts`, `hand.ts`, `drawing.ts` | what is drawn; the mouse, the finger and the keyboard; a line while a person draws it |
| `editor.ts` | the state: the map, what is selected, undo. `commit` is the only way a person's change goes in |
| `panel.ts`, `stageForm.ts`, `menus.ts` | the side panel, its form for a stage, the tool bar and the menus |
| `drafts.ts`, `ideas.ts`, `builtIn.ts` | drafts with their versions; suggestions a person accepts or rejects |
| `replay.ts`, `moves.ts`, `walk.ts` | the last 72 hours as dots along the lines; one issue followed by hand |
| `chat.ts`, `prompt.ts` | the talk with Claude in the page; what Claude knows and its two tools, which only the Worker sends |
| `host.ts` | all that the page around it gives: numbers, drafts, Claude. A test page can give others |

The map lives in a shadow root, so its styles and the dashboard's never
meet. The dashboard's page refuses `style=` in HTML (its content security
policy), so a color is a class (`c-blue`) and a place is set by script. It
loads only when a person opens the page. After a change in `apps/admin/map/`,
run `npm run build:map`; the `pre-commit` hook does it too, and
`scripts/stageMapPage.test.ts` fails when the built file is behind.

## Lines

A line is flat and upright parts in turn, and `shape.ts` keeps one number
for each part, its place. So a line has no points it must come back to, and
`withoutLoops` cuts any circle that is left. A line works as a wire does in
LabVIEW:

- A new line finds its way round the stages, with few turns and crossings
  (`route.ts`, A* on the places where a line may turn). Lines to one stage
  join.
- After that it keeps its shape. When a stage moves, only the parts beside
  it get longer or shorter (`stretched`). A line that cannot fit any more
  finds its way again.
- While a person draws, a press sets a corner, the space bar changes the
  way it turns, `A` stops the automatic way, Shift and a press take the last
  corner back, and Escape stops.
- One press selects a part, two the line, three all lines that join it.
  A part moves with a drag or the arrow keys. "Clean up" finds a new way for
  one line, and "Arrange" places a whole area.
- An exit with no line is a stub with a red ×.

## The numbers and the replay

`diag.ops_stage_map()` gives facts, one row for each issue. The rules that
say at which stage an issue is are in `apps/admin/src/sources/stageMap.ts`:
`stageNow` for now, `stageAfter` for each step of the past. Videos use the
places the job already writes (`diag.ops_tutorial_places`). When a rule of
the process changes, change `stageNow`, `stageAfter` and `map/today.ts`
together; `apps/admin/test/stageMapSource.test.ts` holds their stage ids
together. Issue numbers and counts leave the database, no title and no name.

## Drafts

`ops.map_drafts` holds each draft and `ops.map_versions` its versions, for
all admins. `ops_map_save` answers `changed` when another person saved after
the version this one started from; the page then keeps the later work as a
draft of its own. A draft keeps its last 100 versions and every version with
a name. Saving goes through the app Worker's `OpsActions`
(`apps/web/worker/mapActions.ts`), as every change on the dashboard does.

## Claude in the chat

`POST /ops/api/mapchat` takes the talk and streams one answer. The Worker
adds the instructions and the two tools (`change_map`, `suggest_map`), so
the key serves this page and nothing else. The page runs the tools and sends
the results back, at most 8 times for one question. A change of Claude's is
one step of undo. The talk stays in the browser: neither our database nor
our logs keep it. The logs keep the count of tokens.

- The key is `ADMIN_ANTHROPIC_KEY` (`docs/admin.md`, Tokens). Without it the
  chat says so, and all other parts work.
- Each person can send 40 messages a minute (`CHAT_RATE_LIMIT`).
- The model is Claude Opus 5.6, whose terms keep a talk 30 days at
  Anthropic. When its safety check stops an answer, another Claude model
  answers in the same call.
- What goes to Anthropic is the map, its counts and the admin's words. No
  data of the app's users is in it.

## Tests

`apps/admin/test/stageMap.test.ts` (rules, checks, steps),
`stageMapLines.test.ts` (no line crosses a stage or itself, whatever a
person moves), `stageMapSource.test.ts` (stages and moves from facts),
`stageMapPage.test.ts` (the page, its policy, the chat's answers),
`apps/web/test/opsActions.test.ts` (saving) and `server/stageMapSmoke.sql`
(the database's functions).
