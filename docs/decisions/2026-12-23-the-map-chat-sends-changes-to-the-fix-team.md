# The chat on the map can send a change of the page to the fix team

Date: 2026-12-23 · By: Caleb Koster · Status: accepted

Reason: an admin asked the chat on the map to highlight the videos that are
not on YouTube, and it could only answer that it cannot. Caleb: "Why is it
that you can do it but the dashboard agent cannot?" The chat has only the
tools of the map on purpose: a person waits for it, and its machine must not
be able to change code or read data. He said yes to a button that sends such
a request to the agents that can.

Decided:
- **The chat writes the request, a person sends it.** Claude's tool
  `ask_team` only shows a card with a title and a text. The button "Send to
  the fix team" on the card sends it. Claude cannot press it.
- **It becomes an issue and an instruction** (`apps/web/worker/teamAsk.ts`),
  in the person's name, for the agent team of `docs/agent-team.md`. The run
  starts at once. No new table and no new agent.
- **A person says yes before the change merges**: the rule for a fix that
  follows an instruction (`gate` in `scripts/agent-team.mjs`).
- **The card shows the status** that every chat of the dashboard shows
  (`apps/admin/src/pageWork.ts`), then Claude's answer with the pull request
  and the issue's card, where a person merges it.

Considered: more tools for the chat itself (code, a shell: a run of 20 to 40
minutes in a chat, on a machine that a person's words steer); an issue with
no instruction (it waits behind the others, and its change can merge with no
person); only telling the person to write the issue (what the chat did first:
three steps by hand).
Reverse if: most requests sent this way are ones the team cannot do.
