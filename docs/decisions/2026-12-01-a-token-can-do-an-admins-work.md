# A token can do an admin's work: languages, content templates, review flows, reference material and key words

Date: 2026-12-01 · By: Caleb Koster · Status: accepted

Reason: extends 72 and 79, which let a token write reviews, releases and
external values only. Caleb asked for the API to do what an admin does in the
app, so a partner's planning tool or an AI agent can set a language up and
keep its key words without a person tapping each screen (2026-11-30). He
chose five areas to build now: languages, content templates, review flows,
reference material and key words (the last after the key word fields and the
shared key words of 2026-11-30). People (members, roles, invites, who is on a
check) and the organization's own name and license wait. On how a token gets
these powers, when it ends, AI agents and the order of work he gave no answer,
so the build follows what was recommended to him, and the breakdown he reads
before the merge names each choice. Chosen (`docs/agent-api.md`, Admin
controls):
- **The changes are the events the app writes.** No event is new. Each
  operation reads the fold and says which events bring it to what was asked,
  made by core's own commands wherever it has one (`commands`,
  `selectTemplateSpecs`, `checkShowsSpecs`; `apps/web/worker/agent/adminBuild.ts`),
  so a change through the API and the same change in the app cannot mean
  different things. A change names only what differs, so asking twice for
  what is already so writes nothing.
- **Five scopes, one for each area**: `manage:languages`, `manage:templates`,
  `manage:flows`, `manage:reference`, `manage:key_words`. Each event needs the
  scope of its area; a library item's follows its kind (`adminScopes.ts`).
  Reading settings, the library and key words needs `read` or any of the five.
- **A token is still never more than its person** (72). Anyone can make a
  token for the part of this they can do in the app: an admin for all of it, a
  translator for key words and the questions of a check. `/connect` offers a
  person only the scopes they can use. Every event is checked against what its
  person may do on the day, so a token outlives neither a role nor a
  membership. A change is recorded as that person, from the device
  `api-<token id>`, which is how anyone tells it from their phone's.
- **The database decides, through a door of its own.**
  `append_events_for_token` (migration `20261201010000_api_admin.sql`,
  `server/apiAdminSmoke.sql`) checks that the token is live, holds the scope
  of each event and reaches its language, then appends with `append_events`,
  which checks the person (`may_emit`). It keeps for a token what
  `append_events` keeps for people and skips for the server: an event's size,
  ids that name their author, the stream an event belongs on and the
  account's allowance for a day (115, 116, 152, 169). One call is written
  whole or not at all. The Worker checks the same things first, only to refuse
  in plain words (`admin.ts`); a revoked token stops at the database at once,
  though the Worker remembers tokens for a short time.
- **A token that can change settings ends.** 90 days when no end is named, a
  year at most, held by a check on `api_tokens`. Such a token can change every
  language's setup, so one that leaks must stop by itself. Tokens that only
  read or review still need no end.
- **What every language shares needs a token that reaches every language**:
  the library, clusters, a new language, shared key words and the fields of
  every language's key words. A token for some languages changes those
  languages only.
- **A request can be sent twice.** `Idempotency-Key` names a change; event ids
  are made from the token, the key and what each event says, so the same
  request with the same key writes nothing twice. A change of more than 400
  events (a content template's passages) is written a page at a time, the
  organization's events first; when it stops part way the answer is
  `partly_written` and names the key that finishes it. 79 rejected a key from
  the caller for values, where a retry writes the same; a new language or key
  word is something new each time.
- **One table of operations** (`adminOps.ts`): the HTTP routes, the OpenAPI
  document and the MCP tools are made from its rows, and a request is checked
  against the same JSON Schema the document serves (`adminSchemas.ts`), with a
  misspelled field refused. An AI agent gets these tools under the same
  rules as any app: its token's scopes, its person's privileges.
- **Nothing is deleted.** A library item is put away, a passage or book is
  hidden, a shared key word is archived, as in the app. Hiding a book hides
  its passages, since the app never leaves passages shown in a hidden book.
- **An organization with no language yet** lists on `/connect` for whoever can
  set something up in it, so its admin can make the token that adds the first
  language.
- Limits: the 600 writes an hour of 72, 60 library documents an hour, 4 MB a
  document, 200 entries in one list of a request.
Not built, and why: spoken examples of a key word and audio in reference
material (the API takes text; files need the upload path a voice note uses);
copying or following another organization's library item; a change feed for
settings (101's names passages only). Reviews, releases and external values
keep the paths of 72 and 79.
Rejected: one endpoint that appends any events a caller sends (the caller
would own ids, clocks and the invariants the commands keep); a token of the
organization with no person (every write needs an author in the privilege
model, as 72 found); a new event that records each API change (the device id
already names the token); one `manage` scope for everything (a tool that
keeps key words should not be able to add languages).
Reverse if: partners need changes with no person behind them (then service
accounts, with their own privileges); a token leaks and a year proves too long
(then a shorter life, or approval of each change in the app); API changes fill
an organization's stream faster than phones can pull it (then limits by
stream, or a draft a person publishes in the app); or admins want the API to
do what the app does not (then the app gets it first).

Amended (2026-12-28, Caleb Koster): the API also takes pictures, videos and audio for the library, and many documents at once; a token stores 5,000 documents an hour, not 60 (docs/decisions/2026-12-28-the-api-takes-files-and-whole-sets.md).
