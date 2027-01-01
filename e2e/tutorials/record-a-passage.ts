// "Record a passage", for translators: from My Work to the parts kept as a
// draft, ending on Done (the next video, "Finish and ask for a check", starts
// there). The speaker reads Luke 13:31-33 in French (Louis Segond 1910), the
// made-up language's stand-in, a pause after each verse.
import type { Tutorial } from './tutorial';
import { button, id, shows } from './workspace';
import { uiPattern, uiText } from './ui';

export const recordAPassage: Tutorial = {
  id: 'record-a-passage',
  title: 'Record a passage',
  as: 'TRANS',
  names: {
    org: 'Riverside Translation Team', org2: 'Hillside Bible Fellowship', languages: { A: 'Lumari', B: 'Kitara', C: 'Tanu' },
    people: { TRANS: 'Grace', COORD: 'Daniel', REV: 'Ruth', TREV: 'Peter', ADMIN: 'Samuel', LADMIN: 'Esther', VIEW: 'Joseph', KEPT: 'Abigail', NOORG: 'Mary', OWNER2: 'Hannah' }
  },
  speech: ['passage.wav'],
  steps: [
    {
      screen: 'my_work',
      part: (page) => [page.getByText(uiText('work.lead.nextForYou'), { exact: true }).locator('visible=true').first(), id(page, 'primary-action')],
      say: "Here's how to record a passage. My Work shows what's next for you.",
      stay: 0.3
    },
    {
      screen: 'my_work',
      part: (page) => id(page, 'primary-action'),
      say: 'Daniel has asked you to record Luke thirteen, verses thirty-one to thirty-five. Tap Start.',
      help: 'work.lead.startHelp',
      tap: true,
      until: (page) => shows(page, 'path-step-record'),
      stay: 0.6
    },
    {
      screen: 'passage_record',
      // Record, then the first check of the path: the line "Then ask for the peer check" went on 2026-12-18
      // (docs/decisions/2026-12-18-the-path-shows-its-order-by-number.md), and the checks are numbered rows. The
      // Peer check shares its step's one border with the back translation, so the light holds the whole border: on
      // the Peer check alone it cut through the border (the frame check held the Spanish film, 2026-12-22).
      part: (page) => [id(page, 'path-step-record'), page.getByTestId('path-same-time').locator('visible=true').first()],
      say: 'First you record the passage in your own language. Then you finish it, and ask for a check.'
    },
    {
      screen: 'passage_record',
      part: (page) => id(page, 'primary-action'),
      say: 'To start your recording, tap Record.',
      tap: true,
      until: (page) => shows(page, 'record-button'),
      stay: 0.8
    },
    {
      screen: 'workspace',
      // The whole card of the Bible (its play button alone left the card's title outside the light, and the frame check
      // held the film), and the verses showing above the divider (13:33 is under the parts); the Bible is in English in
      // every film.
      part: (page) => [
        page.getByRole('button', { name: uiPattern('recording.player.playTitle') }).locator('visible=true').first().locator('xpath=../..'),
        page.getByText(/Go tell that fox/).locator('visible=true').first()
      ],
      say: 'The Bible for this passage is at the top. Read it, or tap play to hear it, before you speak.',
      help: 'reference.passageText.listenHelp'
    },
    {
      screen: 'workspace',
      part: (page) => id(page, 'record-button'),
      say: "When you're ready, tap the red button and start speaking. Pause between parts: each part is kept by itself.",
      help: 'recording.recordButton.recordHelp',
      tap: true,
      speak: 0
    },
    {
      screen: 'workspace',
      atSpeech: 6.2,
      say: 'The solid bars are your voice. The faint bars are the quiet parts.',
      help: 'recording.recorder.nextRecordingHelp'
    },
    {
      screen: 'workspace',
      atSpeech: 27.4,
      part: (page) => id(page, 'record-button'),
      say: "When you've finished, tap stop. What you said is kept, part by part.",
      help: 'recording.recordButton.stopHelp',
      tap: true,
      until: (page) => shows(page, 'live-part-3'),
      stay: 0.6
    },
    {
      screen: 'workspace',
      part: (page) => id(page, 'live-parts'),
      say: 'Each box is one part.'
    },
    {
      screen: 'workspace',
      // The strip ends at the newest part, so a long recording leaves the start of the first part off the screen: a slide
      // brings the strip back to its start, from the middle of part 2, clear of the handles and the ×.
      first: async (page) => {
        const two = (await id(page, 'live-part-2').boundingBox())!;
        const from = two.x + two.width / 2;
        const to = page.viewportSize()!.width - 10;
        await page.mouse.move(from, two.y + 40);
        await page.mouse.down();
        for (let i = 1; i <= 16; i++) {
          await page.mouse.move(from + ((to - from) * i) / 16, two.y + 40);
          await page.waitForTimeout(28);
        }
        await page.mouse.up();
      },
      // With the handles on both its edges, which stand half outside the part: the light on the part alone cut them in two
      // (the frame check held the film, 2026-12-23 for the right one and 2027-01-01 for the left one).
      part: (page) => [id(page, 'live-part-1'), id(page, 'live-edge-1-from'), id(page, 'live-edge-1-to')],
      say: 'Tap a part to hear it.',
      help: 'recording.recorder.stoppedHelp',
      tap: true,
      tapAt: (b) => ({ x: b.x + b.width / 2, y: b.y + 40 }),
      stay: 5.8
    },
    {
      screen: 'workspace',
      part: (page) => button(page, uiText('recording.recorder.leave')),
      say: 'Tap the tick to keep your parts.',
      help: 'recording.recorder.leaveHelp',
      tap: true,
      until: (page) => shows(page, 'publish-button'),
      stay: 0.8
    },
    {
      screen: 'workspace',
      part: (page) => id(page, 'saved-mark'),
      say: 'Your recording is kept on this phone as you go, even when you are not online. Only you can see it until you finish.',
      help: 'saved.draftHelp'
    },
    {
      screen: 'workspace',
      part: (page) => id(page, 'publish-button'),
      say: 'When every part is recorded, tap Done to finish this version and send it to its next check. To see how to finish and ask for a check, see the video linked in the description below.',
      videos: ['finish-and-ask-for-a-check'],
      help: 'recording.recorder.doneHelp',
      stay: 1.2
    }
  ]
};
