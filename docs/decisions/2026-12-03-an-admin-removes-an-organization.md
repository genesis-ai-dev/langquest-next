# An admin removes an organization, and can restore it

Date: 2026-12-03 · By: Caleb Koster · Status: accepted

Reason: Caleb asked on 2026-12-03 for a way for an organization admin to
remove an organization they made, such as a demo organization. It must be
reversible. People still in it see a banner that says who removed it, and a
trash in the list of organizations lets them bring it back. Before this, the
app, the API and the MCP tools had no way to remove an organization.

What was chosen:
- One new organization event (core `org.ts`, migration
  `20261203190000_org_removed.sql`): `v1.OrgRemoved` { removed }, a
  register, later clock wins, so a restore is the same event with `false`.
  It is `manage_roles`, as the name and the license are: only an
  Organization Admin removes or restores. Nothing is deleted or hidden from
  sync: the streams, the people and their work stay, and a restore brings
  the organization back as it was.
- Manage has a bin beside the organization's name, for an admin. It asks
  first, on the sheet that asks before anything is deleted (`ConfirmDelete`),
  with the organization's languages and members and where Restore is.
- While the open organization is removed, the top of the app says who
  removed it, with Switch Organization and, for an admin, Restore. Work in
  it still saves: a removal locks nothing, so nothing is lost while it is
  removed.
- Switch Organization has the same bin on each organization's card where
  the person is its Organization Admin (Caleb asked for it after seeing the
  first build), so an admin removes a demo organization without opening it.
  The server RPC `remove_organization` writes the event as the admin.
- Switch Organization lists a removed organization under Removed, with who
  removed it and when, and Restore for an admin. That Restore is the server
  RPC `restore_organization`, which writes the same event as the admin, so
  an organization not open on the phone comes back without opening it.
  `my_organizations_v2` gives each organization's removal and whether the
  caller may remove or restore it; `my_organizations` stays for older apps.
- Find your organization (`listed_organizations`,
  `listed_organizations_search`) leaves removed organizations out. A Global
  Viewer still sees every organization.
- On a new phone, the app opens a removed organization only when it is the
  person's only one.

Not chosen:
- Deleting the organization's data, now or after some days: memory's rule
  is never to drop data without asking, and a restore must give it all back.
- Locking work in a removed organization: it adds a refusal on every write
  for a state that is meant to be rare and short.
- The API and MCP tools: the Organization area of the API waits
  (docs/decisions/2026-12-01-a-token-can-do-an-admins-work.md, People and
  Organization later); its `manage:` scope list does not reach
  `manage_roles` events yet.

Reverse if: removed organizations pile up and members keep working in them,
or someone needs one gone for good (then a later step deletes after asking);
or a partner loses work because a removal did not stop it.
