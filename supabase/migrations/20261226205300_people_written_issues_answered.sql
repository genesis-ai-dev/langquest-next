-- Caleb Koster went through the 39 open issues that people wrote (2026-12-26): 18 close, each with its reason as a
-- comment, and 4 stay open for later, back in Backlog with the label Later. An issue that closed in the meantime is
-- left alone, so run again it changes nothing. A database without these issues (a new local one) gets nothing.
do $$
declare
  v_by constant text := 'Claude (for Caleb Koster)';
  r record;
begin
  for r in
    select v.* from (values
      (363, 'Live', 'The numbers in the red recording view are correct in our tests, also after the silence switch goes off. File a new issue if a phone shows a gap again.'),
      (145, 'Live', 'Four people added a second version to a recorded passage on their own phones, with no error.'),
      (149, 'Live', 'People in Benin used the app in December 2026.'),
      (150, 'Live', 'Caleb Koster called this resolved on 2026-11-11: the tutorial films can be downloaded.'),
      (236, 'Live', 'A coordinator can ask a person to record a passage, and the passage shows in that person''s My work. This works for one passage at a time.'),
      (208, 'Live', 'Every one of the 16 app languages is filmed now. Each fault of a film has an issue of its own.'),
      (124, 'Live', 'Equal loudness and Clean up are in the app. The other sound tools of this issue are not built, and nobody plans them.'),
      (212, 'Live', '19 of the 20 findings of the review are fixed. The last one was a question: the picture and the pattern stay required.'),
      (152, 'Live', 'The team has a Summit page, a film and a talk deck. The issue names no other material.'),
      (139, 'Canceled', 'Decided: the picture and the pattern stay required, because people without a password use them to sign in again.'),
      (190, 'Canceled', 'Caleb Koster dropped this on 2026-11-07. Partners can use the length of each recording in the partner API.'),
      (31, 'Canceled', 'This test was for the time before the public release. Teams use the public app now.'),
      (4, 'Canceled', 'Open Bible texts came from eBible instead of the Free Use Bible API. They are not linked to audio Bibles.'),
      (86, 'Canceled', 'No phone reported work that the server refused in the 60 days before 2026-12-26. Nothing was built.'),
      (110, 'Canceled', 'The dashboard can email each report to a list of addresses. Before a helpdesk is on that list, the privacy policy must name it.'),
      (292, 'Canceled', 'The nightly read of one partner stays slow. App users do not wait for it.'),
      (33, 'Canceled', 'This was a log of commits, not a task. The watchdog no longer writes it.'),
      (60, 'Canceled', 'No record says what KCS means here. File a new issue with the reader and the content if this is still necessary.')
    ) as v (number, state, words)
    join ops.issues i on i.number = v.number
    where i.state_type not in ('completed', 'canceled', 'duplicate')
    order by v.number
  loop
    perform public.ops_issue_comment_add('LAN-' || r.number, v_by, 'Closed. ' || r.words);
    perform public.ops_issue_update('LAN-' || r.number, jsonb_build_object('state', r.state), v_by);
  end loop;

  for r in
    select v.* from (values
      (217, 'End-to-end encryption waits for Carl Sauder.'),
      (235, 'AI transcription needs review steps that make written text, which are not planned now. It also needs a choice about the rule "No AI help".'),
      (147, 'Voice cloning waits until Caleb Koster listens to the sample voices.'),
      (238, 'This needs a choice about the rule "No AI help".')
    ) as v (number, words)
    join ops.issues i on i.number = v.number
    where i.state_type not in ('completed', 'canceled', 'duplicate') and not ('Later' = any (i.labels))
    order by v.number
  loop
    perform public.ops_issue_comment_add('LAN-' || r.number, v_by, 'Kept for later. ' || r.words);
    perform public.ops_issue_update('LAN-' || r.number, jsonb_build_object('state', 'Backlog', 'labelsAdd', jsonb_build_array('Later')), v_by);
  end loop;
end $$;
