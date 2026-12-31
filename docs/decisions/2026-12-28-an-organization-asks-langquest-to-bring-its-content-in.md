# An organization asks LangQuest to bring its content in, and gets rules back

Date: 2026-12-28 · By: Caleb Koster · Status: accepted

Reason: some admins do not want to do the work, or get no good first preview.
Caleb: "They could also see an option (initially, or if the agentic
interaction is unfruitful) to contact langquest directly with their content
(eta for reviewing, status update for them)." Chosen (`docs/own-content.md`,
Ask the LangQuest team):

- **The team sends back rules, not content.** Staff open the organization's
  files on the same page, correct the preview, save the rules as a file and
  give that file on the ops dashboard. The admin's own app runs the rules on
  the organization's own files. So the admin sees the same preview and the same
  count, can still change it, and is the only one who publishes; the next
  files need no request. Staff publishing into the organization's library
  would have needed an account inside it.
- **A day, always.** A request says when we answer (2 working days), then when
  the content is ready to check. The dashboard warns when either day is past.
- **The original files are kept private and for a short time.** They go to the
  file store under `content-uploads/`, which no public address and no phone
  reads. They are deleted 30 days after the request ends, and after 2 days when
  the request was never sent. Staff get them by a link that works for 6 hours.
- **The answers come by the bell, and by email when the admin wants it.** A
  request is no event: no phone needs it, and it is a talk between an
  organization and LangQuest, not the organization's record.
- **At most 3,000 files and 2 GB a request**, 6 GB and 5 open requests an
  organization, so one organization cannot fill the store.

Rejected: email with attachments (files too large, and no status to see); a
separate support tool (one more service that holds organizations' files).

Reverse if: requests come faster than the team can answer in 2 working days.
