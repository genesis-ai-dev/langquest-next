# An assistant writes the rules of an organization's content, within a limit for each day

Date: 2026-12-28 · By: Caleb Koster · Status: accepted

Reason: an admin can say what is wrong with a preview in their own words, but
not always find the choice that corrects it. Caleb: "the agentic assistant will
create a programmatic, repeatable flow which maps between the structure of the
admin's/org's data and our own data model/UI. The agent is not supposed to be
doing the importing work with everything." And: "there should be a cost limit
per day for each organization, and they and we should be able to see if that
limit is being approached". Chosen (`docs/own-content.md`, The assistant):

- **It writes rules, never content.** It reads an outline of the files with
  samples, and answers with a change to `contentRules@1` in a fixed shape. Our
  code checks the shape, runs the rules on every file and counts again. The
  admin sees our count before and after, not the assistant's word for it, and
  can undo the change. The next upload uses the saved rules with no assistant.
- **It is there only while there is a key.** With no `OPENROUTER_API_KEY` on the
  app's Worker the page shows nothing of it. Setting the key is all it takes: no
  release and no switch.
- **A limit in dollars a day for each organization**, 5 at first, for all or for
  one, set on the ops dashboard. The Worker holds an amount before it asks and
  settles it with the cost that OpenRouter tells, so many tabs at once cannot
  pass the limit by much. The organization sees a share, not dollars. At the
  limit only the assistant stops.
- **OpenRouter**, so that the model is a setting (`ASSISTANT_MODEL`) and not
  code. We ask only for providers that do not keep the words to train on
  (`data_collection: deny`).
- **The admin can say no.** The first try has a switch that says that the
  assistant reads samples of the files. Nothing is sent before the admin asks
  for the preview with the switch on, or writes to the assistant.

Rejected: an agent that makes the content or a program for each organization (it
costs the same again for each upload, and nobody can check it); a limit for all
organizations together (one could use up the day of the others); to keep what
was said (the words are the organization's work, and the cost is all we need).

Reverse if: the rules cannot say what most organizations' files need, so that
the assistant sends most admins to our team.
