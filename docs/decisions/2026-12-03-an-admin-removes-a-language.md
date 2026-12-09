# An admin removes a language, and can restore it

Date: 2026-12-03 · By: Caleb Koster · Status: accepted

Reason: Caleb asked on 2026-12-03 for language removal beside the
organization removal of the same day
(docs/decisions/2026-12-03-an-admin-removes-an-organization.md). It follows
that pattern: reversible, and nothing is deleted. Before this, a language
once added stayed in every list for good.

What was chosen:
- One new organization event (core `org.ts`, migration
  `20261203230000_language_removed.sql`): `v1.LanguageRemoved` { languageId,
  removed }, a register per language, later clock wins, so a restore is the
  same event with `false`.
- Whoever may add a language may remove or restore one: Manage structure at
  org scope (Organization Admin, Coordinator). A role at the language's own
  scope, such as a Language Lead, does not reach it: removing a language
  takes it out of the whole organization's lists, as adding one puts it in.
- Nothing is deleted or locked: the language's stream, its people and their
  work stay, work in it still saves, and a restore brings it back as it was.
- The language's page has a bin beside the pencil. It asks first, on the
  sheet that asks before anything is deleted (`ConfirmDelete`), with its
  progress and people and where Restore is.
- Manage leaves a removed language out of Languages, its count and its
  progress, and lists it under Removed (n), with who removed it and when,
  and Restore. Map's list of languages leaves it out too.
- While the open language is removed, the top of the app says who removed
  it, with Restore for whoever may. A phone opens a removed language only
  when a screen names it, or when it is the only one the person may open.
- Find your organization and Explore leave a removed language out
  (`language_visibility.removed`, kept from `language_removals` by a
  trigger). Its own listing setting stays, so a restore lists it again.
- The API's PATCH /languages/{languageId} (MCP `update_language`) takes
  `removed`, and its settings say `removed`, under `manage:languages`.

Not chosen:
- Deleting the language's data: memory's rule is never to drop data without
  asking, and a restore must give it all back.
- Letting a Language Lead remove their own language: a removal changes what
  the whole organization sees, so it stays with the people who add languages.
- Leaving it out of the organization's export, reports and the Worker's
  folder: those still read every language (`orgLanguages`); the lists
  people pick from read `liveLanguages`.

Reverse if: removed languages pile up and their people keep working in
them, or someone needs one gone for good (then a later step deletes after
asking).

Amended (2026-12-04, Caleb Koster): a cluster's page leaves a removed
language out too, of its list, its count and its progress together, and so
does the count beside each cluster on a language's cluster sheet
(`liveClusterLanguages`, `apps/mobile/src/clusters/model.ts`). Removing a
language does not take it out of its clusters, so a restore lists it on its
cluster's page again. Caleb asked for this on 2026-12-04, after PR 909's
thread found the cluster's page still listed a removed language.
