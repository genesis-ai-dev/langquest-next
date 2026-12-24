/**
 * How work on LangQuest's tutorial videos and issues goes today: the map a person sees first, and the base of each
 * draft (docs/stage-map.md). It describes the process and does not run it, so whoever changes a stage of the process
 * changes it here too: `where` names the file that does the work. The numbers are not here: sources/stageMap.ts
 * reads them.
 */
import type { StageMap } from './model';

export const TODAY: StageMap = {
  v: 1,
  areas: [
    { id: 'videos', name: 'Tutorial videos', unit: 'One square is one video in one language', color: 'blue' },
    { id: 'issues', name: 'Issues of the app', unit: 'One dot is one open issue', color: 'sand' }
  ],
  kinds: [],
  limits: [],
  stages: [
    {
      id: 's-script', kind: 'source', area: 'videos', x: 0, y: 96,
      name: 'A script or a screen changed', line: 'or a video has no film yet',
      settings: {
        watches: 'The scripts of the tutorial videos, and the screens of the app that they show.',
        when: 'Each merge into main',
        counts: 'The words or a screen of the video changed, or the video has no film.'
      },
      exits: [{ id: 'out', label: 'a video to film', to: 'film' }],
      where: '.github/workflows/tutorials.yml'
    },
    {
      id: 's-yt', kind: 'source', area: 'videos', x: 612, y: 378,
      name: 'Comments and notes', line: 'YouTube, and notes from the team',
      settings: {
        watches: 'The comments on our YouTube channels, and the notes that the team writes on the dashboard.',
        when: 'Every night at 3 AM',
        counts: 'The comment or the note is new.'
      },
      exits: [{ id: 'out', label: 'to read', to: 'look' }],
      where: '.github/workflows/tutorial-review.yml'
    },
    {
      id: 'film', kind: 'auto', area: 'videos', x: 306, y: 96,
      name: 'Filming', line: 'every day at 1:10 PM, 5 languages together',
      settings: {
        system: 'The film machines on GitHub',
        does: 'Films the video in each language.',
        when: 'Every day at 1:10 PM, and Film now',
        max: '5 languages together',
        limit: '5 hours',
        merges: false
      },
      exits: [{ id: 'out', label: 'a new film', to: 'right' }],
      where: '.github/workflows/tutorials.yml',
      adminCanChange: ['Languages together (1 to 8)']
    },
    {
      id: 'right', kind: 'check', area: 'videos', x: 612, y: 96,
      name: 'Is the film right?', line: 'Claude looks at pictures of the film',
      settings: {
        by: 'Claude',
        question: 'Does each picture show what the words say?',
        max: 'Each film one time'
      },
      exits: [{ id: 'ok', label: 'yes', to: 'tube' }, { id: 'bad', label: 'no, or the filming stopped', to: 'look' }],
      rules: [
        {
          to: 'bad', any: [
            { text: 'The filming stopped before the end' },
            { text: 'A picture shows a wrong or broken screen' }
          ]
        }
      ],
      otherwise: 'ok',
      where: 'docs/tutorial-videos.md, frame check'
    },
    {
      id: 'tube', kind: 'auto', area: 'videos', x: 918, y: 96,
      name: 'YouTube upload', line: 'after midnight, about 66 each day',
      settings: {
        system: 'YouTube',
        does: 'Puts the newest film on the channel of its language. Videos that are not on YouTube yet go first.',
        when: 'Every day after midnight, and Upload now',
        max: "Google's limit, about 66 each day",
        merges: false,
        perDay: '66'
      },
      exits: [{ id: 'out', label: 'uploaded', to: 'youtube' }],
      where: '.github/workflows/tutorials.yml'
    },
    {
      id: 'youtube', kind: 'end', area: 'videos', x: 1224, y: 96,
      name: 'On YouTube', line: 'people can watch the video',
      settings: {
        state: 'On YouTube',
        means: 'People can watch the video. A newer film can wait for its upload.'
      },
      exits: []
    },
    {
      id: 'look', kind: 'check', area: 'videos', x: 918, y: 378,
      name: 'What is wrong?', line: 'Claude looks at 3 AM, 30 films at most',
      settings: {
        by: 'Claude',
        question: 'What made the film stop, or made the picture wrong?',
        perDay: '30',
        max: '30 films'
      },
      exits: [{ id: 'video', label: 'the video, Claude is sure', to: 'change' }, { id: 'ask', label: 'only a person can choose', to: 'vperson' }, { id: 'app', label: 'the app: this becomes an issue', to: 'who' }],
      rules: [
        {
          to: 'app', any: [
            { text: 'The app itself has a fault: a part covers another part, or words are cut off' }
          ]
        },
        {
          to: 'video', any: [
            { text: "The video's script, voice or screen is wrong, and Claude is sure" },
            { text: "The app's words are wrong in one language, and Claude is sure" }
          ]
        }
      ],
      otherwise: 'ask',
      where: '.agents/skills/tutorial-review/SKILL.md',
      adminCanChange: ['Films at each look (5 to 100)']
    },
    {
      id: 'change', kind: 'claude', area: 'videos', x: 1224, y: 378,
      name: 'Claude changes the video', line: 'all known problems of a video at once',
      settings: {
        job: "Correct all known problems of the video in one change: its script, its screens or its voice, or the app's words in one language. Change nothing else.",
        model: 'Sonnet',
        effort: 'High',
        when: 'Every 30 minutes',
        max: '3 videos',
        tries: '3',
        limit: '40 minutes',
        may: ['Read the code', 'Change files'],
        mayChange: 'Video scripts, and words of the app in one language'
      },
      exits: [{ id: 'out', label: 'a change', to: 'testfilm' }],
      where: '.github/workflows/tutorial-review.yml',
      adminCanChange: ['Videos at each start (1 to 6)']
    },
    {
      id: 'testfilm', kind: 'auto', area: 'videos', x: 1530, y: 378,
      name: 'Test film', line: 'films the changed video one time',
      settings: {
        system: 'The film machines on GitHub',
        does: 'Films the changed video as a test. The film goes on YouTube only after the change merges.',
        when: 'At once',
        max: 'All together',
        limit: '5 hours',
        merges: false
      },
      exits: [{ id: 'out', label: 'a test film', to: 'passed' }],
      where: '.github/workflows/tutorials.yml'
    },
    {
      id: 'passed', kind: 'check', area: 'videos', x: 1836, y: 378,
      name: 'Is the fault gone?', line: 'the test film, and a second Claude',
      settings: {
        by: 'Code',
        question: 'Is a fault gone from the test film, with no new fault? Does a second Claude agree with the change? Claude tries again to correct a fault that is still there.',
        guard: 'both'
      },
      exits: [{ id: 'yes', label: 'yes', to: 'vmerge' }, { id: 'no', label: 'no: try again', to: 'change' }, { id: 'stop', label: 'no, after 3 tries', to: 'vperson' }],
      rules: [
        {
          to: 'yes', any: [
            { text: 'At least one fault is gone, there is no new fault, and the second Claude agrees' }
          ]
        },
        {
          to: 'stop', any: [
            { text: 'Claude tried 3 times' }
          ]
        }
      ],
      otherwise: 'no',
      where: 'scripts/tutorial-review-test.mjs'
    },
    {
      id: 'vmerge', kind: 'auto', area: 'videos', x: 2142, y: 378,
      name: 'The video change merges', line: 'when the checks on GitHub pass',
      settings: {
        system: 'GitHub',
        does: 'Runs the checks, then merges the change into main. The test film becomes the new film of the video. The video is filmed again only when a different change touched the same screens.',
        when: 'At once',
        max: 'One at a time',
        limit: '24 hours',
        merges: true
      },
      exits: [{ id: 'out', label: 'the test film is the new film', to: 'right' }],
      where: '.github/rulesets/main.json'
    },
    {
      id: 'vperson', kind: 'person', area: 'videos', x: 2142, y: 600,
      name: 'A person answers', line: 'on the card of the video',
      settings: {
        who: 'Any admin',
        at: 'The Tutorial videos page',
        sees: 'What is wrong, a picture, and the change that Claude suggests.'
      },
      exits: [{ id: 'ok', label: 'accept, or tell Claude what to do', to: 'change' }, { id: 'no', label: 'reject', to: 'nochange' }],
      note: ['What waits here', 'One question can be about a video in many languages.'],
      where: 'apps/admin/src/pageVideos.ts'
    },
    {
      id: 'nochange', kind: 'end', area: 'videos', x: 2448, y: 600,
      name: 'No change', line: 'the video stays as it is',
      settings: {
        state: 'Rejected',
        means: 'The team wants no change.'
      },
      exits: []
    },
    {
      id: 's-fail', kind: 'source', area: 'issues', x: 0, y: 96,
      name: 'Phone and server failures', line: 'every 15 minutes',
      settings: {
        watches: 'Failures that phones, browsers and server jobs record.',
        when: 'Every 15 minutes',
        counts: 'The kind of failure is new, or it came back after its fix.',
        max: '20 kinds'
      },
      exits: [{ id: 'out', label: 'a problem', to: 'real' }],
      where: '.github/workflows/user-issues.yml'
    },
    {
      id: 's-sent', kind: 'source', area: 'issues', x: 0, y: 300,
      name: 'Reports and emails', line: 'from people who use the app',
      settings: {
        watches: 'Problems that people send from the app, and emails to contact@langquest.org.',
        when: 'Every 15 minutes',
        counts: 'The report or the email is new.',
        max: '20 reports'
      },
      exits: [{ id: 'out', label: 'a problem', to: 'real' }],
      where: '.github/workflows/user-issues.yml'
    },
    {
      id: 's-night', kind: 'source', area: 'issues', x: 306, y: 414,
      name: 'Nightly tests', line: 'web 7:30 PM, phones 1:30 AM',
      settings: {
        watches: 'The tests of the app on the web, on Android and on iPhone.',
        when: 'Every night',
        counts: 'The test failed.'
      },
      exits: [{ id: 'out', label: 'an issue', to: 'who' }],
      where: '.github/workflows/phone-tests.yml'
    },
    {
      id: 's-research', kind: 'source', area: 'issues', x: 306, y: 618,
      name: "Claude's research", line: 'every day at 6:23 AM',
      settings: {
        watches: 'The code, security news, new versions, and mistakes like those that we fixed.',
        when: 'Every day at 6:23 AM',
        counts: 'Claude can show the place in the code, and recommends a fix.'
      },
      exits: [{ id: 'out', label: 'an issue', to: 'who' }],
      where: '.github/workflows/user-issues.yml'
    },
    {
      id: 's-person', kind: 'source', area: 'issues', x: 306, y: 804,
      name: 'A person writes an issue', line: 'on the Issues page',
      settings: {
        watches: 'New issue on the Issues page. Older issues came from Linear.',
        when: 'At any time',
        counts: 'Every issue counts.'
      },
      exits: [{ id: 'out', label: 'an issue', to: 'who' }],
      where: 'apps/admin/src/pageIssueList.ts'
    },
    {
      id: 'real', kind: 'check', area: 'issues', x: 306, y: 198,
      name: 'Is it a real problem?', line: 'Claude looks every 15 minutes',
      settings: {
        by: 'Claude',
        question: 'Did a real person hit this, and is it still in the app?',
        max: '20 kinds of failure'
      },
      exits: [{ id: 'yes', label: 'yes: a new issue', to: 'who' }, { id: 'no', label: 'no', to: 'noissue' }],
      rules: [
        {
          to: 'no', any: [
            { text: 'It came from our own test accounts or from a test robot' },
            { text: 'A change that is already live fixed it' },
            { text: 'The team already has an issue for it: Claude adds a comment there' }
          ]
        }
      ],
      otherwise: 'yes',
      where: '.agents/skills/user-issues/SKILL.md'
    },
    {
      id: 'noissue', kind: 'end', area: 'issues', x: 612, y: 198,
      name: 'No new issue', line: 'the team closes it here',
      settings: {
        state: 'No issue',
        means: 'Nothing to fix, or the team already has it.'
      },
      exits: []
    },
    {
      id: 'who', kind: 'check', area: 'issues', x: 612, y: 504,
      name: 'Who takes it?', line: 'code reads where the issue came from',
      settings: {
        by: 'Code',
        question: 'Can Claude take this issue, or must a person start it?'
      },
      exits: [{ id: 'claude', label: 'Claude takes it', to: 'fix' }, { id: 'person', label: 'a person must start it', to: 'start' }],
      rules: [
        {
          to: 'person', any: [
            { text: 'A developer already works on it' }
          ]
        },
        {
          to: 'claude', any: [
            { text: 'An admin told Claude what to do on its card' },
            { text: 'It came from failures, reports or emails' },
            { text: 'A film check found a fault of the app' },
            { text: "It came from Claude's research, and Claude recommends a fix" },
            { text: 'One nightly test failed two nights' },
            { text: 'It has the label Found by Claude' }
          ]
        }
      ],
      otherwise: 'person',
      where: 'scripts/user-issues-text.mjs and ops_user_issue_order'
    },
    {
      id: 'fix', kind: 'claude', area: 'issues', x: 918, y: 504,
      name: 'Claude finds the cause and writes the fix', line: 'every 15 minutes, 3 at a time',
      settings: {
        job: 'Make the problem happen again. Prove the cause. Then write the smallest change that fixes it, with a test that proves it.',
        model: 'Opus or Sonnet, by how hard it is',
        effort: 'Medium or High',
        when: 'Every 15 minutes',
        max: '3 issues',
        tries: '3',
        limit: '110 minutes',
        may: ['Read the code', 'Change files', 'Run the tests', 'Read production, no personal data', 'Search the web'],
        mayChange: 'The code, but never workflows, packages, secrets or its own rules',
        pauseMax: '10',
        pauseAt: 'yes'
      },
      exits: [{ id: 'out', label: 'a fix', to: 'tests' }, { id: 'ask', label: 'a person must choose', to: 'answer' }, { id: 'stop', label: 'no proof after 3 tries', to: 'answer' }],
      note: ['What waits here', 'While more than 10 fixes wait for a yes, Claude starts only three things: what a person reported, what an admin asked, and faults that a film check found.'],
      where: '.agents/skills/user-issues/SKILL.md'
    },
    {
      id: 'tests', kind: 'check', area: 'issues', x: 1224, y: 504,
      name: 'Is the fix good?', line: 'the tests, and a second Claude',
      settings: {
        by: 'Code',
        question: 'Do the tests pass? Does a second Claude agree, from the change alone?',
        guard: 'tests'
      },
      exits: [{ id: 'yes', label: 'yes', to: 'may' }, { id: 'no', label: 'no: try again', to: 'fix' }, { id: 'stop', label: 'no, after 3 tries', to: 'yes' }],
      rules: [
        {
          to: 'yes', any: [
            { text: 'The tests pass, the cause has a proof, and the second Claude agrees' }
          ]
        },
        {
          to: 'stop', any: [
            { text: 'Claude tried 3 times' }
          ]
        }
      ],
      otherwise: 'no',
      where: 'scripts/agent-team.mjs, gate'
    },
    {
      id: 'may', kind: 'check', area: 'issues', x: 1530, y: 504,
      name: 'May it merge with no person?', line: 'the rule that we agreed on Nov 19',
      settings: {
        by: 'Code',
        question: 'Is the fix safe enough to merge with no person?',
        guard: 'merge'
      },
      exits: [{ id: 'alone', label: 'yes: it merges alone', to: 'merge' }, { id: 'person', label: 'no: a person looks', to: 'yes' }],
      rules: [
        {
          to: 'person', any: [
            { text: 'It changes data, sync, the server, sign-in, permissions, privacy, packages or the agents', locked: true },
            { text: 'It changes the look, the use, the navigation or the meaning of words' },
            { text: 'It needs a product choice' },
            { text: 'A developer claimed the issue' },
            { text: 'An admin asked to see the fix first' }
          ]
        },
        {
          to: 'alone', any: [
            { text: 'A film check found the fault, and it is a plain fault' }
          ]
        }
      ],
      otherwise: 'person',
      note: ['What this rule does today', 'The setting is "ask". So each fix waits for a person. The one exception is a plain fault that a film check found.'],
      where: 'scripts/agent-team.mjs, gate, and .github/agent-team.json'
    },
    {
      id: 'yes', kind: 'person', area: 'issues', x: 2142, y: 810,
      name: 'A person says yes to the fix', line: 'Merge button on the card',
      settings: {
        who: 'Any admin, or the developer who claimed it',
        at: 'The User issues page',
        sees: 'What the fix changes for people, the proof, and pictures before and after.'
      },
      exits: [{ id: 'ok', label: 'merge it', to: 'merge' }, { id: 'again', label: 'change it', to: 'fix' }, { id: 'no', label: 'close it', to: 'canceled' }],
      note: ['What waits here', 'Each issue here has a fix. A person must look at the fix and merge it.'],
      where: 'apps/admin/src/pageFace.ts'
    },
    {
      id: 'merge', kind: 'auto', area: 'issues', x: 1836, y: 504,
      name: 'Checks run, then it merges', line: '3 tries, then a person looks',
      settings: {
        system: 'GitHub',
        does: 'Runs all the checks again, then merges the fix into main.',
        when: 'At once',
        max: 'One at a time',
        limit: '24 hours',
        merges: true
      },
      exits: [{ id: 'ok', label: 'merged', to: 'live' }, { id: 'stop', label: 'failed 3 times', to: 'yes' }],
      where: '.github/rulesets/main.json'
    },
    {
      id: 'live', kind: 'auto', area: 'issues', x: 2142, y: 504,
      name: 'Goes live', line: 'web, app update or a new store build',
      settings: {
        system: 'GitHub and the stores',
        does: 'Puts the change on the web and on phones.',
        when: 'At once',
        merges: false
      },
      exits: [{ id: 'ok', label: 'live', to: 'gone' }, { id: 'film', label: 'a screen changed: film its videos again', to: 'film' }],
      where: '.github/workflows/linear-sync.yml'
    },
    {
      id: 'gone', kind: 'check', area: 'issues', x: 2448, y: 504,
      name: 'Is the problem gone?', line: 'the watch looks for it again',
      settings: {
        by: 'Claude',
        question: 'Did the failure come back on a build that has the fix?',
        max: 'Each issue 3 times at most'
      },
      exits: [{ id: 'yes', label: 'yes', to: 'closed' }, { id: 'no', label: 'no: it came back', to: 'fix' }],
      rules: [
        {
          to: 'no', any: [
            { text: 'People hit the problem again after the fix' }
          ]
        }
      ],
      otherwise: 'yes',
      where: '.agents/skills/merge-issues/SKILL.md'
    },
    {
      id: 'closed', kind: 'end', area: 'issues', x: 2754, y: 504,
      name: 'Live', line: 'the fix is in the app',
      settings: {
        state: 'Live',
        means: 'The fix is live and the issue is closed.'
      },
      exits: []
    },
    {
      id: 'answer', kind: 'person', area: 'issues', x: 1224, y: 744,
      name: 'A person answers Claude', line: 'on the card of the issue',
      settings: {
        who: 'Any admin',
        at: 'The User issues page',
        sees: 'What Claude found, and the choice that Claude needs.'
      },
      exits: [{ id: 'ok', label: 'the answer', to: 'fix' }, { id: 'no', label: 'close it', to: 'canceled' }],
      note: ['What waits here', 'Claude asked a question on the card, or stopped because it found no proof of the cause.'],
      where: 'apps/admin/src/pageAsk.ts'
    },
    {
      id: 'start', kind: 'person', area: 'issues', x: 918, y: 810,
      name: 'A person starts the work', line: 'nothing tells a person to start',
      settings: {
        who: 'A developer, or a Claude thread that a person starts',
        at: 'The Issues page',
        sees: 'The title and the text of the issue.'
      },
      exits: [{ id: 'ok', label: 'a fix', to: 'yes' }, { id: 'no', label: 'close it', to: 'canceled' }],
      note: ['Why issues wait here', 'No code gives an issue that a person writes to Claude. So each of them waits for a person to start it.'],
      where: 'No code does this step'
    },
    {
      id: 'canceled', kind: 'end', area: 'issues', x: 2448, y: 786,
      name: 'Canceled', line: 'the team does not fix it',
      settings: {
        state: 'Canceled or duplicate',
        means: 'The team does not fix it.'
      },
      exits: []
    }
  ]
};
