# SQL validation is one function per family of events

Date: 2026-12-10 · By: Carl Sauder · Status: accepted

Reason: the server checked each event with two whole functions,
`validate_payload` (about 490 lines) and `event_privilege` (about 110), so
every migration that added or changed one event's rule restated the whole of
them: `validate_payload` in 32 migrations and `event_privilege` in 27. When
two branches each restated one from the same base, the branch that merged
later dropped the other's rule without a word. `scripts/record-parity-sql.ts`
caught that only for event types its fixtures cover, and in the week before
this it happened three times (commits 56e7eb75c on 2026-12-03, 75b1f3ccf on
2026-12-07, and 04aa52143 on 2026-12-09, which had dropped
`v1.VideoDownloadsSet`'s rule). Now each hands an event to one function per
family of events, `_validate_payload_<family>` and `_event_privilege_<family>`,
grouped by what the events are about: org (11 types), languages (8),
key_terms (27), library (6), passages (5), flow (10), recordings (8), reviews
(9), reference (11), files (3) and log (2)
(`supabase/migrations/20261210091800_validation_by_event_family.sql`). A
family answers null for another family's type, as the whole function did for
a type it did not know, so `validate_payload` and `event_privilege` are a
`coalesce` of their families and name no event type. A change to an event
restates only its family's two functions, and two branches collide only when
they change the same family. Both kept their signatures, attributes and
grants; the family functions are not granted to API roles, since only
functions that run as their owner call them. The families' bodies are the
old branches moved unchanged, and every one of 584,676 pairs of an event type
and a payload (each payload of the parity check under each type) got the same
answer from the old functions and the new. `scripts/sqlValidation.test.ts`
fails when a later migration puts an event type back in either of the two,
when one does not ask every family, when a type is in two families, or when a
type's privilege is in another family than its validation; the parity check
fails when a family answers null for every row it holds. A valid event now
takes eleven function calls to validate instead of one: about 15 µs instead
of 10 on a laptop, under 3 ms more for a push of 500, which is small beside
the inserts that follow.
Reverse if: validation shows up in the time a push of 500 events takes, or
branches still drop each other's rules within one family; then split that
family further, or keep the rules as rows that one function reads.

Amended (2026-12-10, Carl Sauder): `validate_payload`, `event_privilege` and `role_may_emit_event` are no longer granted to API roles either (`20261210143000_validation_not_for_api_roles.sql`). Keeping their grants while their families had none left a signed-in caller a function that only answered "permission denied"; only functions that run as their owner, and the parity check, call them. `server/surfaceSmoke.sql` holds it.

Amended (2026-12-10, Carl Sauder): the three other lists by event type are split the same way, into the same families: `_org_event_types` (the organization stream's types, restated in 8 migrations), `_entity_key` (the entity a creating event names, 4) and `_event_files` (the files an event names, 4), each now asking `_org_event_types_<family>`, `_entity_key_<family>` and `_event_files_<family>` (`20261210143100_event_lists_by_family.sql`). The old functions and the new gave the same answer for each of 565,722 pairs of an event type and a payload, and `_org_event_types` the same array. `_org_event_types` is no longer granted to API roles, as its families are not. `scripts/sqlValidation.test.ts` holds all five, and also fails when an event is in another family in one of them than in `validate_payload`. `append_events`, `_api_admin_scope` and `may_emit` stay whole.
