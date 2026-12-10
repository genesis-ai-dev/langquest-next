# Core builds every event, for every caller, and answers in keys, not English

Date: 2026-12-10 · By: Carl Sauder · Status: accepted

Reason: core had commands for a language's events but none for the
organization's, so the app, the Worker's admin API and the library seed each
built organization events by hand: the cluster rule was written twice, word
for word (`clusters/model.ts`, `adminBuild.ts`), the library's publish three
times, a language's listing twice with a different default for its reading
language, and the admin API alone checked a change against the fold before
writing it, so the app wrote a rename or a sharing change that changed
nothing. Copies like these drift: the API and the app could make the same
request mean different things. Now `packages/core/src/orgCommands.ts` builds
every organization event more than one caller writes (the organization's
name, license and removal; languages; clusters; the library's items,
versions, sharing, archive, following and pins; recommendations; shared
words, their language names and the organization's key-word fields). Each
reads the fold, or none for a caller that has none, and returns the events
that bring it to what was asked, so asking twice writes once, the rule the
admin API already kept. Callers keep their own refusals (the API's 404 for
a language it does not know) and give each event its id and clock, so the
seed's content-hashed ids and the API's retry-stable ids did not change. The
events the Worker alone writes for outside callers (a review given by link
or token, a release, a third-party value) are built by
`packages/core/src/outsideWrites.ts` for the same reason: what an event holds
is decided where the others are. Events only one place builds and that need
no fold (founding an organization, a role, membership with its Undo, shared
words' recordings and rows) stay with that caller (`docs/ux/demo-parity.md`).

Reverse if: an organization event needs something core cannot hold (a
server answer, the time), or callers start passing a fold they do not have
only to satisfy the signature; then that event's builder goes back to the
caller that has what it needs.
