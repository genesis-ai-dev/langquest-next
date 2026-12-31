# A tutorial video whose viewers are different people has a part for each of them, each with its own title

Date: 2026-12-30 · By: Caleb Koster · Status: accepted

Reason: "Create your account and look around" told one person to scan a
code, then told another how to start an organization, then went on with the
code. Caleb: "at the step at 0:48 things get screwed up. It gives
instructions on scanning a QR code, then gives instructions on how to create
an organization. Review the steps involved in creating an account as the
head of an organization, as a language team lead, and as a translator or
reviewer. Create a flowchart and split the video of where the flow chart
splits. [...] Recall that the person watching this video will have one of
those roles and shouldn't be expected to mentally piece things together that
were scattered across the video."

- **Parts.** Where a video's viewers do different things, the video splits
  where their ways split. It first says which part is for whom. Then each
  part is one person's whole way, from the same first screen to the end. A
  step that two people share is shown again in each part.
- **Who shares a part.** People who do the same steps share a part. A team
  leader, a translator and a reviewer join with an invite in the same way,
  and the invite sets the role, so they have one part. It ends on what each
  of them sees first.
- **Titles.** A part's first step has a `chapter` (`e2e/tutorials/tutorial.ts`):
  the part's title, which takes the video's place beside the phone until the
  next part. That step lights nothing, so the title shows. The description
  on YouTube lists each part with its start (`chapterLines` in
  `playlists.ts`), and YouTube makes chapters of them.
- **Between parts** the app starts again as someone new opens it, off camera.
- **The first video that has parts** is "Create your account or join your
  team" (before: "Create your account and look around"; its id stays, so its
  links do). Its look round the app went: "Find your way around" shows that,
  and the video names it.
- **Help on a screen** lists a video of one task before a general video and
  before a video in parts (`screen-videos.ts`): a person who asks for help
  wants that screen's task.

Considered: a video for each person. The viewer must then choose the right
video before anyone has told them which way is theirs.

Reverse if: viewers leave a video in parts before their part starts, as
YouTube's record of where people stop watching shows.
