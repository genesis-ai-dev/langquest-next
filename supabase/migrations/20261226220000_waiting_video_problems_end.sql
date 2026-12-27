-- The tutorial video problems that waited for a person on 2026-12-26 and need no more work end (Caleb Koster, 2026-12-26,
-- who answered the list of 37 with "Do all 37"). Records only: no table and no function changes. Run again, it changes
-- nothing, and a problem that someone answered in the meantime keeps that answer.
--
-- Each problem below ends as one that Claude's look no longer finds (`gone_at`, `fix_state` unneeded), with why; the
-- comments job then closes its issue with that why (ops_problem_issues_gone).
with ended (id, why) as (values
  -- Gone: Claude looked at the newest film of each at that place (2026-12-26).
  ('de95c7ae-8bac-433a-a39c-8ecfda7df4b2'::uuid, 'The newest French film lights the right part.'),
  ('b77426f1-313b-4705-8cef-ffc8410b1566', 'The newest film lights the language bars, and then only the passage to tap.'),
  ('6066f565-89ac-4f0c-a63a-256c3b0f66cd', 'The newest film lights the language bars, and then only the passage to tap.'),
  ('bbeeec85-9860-4447-b8e1-fac5a91aa6e1', 'The newest film lights the language bars, and then only the passage to tap.'),
  ('15149856-b50d-47f3-b116-5b3f5187db0a', 'The newest film lights the language bars, and then only the passage to tap.'),
  ('6ad509d3-b3a1-4daf-a6b0-446b9989b152', 'The newest film lights the language bars, and then only the passage to tap.'),
  ('24ed17b8-0ae6-46d8-b26c-875f1324d9fa', 'In the newest French film no arrow covers the back translation card.'),
  ('5c961c81-9bb1-45a8-bd55-526905ccab76', 'In the newest Arabic film the switch is inside its bar.'),
  ('f9e1cc4e-0902-4b62-8b6e-e23bd57ce965', 'The Swahili word is right: the English card says "Record it" in the same place, and "Kirekodi" says the same.'),
  -- The same fault as a problem in the app that this change mends.
  ('64898cb8-5e26-4477-9b4f-ae1d472347ea', 'LAN-624 mends it: in Arabic every player now runs from left to right, with its times.'),
  ('bb5f5812-7a3c-49a2-9bcd-223c7f25bfdb', 'LAN-532 mends it: the Portuguese button now says "Pedir à equipe".'),
  -- The filming, the film check and the words, in the same change as this file.
  ('21c34175-c126-4283-a875-588831d5f7f2', 'The title card now has more space between its lines in Burmese.'),
  ('a078e007-c329-4381-ad83-1d8e46c1b23c', 'A film now starts only when the download buttons are ready.'),
  ('33ac992a-ec64-4393-bcc7-4a747012dc0f', 'The app is right: a voice note shows dashes until its first play. The film check now knows this.'),
  ('85b55f19-26c4-4865-9075-f4086fb7f668', 'The app is right: a saved answer shows a play button and a bin, with no length. The film check now knows this.'),
  ('ba84c009-d208-4a5e-9c66-e5abee2127e1', 'The video now says how to come back: tap Map at the bottom.'),
  ('f5b46c74-9e1b-492b-8e04-38c1673b00cb', 'The Key words row now says that it counts the words of your own team.')
)
update ops.tutorial_suggestions s set decision = 'accepted', decided_at = now(), gone_at = now(), fix_state = 'unneeded', fix_at = now(), fix_note = e.why,
  waits_at = null, waits_why = null, mended_at = null, mended_sha = null
from ended e where s.id = e.id and s.decision is null;

-- Four faults of the app whose fix came into main through another pull request than the agent team's own, so their cards
-- waited for a merge that had happened. Each video was filmed after its fix.
with landed (issue, pr, at) as (values
  ('LAN-392', 991, '2026-12-09 08:50:24+00'::timestamptz),
  ('LAN-601', 1517, '2026-12-24 05:16:44+00'),
  ('LAN-531', 1520, '2026-12-24 05:42:39+00'),
  ('LAN-603', 1540, '2026-12-24 22:09:14+00')
)
update ops.tutorial_suggestions s set app_refilm_at = l.at, app_refilm_pr = l.pr
from landed l where s.issue = l.issue and s.app_asked_at is not null and s.app_refilm_at is null;

-- Two that the agent team made no pull request for: this change (pull request 1581) mends them, and the next films show it.
update ops.tutorial_suggestions set app_refilm_at = now(), app_refilm_pr = 1581
where issue in ('LAN-622', 'LAN-637') and app_asked_at is not null and app_refilm_at is null;
