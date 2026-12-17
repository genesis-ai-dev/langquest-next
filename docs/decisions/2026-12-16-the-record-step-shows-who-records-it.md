# The Record step shows who records it, and asking someone starts there

Date: 2026-12-16 · By: Caleb Koster · Status: accepted

Reason: asking someone to record a passage was three taps deep (Something
else?, Someone else should do this, then the person), and people who give out
work did not find it. Each check under "Then the team" shows its people, but
the Record step showed nobody. Caleb chose, from three ideas, a person line on
the Record step of a passage nobody has recorded: an empty face and "Ask
someone" while nobody is asked, then the faces and names of those asked. A tap
opens Ask someone to record. It is added to the screen, which keeps its layout
and the Something else? way in; only someone who may ask sees it
(`recordAskLine` in `apps/mobile/src/passage/recordModel.ts`, `RecordAskLine`
in `apps/mobile/src/passage/recordParts.tsx`). This goes beyond the partner
demo, whose Record step has no people.
Reverse if: people still do not find it, or the line is taken for the
recorder's own name and leads them to record a passage given to someone else.
