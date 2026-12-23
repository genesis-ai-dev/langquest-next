// apps/admin/map/today.ts
var TODAY = {
  v: 1,
  areas: [
    { id: "videos", name: "Tutorial videos", unit: "One square is one video in one language", color: "blue" },
    { id: "issues", name: "Issues of the app", unit: "One dot is one open issue", color: "sand" }
  ],
  kinds: [],
  limits: [],
  stages: [
    {
      id: "s-script",
      kind: "source",
      area: "videos",
      x: 0,
      y: 0,
      name: "A script or a screen changed",
      line: "or a video has no film yet",
      settings: {
        watches: "The scripts of the tutorial videos, and the screens of the app that they show.",
        when: "Each merge into main",
        counts: "The words or a screen of the video changed, or the video has no film."
      },
      exits: [{ id: "out", label: "a video to film", to: "film" }],
      where: ".github/workflows/tutorials.yml"
    },
    {
      id: "s-yt",
      kind: "source",
      area: "videos",
      x: 0,
      y: 260,
      name: "Comments and notes",
      line: "YouTube, and notes from the team",
      settings: {
        watches: "The comments on our YouTube channels, and the notes that the team writes on the dashboard.",
        when: "Every night at 3 AM",
        counts: "The comment or the note is new."
      },
      exits: [{ id: "out", label: "to read", to: "look" }],
      where: ".github/workflows/tutorial-review.yml"
    },
    {
      id: "film",
      kind: "auto",
      area: "videos",
      x: 306,
      y: 0,
      name: "Filming",
      line: "every day at 1:10 PM, 5 languages together",
      settings: {
        system: "The film machines on GitHub",
        does: "Films the video in each language.",
        when: "Every day at 1:10 PM, and Film now",
        max: "5 languages together",
        limit: "5 hours",
        merges: false
      },
      exits: [{ id: "out", label: "a new film", to: "right" }],
      where: ".github/workflows/tutorials.yml",
      adminCanChange: ["Languages together (1 to 8)"]
    },
    {
      id: "right",
      kind: "check",
      area: "videos",
      x: 612,
      y: 0,
      name: "Is the film right?",
      line: "Claude looks at pictures of the film",
      settings: {
        by: "Claude",
        question: "Does each picture show what the words say?",
        max: "Each film one time"
      },
      exits: [{ id: "ok", label: "yes", to: "tube" }, { id: "bad", label: "no, or the filming stopped", to: "look" }],
      rules: [
        {
          to: "bad",
          any: [
            { text: "The filming stopped before the end" },
            { text: "A picture shows a wrong or broken screen" }
          ]
        }
      ],
      otherwise: "ok",
      where: "docs/tutorial-videos.md, frame check"
    },
    {
      id: "tube",
      kind: "auto",
      area: "videos",
      x: 918,
      y: 0,
      name: "YouTube upload",
      line: "after midnight, about 66 each day",
      settings: {
        system: "YouTube",
        does: "Puts the newest film on the channel of its language. Videos that are not on YouTube yet go first.",
        when: "Every day after midnight, and Upload now",
        max: "Google's limit, about 66 each day",
        merges: false,
        perDay: "66"
      },
      exits: [{ id: "out", label: "uploaded", to: "youtube" }],
      where: ".github/workflows/tutorials.yml"
    },
    {
      id: "youtube",
      kind: "end",
      area: "videos",
      x: 1224,
      y: 0,
      name: "On YouTube",
      line: "people can watch the video",
      settings: {
        state: "On YouTube",
        means: "People can watch the video. A newer film can wait for its upload."
      },
      exits: []
    },
    {
      id: "look",
      kind: "check",
      area: "videos",
      x: 612,
      y: 240,
      name: "What is wrong?",
      line: "Claude looks at 3 AM, 30 films at most",
      settings: {
        by: "Claude",
        question: "What made the film stop, or made the picture wrong?",
        perDay: "30",
        max: "30 films"
      },
      exits: [{ id: "video", label: "the video, Claude is sure", to: "change" }, { id: "ask", label: "only a person can choose", to: "vperson" }, { id: "app", label: "the app: this becomes an issue", to: "who" }],
      rules: [
        {
          to: "app",
          any: [
            { text: "The app itself has a fault: a part covers another part, or words are cut off" }
          ]
        },
        {
          to: "video",
          any: [
            { text: "The video's script, voice or screen is wrong, and Claude is sure" },
            { text: "The app's words are wrong in one language, and Claude is sure" }
          ]
        }
      ],
      otherwise: "ask",
      where: ".agents/skills/tutorial-review/SKILL.md",
      adminCanChange: ["Films at each look (5 to 100)"]
    },
    {
      id: "change",
      kind: "claude",
      area: "videos",
      x: 918,
      y: 240,
      name: "Claude changes the video",
      line: "every 30 minutes, 3 at a time",
      settings: {
        job: "Change the script, the screens or the voice of the video, or the app's words in one language. Change nothing else.",
        model: "Sonnet",
        effort: "High",
        when: "Every 30 minutes",
        max: "3 changes",
        tries: "3",
        limit: "40 minutes",
        may: ["Read the code", "Change files"],
        mayChange: "Video scripts, and words of the app in one language"
      },
      exits: [{ id: "out", label: "a change", to: "testfilm" }],
      where: ".github/workflows/tutorial-review.yml",
      adminCanChange: ["Changes at each start (1 to 6)"]
    },
    {
      id: "testfilm",
      kind: "auto",
      area: "videos",
      x: 1224,
      y: 240,
      name: "Test film",
      line: "films the changed video one time",
      settings: {
        system: "The film machines on GitHub",
        does: "Films the changed video as a test. The test film does not go on YouTube.",
        when: "At once",
        max: "All together",
        limit: "5 hours",
        merges: false
      },
      exits: [{ id: "out", label: "a test film", to: "passed" }],
      where: ".github/workflows/tutorials.yml"
    },
    {
      id: "passed",
      kind: "check",
      area: "videos",
      x: 1530,
      y: 240,
      name: "Is the fault gone?",
      line: "the test film, and a second Claude",
      settings: {
        by: "Code",
        question: "Is the fault gone from the test film, with no new fault? Does a second Claude agree with the change?",
        guard: "both"
      },
      exits: [{ id: "yes", label: "yes", to: "vmerge" }, { id: "no", label: "no: try again", to: "change" }, { id: "stop", label: "no, after 3 tries", to: "vperson" }],
      rules: [
        {
          to: "yes",
          any: [
            { text: "The fault is gone, there is no new fault, and the second Claude agrees" }
          ]
        },
        {
          to: "stop",
          any: [
            { text: "Claude tried 3 times" }
          ]
        }
      ],
      otherwise: "no",
      where: "scripts/tutorial-review-test.mjs"
    },
    {
      id: "vmerge",
      kind: "auto",
      area: "videos",
      x: 1836,
      y: 240,
      name: "The video change merges",
      line: "when the checks on GitHub pass",
      settings: {
        system: "GitHub",
        does: "Runs the checks, then merges the change into main.",
        when: "At once",
        max: "One at a time",
        limit: "24 hours",
        merges: true
      },
      exits: [{ id: "out", label: "film it again", to: "film" }],
      where: ".github/rulesets/main.json"
    },
    {
      id: "vperson",
      kind: "person",
      area: "videos",
      x: 918,
      y: 500,
      name: "A person answers",
      line: "on the card of the video",
      settings: {
        who: "Any admin",
        at: "The Tutorial videos page",
        sees: "What is wrong, a picture, and the change that Claude suggests."
      },
      exits: [{ id: "ok", label: "accept, or tell Claude what to do", to: "change" }, { id: "no", label: "reject", to: "nochange" }],
      note: ["What waits here", "One question can be about a video in many languages."],
      where: "apps/admin/src/pageVideos.ts"
    },
    {
      id: "nochange",
      kind: "end",
      area: "videos",
      x: 1224,
      y: 550,
      name: "No change",
      line: "the video stays as it is",
      settings: {
        state: "Rejected",
        means: "The team wants no change."
      },
      exits: []
    },
    {
      id: "s-fail",
      kind: "source",
      area: "issues",
      x: 0,
      y: 0,
      name: "Phone and server failures",
      line: "every 15 minutes",
      settings: {
        watches: "Failures that phones, browsers and server jobs record.",
        when: "Every 15 minutes",
        counts: "The kind of failure is new, or it came back after its fix.",
        max: "20 kinds"
      },
      exits: [{ id: "out", label: "a problem", to: "real" }],
      where: ".github/workflows/user-issues.yml"
    },
    {
      id: "s-sent",
      kind: "source",
      area: "issues",
      x: 0,
      y: 165,
      name: "Reports and emails",
      line: "from people who use the app",
      settings: {
        watches: "Problems that people send from the app, and emails to contact@langquest.org.",
        when: "Every 15 minutes",
        counts: "The report or the email is new.",
        max: "20 reports"
      },
      exits: [{ id: "out", label: "a problem", to: "real" }],
      where: ".github/workflows/user-issues.yml"
    },
    {
      id: "s-night",
      kind: "source",
      area: "issues",
      x: 0,
      y: 330,
      name: "Nightly tests",
      line: "web 7:30 PM, phones 1:30 AM",
      settings: {
        watches: "The tests of the app on the web, on Android and on iPhone.",
        when: "Every night",
        counts: "The test failed."
      },
      exits: [{ id: "out", label: "an issue", to: "who" }],
      where: ".github/workflows/phone-tests.yml"
    },
    {
      id: "s-research",
      kind: "source",
      area: "issues",
      x: 0,
      y: 495,
      name: "Claude's research",
      line: "every day at 6:23 AM",
      settings: {
        watches: "The code, security news, new versions, and mistakes like those that we fixed.",
        when: "Every day at 6:23 AM",
        counts: "Claude can show the place in the code, and recommends a fix."
      },
      exits: [{ id: "out", label: "an issue", to: "who" }],
      where: ".github/workflows/user-issues.yml"
    },
    {
      id: "s-person",
      kind: "source",
      area: "issues",
      x: 0,
      y: 660,
      name: "A person writes an issue",
      line: "on the Issues page",
      settings: {
        watches: "New issue on the Issues page. Older issues came from Linear.",
        when: "At any time",
        counts: "Every issue counts."
      },
      exits: [{ id: "out", label: "an issue", to: "who" }],
      where: "apps/admin/src/pageIssueList.ts"
    },
    {
      id: "real",
      kind: "check",
      area: "issues",
      x: 306,
      y: 0,
      name: "Is it a real problem?",
      line: "Claude looks every 15 minutes",
      settings: {
        by: "Claude",
        question: "Did a real person hit this, and is it still in the app?",
        max: "20 kinds of failure"
      },
      exits: [{ id: "yes", label: "yes: a new issue", to: "who" }, { id: "no", label: "no", to: "noissue" }],
      rules: [
        {
          to: "no",
          any: [
            { text: "It came from our own test accounts or from a test robot" },
            { text: "A change that is already live fixed it" },
            { text: "The team already has an issue for it: Claude adds a comment there" }
          ]
        }
      ],
      otherwise: "yes",
      where: ".agents/skills/user-issues/SKILL.md"
    },
    {
      id: "noissue",
      kind: "end",
      area: "issues",
      x: 612,
      y: 0,
      name: "No new issue",
      line: "the team closes it here",
      settings: {
        state: "No issue",
        means: "Nothing to fix, or the team already has it."
      },
      exits: []
    },
    {
      id: "who",
      kind: "check",
      area: "issues",
      x: 612,
      y: 230,
      name: "Who takes it?",
      line: "code reads where the issue came from",
      settings: {
        by: "Code",
        question: "Can Claude take this issue, or must a person start it?"
      },
      exits: [{ id: "claude", label: "Claude takes it", to: "fix" }, { id: "person", label: "a person must start it", to: "start" }],
      rules: [
        {
          to: "person",
          any: [
            { text: "A developer already works on it" }
          ]
        },
        {
          to: "claude",
          any: [
            { text: "An admin told Claude what to do on its card" },
            { text: "It came from failures, reports or emails" },
            { text: "A film check found a fault of the app" },
            { text: "It came from Claude's research, and Claude recommends a fix" },
            { text: "One nightly test failed two nights" },
            { text: "It has the label Found by Claude" }
          ]
        }
      ],
      otherwise: "person",
      where: "scripts/user-issues-text.mjs and ops_user_issue_order"
    },
    {
      id: "fix",
      kind: "claude",
      area: "issues",
      x: 918,
      y: 150,
      name: "Claude finds the cause and writes the fix",
      line: "every 15 minutes, 3 at a time",
      settings: {
        job: "Make the problem happen again. Prove the cause. Then write the smallest change that fixes it, with a test that proves it.",
        model: "Opus or Sonnet, by how hard it is",
        effort: "Medium or High",
        when: "Every 15 minutes",
        max: "3 issues",
        tries: "3",
        limit: "110 minutes",
        may: ["Read the code", "Change files", "Run the tests", "Read production, no personal data", "Search the web"],
        mayChange: "The code, but never workflows, packages, secrets or its own rules",
        pauseMax: "10",
        pauseAt: "yes"
      },
      exits: [{ id: "out", label: "a fix", to: "tests" }, { id: "ask", label: "a person must choose", to: "answer" }, { id: "stop", label: "no proof after 3 tries", to: "answer" }],
      note: ["What waits here", "While more than 10 fixes wait for a yes, Claude starts only three things: what a person reported, what an admin asked, and faults that a film check found."],
      where: ".agents/skills/user-issues/SKILL.md"
    },
    {
      id: "tests",
      kind: "check",
      area: "issues",
      x: 1224,
      y: 150,
      name: "Is the fix good?",
      line: "the tests, and a second Claude",
      settings: {
        by: "Code",
        question: "Do the tests pass? Does a second Claude agree, from the change alone?",
        guard: "tests"
      },
      exits: [{ id: "yes", label: "yes", to: "may" }, { id: "no", label: "no: try again", to: "fix" }, { id: "stop", label: "no, after 3 tries", to: "yes" }],
      rules: [
        {
          to: "yes",
          any: [
            { text: "The tests pass, the cause has a proof, and the second Claude agrees" }
          ]
        },
        {
          to: "stop",
          any: [
            { text: "Claude tried 3 times" }
          ]
        }
      ],
      otherwise: "no",
      where: "scripts/agent-team.mjs, gate"
    },
    {
      id: "may",
      kind: "check",
      area: "issues",
      x: 1530,
      y: 150,
      name: "May it merge with no person?",
      line: "the rule that we agreed on Nov 19",
      settings: {
        by: "Code",
        question: "Is the fix safe enough to merge with no person?",
        guard: "merge"
      },
      exits: [{ id: "alone", label: "yes: it merges alone", to: "merge" }, { id: "person", label: "no: a person looks", to: "yes" }],
      rules: [
        {
          to: "person",
          any: [
            { text: "It changes data, sync, the server, sign-in, permissions, privacy, packages or the agents", locked: true },
            { text: "It changes the look, the use, the navigation or the meaning of words" },
            { text: "It needs a product choice" },
            { text: "A developer claimed the issue" },
            { text: "An admin asked to see the fix first" }
          ]
        },
        {
          to: "alone",
          any: [
            { text: "A film check found the fault, and it is a plain fault" }
          ]
        }
      ],
      otherwise: "person",
      note: ["What this rule does today", 'The setting is "ask". So each fix waits for a person. The one exception is a plain fault that a film check found.'],
      where: "scripts/agent-team.mjs, gate, and .github/agent-team.json"
    },
    {
      id: "yes",
      kind: "person",
      area: "issues",
      x: 1530,
      y: 500,
      name: "A person says yes to the fix",
      line: "Merge button on the card",
      settings: {
        who: "Any admin, or the developer who claimed it",
        at: "The User issues page",
        sees: "What the fix changes for people, the proof, and pictures before and after."
      },
      exits: [{ id: "ok", label: "merge it", to: "merge" }, { id: "again", label: "change it", to: "fix" }, { id: "no", label: "close it", to: "canceled" }],
      note: ["What waits here", "Each issue here has a fix. A person must look at the fix and merge it."],
      where: "apps/admin/src/pageFace.ts"
    },
    {
      id: "merge",
      kind: "auto",
      area: "issues",
      x: 1836,
      y: 150,
      name: "Checks run, then it merges",
      line: "3 tries, then a person looks",
      settings: {
        system: "GitHub",
        does: "Runs all the checks again, then merges the fix into main.",
        when: "At once",
        max: "One at a time",
        limit: "24 hours",
        merges: true
      },
      exits: [{ id: "ok", label: "merged", to: "live" }, { id: "stop", label: "failed 3 times", to: "yes" }],
      where: ".github/rulesets/main.json"
    },
    {
      id: "live",
      kind: "auto",
      area: "issues",
      x: 2142,
      y: 150,
      name: "Goes live",
      line: "web, app update or a new store build",
      settings: {
        system: "GitHub and the stores",
        does: "Puts the change on the web and on phones.",
        when: "At once",
        merges: false
      },
      exits: [{ id: "ok", label: "live", to: "gone" }, { id: "film", label: "a screen changed: film its videos again", to: "film" }],
      where: ".github/workflows/linear-sync.yml"
    },
    {
      id: "gone",
      kind: "check",
      area: "issues",
      x: 2142,
      y: 410,
      name: "Is the problem gone?",
      line: "the watch looks for it again",
      settings: {
        by: "Claude",
        question: "Did the failure come back on a build that has the fix?",
        max: "Each issue 3 times at most"
      },
      exits: [{ id: "yes", label: "yes", to: "closed" }, { id: "no", label: "no: it came back", to: "fix" }],
      rules: [
        {
          to: "no",
          any: [
            { text: "People hit the problem again after the fix" }
          ]
        }
      ],
      otherwise: "yes",
      where: ".agents/skills/merge-issues/SKILL.md"
    },
    {
      id: "closed",
      kind: "end",
      area: "issues",
      x: 2142,
      y: 640,
      name: "Live",
      line: "the fix is in the app",
      settings: {
        state: "Live",
        means: "The fix is live and the issue is closed."
      },
      exits: []
    },
    {
      id: "answer",
      kind: "person",
      area: "issues",
      x: 1224,
      y: 500,
      name: "A person answers Claude",
      line: "on the card of the issue",
      settings: {
        who: "Any admin",
        at: "The User issues page",
        sees: "What Claude found, and the choice that Claude needs."
      },
      exits: [{ id: "ok", label: "the answer", to: "fix" }, { id: "no", label: "close it", to: "canceled" }],
      note: ["What waits here", "Claude asked a question on the card, or stopped because it found no proof of the cause."],
      where: "apps/admin/src/pageAsk.ts"
    },
    {
      id: "start",
      kind: "person",
      area: "issues",
      x: 918,
      y: 550,
      name: "A person starts the work",
      line: "nothing tells a person to start",
      settings: {
        who: "A developer, or a Claude thread that a person starts",
        at: "The Issues page",
        sees: "The title and the text of the issue."
      },
      exits: [{ id: "ok", label: "a fix", to: "yes" }, { id: "no", label: "close it", to: "canceled" }],
      note: ["Why issues wait here", "No code gives an issue that a person writes to Claude. So each of them waits for a person to start it."],
      where: "No code does this step"
    },
    {
      id: "canceled",
      kind: "end",
      area: "issues",
      x: 1836,
      y: 660,
      name: "Canceled",
      line: "the team does not fix it",
      settings: {
        state: "Canceled or duplicate",
        means: "The team does not fix it."
      },
      exits: []
    }
  ]
};

// apps/admin/map/model.ts
var WHEN = ["At once", "Every 15 minutes", "Every hour", "Every night at 3 AM", "Every day at 9 AM", "Every Monday at 9 AM"];
var CLAUDE_MAY = ["Read the code", "Change files", "Run the tests", "Read production, no personal data", "Search the web"];
var field = (key, label, type = "text", options) => ({ key, label, type, ...options ? { options } : {} });
var BASE = {
  source: {
    name: "Source",
    about: "Work starts here",
    color: "ink",
    fields: [field("watches", "Watches", "long"), field("when", "Looks", "pick", WHEN), field("counts", "Counts as new", "long"), field("max", "At most, each time")]
  },
  check: {
    name: "Check",
    about: "Decides where work goes next",
    color: "blue",
    fields: [
      field("question", "Question", "long"),
      field("by", "Who decides", "one", ["Code", "Claude"]),
      field("guard", "Protects", "one", [["", "Nothing, it only sorts"], ["tests", "No merge without tests"], ["merge", "No merge without a person or a rule"], ["both", "Both"]]),
      field("max", "At most, each time"),
      field("perDay", "Can do each day", "number")
    ]
  },
  claude: {
    name: "Claude",
    about: "Claude does a job",
    color: "violet",
    fields: [
      field("job", "Instructions", "long"),
      field("model", "Model", "one", ["Opus or Sonnet, by how hard it is", "Opus", "Sonnet", "Haiku"]),
      field("effort", "Effort", "one", ["Medium or High", "Low", "Medium", "High"]),
      field("when", "Works", "pick", WHEN),
      field("max", "At most, each time"),
      field("tries", "Tries, then stops", "number"),
      field("limit", "Time limit"),
      field("may", "May", "many", CLAUDE_MAY),
      field("mayChange", "May change", "long"),
      field("pauseMax", "Stops while more than", "number"),
      field("pauseAt", "wait at", "stage"),
      field("perDay", "Can do each day", "number")
    ]
  },
  person: {
    name: "Person",
    about: "Work waits for a person",
    color: "amber",
    fields: [field("who", "Who"), field("at", "Where"), field("sees", "Sees", "long"), field("remind", "Reminder after")]
  },
  auto: {
    name: "Machine",
    about: "GitHub, YouTube or the stores",
    color: "grey",
    fields: [
      field("system", "Machine"),
      field("does", "Does", "long"),
      field("when", "Works", "pick", WHEN),
      field("max", "At most, each time"),
      field("limit", "Time limit"),
      field("merges", "Merges a change into the app", "yesno"),
      field("perDay", "Can do each day", "number")
    ]
  },
  end: { name: "End", about: "Work stops here", color: "green", fields: [field("state", "People see"), field("means", "Means", "long")] }
};
var KIND_COLORS = ["ink", "blue", "violet", "amber", "grey", "green", "pink", "teal"];
var AREA_COLORS = ["blue", "sand", "green", "violet", "grey"];
var listOf = (value) => Array.isArray(value) ? value : value ? [value] : [];
function numberIn(value) {
  const n = parseFloat(String(value ?? "").replace(",", ""));
  return Number.isFinite(n) ? n : 0;
}
var isBase = (id) => Object.hasOwn(BASE, id);
var stageOf = (map, id) => map.stages.find((s) => s.id === id);
var allExits = (map) => map.stages.flatMap((stage) => stage.exits.map((exit) => ({ stage, exit })));
function kindOf(map, id) {
  const own = map.kinds.find((k) => k.id === id);
  if (own) return { ...own, fields: [...BASE[own.like].fields, ...own.fields] };
  const like = isBase(id) ? id : "auto";
  return { ...BASE[like], id, like };
}
var likeOf = (map, stage) => kindOf(map, stage.kind).like;
var changesFiles = (map, stage) => likeOf(map, stage) === "claude" && listOf(stage.settings.may).includes("Change files");
function reachesMerge(map, from, stops) {
  const seen = /* @__PURE__ */ new Set();
  const todo = [from];
  for (let at = todo.pop(); at; at = todo.pop()) {
    for (const exit of at.exits) {
      const next = stageOf(map, exit.to);
      if (!next || seen.has(next.id)) continue;
      if (likeOf(map, next) === "auto" && next.settings.merges) return true;
      if (stops(next)) continue;
      seen.add(next.id);
      todo.push(next);
    }
  }
  return false;
}
var guards = (map, stage, what) => likeOf(map, stage) === "check" && [what, "both"].includes(String(stage.settings.guard));
var mergesUntested = (map, from) => reachesMerge(map, from, (s) => guards(map, s, "tests"));
var mergesUnapproved = (map, from) => reachesMerge(map, from, (s) => likeOf(map, s) === "person" || guards(map, s, "merge"));
var fits = (map, which, stage) => !which || (!which.stage || which.stage === stage.id) && (!which.kind || which.kind === stage.kind || which.kind === likeOf(map, stage)) && (!which.area || which.area === stage.area);
function refusal(map, stage, exit, to) {
  const across = stage.area !== to.area;
  if (likeOf(map, to) === "source") return "Work starts at a source. Nothing can go into it.";
  if (to.id === stage.id) return "A stage cannot send work to itself. Put a check between, with a limit of tries.";
  if (across && likeOf(map, stage) === "source") return "A source can only send work to a stage in its own area.";
  if (across && likeOf(map, to) === "end") return "Use an end in the same area.";
  const limit = map.limits.find((l) => fits(map, l.from, stage) && fits(map, l.to, to) && (!l.across || across));
  if (limit) return limit.why || "This map does not allow this line.";
  const makers = map.stages.filter((s) => changesFiles(map, s));
  const risks = () => makers.map((s) => ({ untested: mergesUntested(map, s), unapproved: mergesUnapproved(map, s) }));
  const before = risks();
  const was = exit.to;
  exit.to = to.id;
  const after = risks();
  exit.to = was;
  if (after.some((r, i) => r.untested && !before[i].untested)) return "Claude's change would merge with no test. Go through a check with tests first.";
  if (after.some((r, i) => r.unapproved && !before[i].unapproved)) return "Claude's change would merge with no person and no merge rule. Go through one of them first.";
  return "";
}
function clearLine(exit) {
  delete exit.shape;
  delete exit.enter;
  delete exit.leave;
}
function freshId(map, prefix) {
  let n = 1;
  while (map.stages.some((s) => s.id === prefix + n || s.exits.some((e) => e.id === prefix + n))) n += 1;
  return prefix + n;
}
var FIRST_EXITS = {
  source: [["out", "done"]],
  claude: [["out", "done"]],
  auto: [["out", "done"]],
  end: [],
  check: [["yes", "yes"], ["no", "no"]],
  person: [["ok", "accept"], ["no", "reject"]]
};
function firstSetting(like, f) {
  if (f.type === "many") return ["Read the code"];
  if (f.type === "yesno") return false;
  if (like === "claude" && f.key === "max") return "3";
  return { when: "At once", model: "Sonnet", effort: "Medium", tries: "3", by: "Code", who: "Any admin" }[f.key] ?? "";
}
function newStage(map, kindId, area, x, y) {
  const kind = kindOf(map, kindId);
  const stage = {
    id: freshId(map, "n"),
    kind: kindId,
    area,
    x: Math.round(x),
    y: Math.round(y),
    name: `New ${kind.name.toLowerCase()}`,
    line: "",
    settings: Object.fromEntries(kind.fields.map((f) => [f.key, firstSetting(kind.like, f)])),
    exits: FIRST_EXITS[kind.like].map(([id, label]) => ({ id, label, to: null }))
  };
  if (kind.like === "check") {
    stage.rules = [{ to: "yes", any: [{ text: "" }] }];
    stage.otherwise = "no";
  }
  return stage;
}
function takeOut(map, id) {
  const gone = stageOf(map, id);
  if (!gone) return;
  const next = gone.exits.find((e) => e.to && e.to !== id)?.to;
  map.stages = map.stages.filter((s) => s !== gone);
  for (const { stage, exit } of allExits(map)) {
    if (exit.to !== id) continue;
    exit.to = null;
    clearLine(exit);
    const to = stageOf(map, next);
    if (to && !refusal(map, stage, exit, to)) exit.to = to.id;
  }
  for (const s of map.stages) if (s.settings.pauseAt === id) s.settings.pauseAt = "";
}
var hasLocked = (stage, exitId) => (stage.rules ?? []).some((g) => (!exitId || g.to === exitId) && g.any.some((r) => r.locked));

// apps/admin/map/steps.ts
var COLUMN = 306;
var ROW = 220;
var Refused = class extends Error {
};
var refuse = (why) => {
  throw new Refused(why);
};
var text = (v) => String(v ?? "");
var given = (v) => v !== void 0 && v !== null && v !== "";
function need(step, ...keys) {
  for (const k of keys) if (!given(step[k])) refuse(`${step.op} needs ${k}`);
}
var theStage = (map, id) => stageOf(map, text(id)) ?? refuse(`no stage ${text(id)}`);
var theExit = (stage, id) => stage.exits.find((e) => e.id === text(id)) ?? refuse(`"${stage.name}" has no exit ${text(id)}. It has: ${stage.exits.map((e) => e.id).join(", ") || "none"}`);
var theArea = (map, id) => map.areas.find((a) => a.id === text(id)) ?? refuse(`no area ${text(id)}`);
var pickColor = (colors, asked, other) => colors.includes(text(asked)) ? text(asked) : other;
function setSettings(map, stage, settings) {
  const fields = kindOf(map, stage.kind).fields;
  for (const [key, value] of Object.entries(settings ?? {})) {
    const field2 = fields.find((f) => f.key === key) ?? refuse(`a stage of the kind ${stage.kind} has no setting ${key}. It has: ${fields.map((f) => f.key).join(", ")}`);
    stage.settings[key] = settingFrom(map, field2, value);
  }
}
function settingFrom(map, field2, value) {
  if (field2.type === "many") return CLAUDE_MAY.filter((c) => listOf(value).includes(c));
  if (field2.type === "yesno") return value === true || value === "true";
  const v = text(value);
  if (field2.type === "stage" && v) theStage(map, v);
  const values = (field2.options ?? []).map((o) => Array.isArray(o) ? o[0] : o);
  if (field2.type === "one" && !values.includes(v)) refuse(`${field2.key} must be one of: ${values.map((o) => o || "(empty)").join(" | ")}`);
  return v;
}
function setRules(stage, step) {
  if (step.rules) {
    const locked = (stage.rules ?? []).flatMap((g) => g.any.filter((r) => r.locked).map((rule) => ({ to: g.to, rule })));
    const groups = listOf(step.rules).map((g) => ({
      to: theExit(stage, g.to).id,
      any: listOf(g.any).map((r) => ({ text: text(r?.text ?? r) })).filter((r) => !locked.some((l) => l.rule.text === r.text))
    }));
    for (const l of [...locked].reverse()) {
      const at = groups.findIndex((g) => g.to === l.to);
      const [group] = at < 0 ? [{ to: l.to, any: [] }] : groups.splice(at, 1);
      group.any.unshift(l.rule);
      groups.unshift(group);
    }
    stage.rules = groups.filter((g) => g.any.length);
  }
  if (given(step.otherwise)) stage.otherwise = theExit(stage, step.otherwise).id;
}
var connect = (map, step) => {
  const stage = theStage(map, step.stage);
  const exit = theExit(stage, step.exit);
  const to = theStage(map, step.to);
  const why = refusal(map, stage, exit, to);
  if (why) refuse(`"${stage.name}" \u2192 "${to.name}": ${why}`);
  exit.to = to.id;
  clearLine(exit);
  return `Connected "${stage.name}" to "${to.name}"`;
};
var STEPS = {
  add_stage(map, step, later) {
    need(step, "id", "kind", "name");
    const id = text(step.id);
    if (stageOf(map, id)) refuse(`the id ${id} is in use`);
    if (!isBase(text(step.kind)) && !map.kinds.some((k) => k.id === step.kind)) refuse(`no kind ${text(step.kind)}`);
    const near = stageOf(map, text(step.after)) ?? stageOf(map, text(step.before));
    const area = given(step.area) ? theArea(map, step.area).id : near?.area ?? map.areas[0].id;
    const stage = newStage(map, text(step.kind), area, near ? near.x + (step.after ? COLUMN : -COLUMN) : 0, near?.y ?? 0);
    Object.assign(stage, { id, name: text(step.name), line: text(step.line), unplaced: "near" });
    const exits = listOf(step.exits);
    if (exits.length) stage.exits = exits.map((e, i) => ({ id: text(e.id || `e${i + 1}`), label: text(e.label || "done"), to: null }));
    if (likeOf(map, stage) === "end") stage.exits = [];
    map.stages.push(stage);
    setSettings(map, stage, step.settings);
    if (likeOf(map, stage) === "check") setRules(stage, step);
    exits.forEach((e, i) => {
      if (e.to) later.push(() => connect(map, { op: "connect", stage: id, exit: stage.exits[i]?.id, to: e.to }, later));
    });
    return `Added "${stage.name}"`;
  },
  edit_stage(map, step) {
    const stage = theStage(map, step.id);
    if (given(step.name)) stage.name = text(step.name);
    if (step.line !== void 0 && step.line !== null) stage.line = text(step.line);
    if (given(step.area)) {
      stage.area = theArea(map, step.area).id;
      stage.unplaced = "near";
    }
    setSettings(map, stage, step.settings);
    return `Changed "${stage.name}"`;
  },
  remove_stage(map, step) {
    const stage = theStage(map, step.id);
    if (hasLocked(stage)) refuse(`"${stage.name}" holds a locked rule that protects the data of the teams`);
    takeOut(map, stage.id);
    return `Removed "${stage.name}"`;
  },
  connect,
  disconnect(map, step) {
    const exit = theExit(theStage(map, step.stage), step.exit);
    exit.to = null;
    clearLine(exit);
    return `Disconnected "${exit.label}"`;
  },
  add_exit(map, step, later) {
    const stage = theStage(map, step.stage);
    if (["end", "source"].includes(likeOf(map, stage))) refuse("a source has one exit and an end has none");
    need(step, "id", "label");
    if (stage.exits.some((e) => e.id === step.id)) refuse(`the exit ${text(step.id)} is in use`);
    stage.exits.push({ id: text(step.id), label: text(step.label), to: null });
    if (step.to) connect(map, { op: "connect", stage: stage.id, exit: step.id, to: step.to }, later);
    return `Added the exit "${text(step.label)}" to "${stage.name}"`;
  },
  edit_exit(map, step) {
    const stage = theStage(map, step.stage);
    need(step, "label");
    theExit(stage, step.exit).label = text(step.label);
    return `Renamed an exit of "${stage.name}"`;
  },
  remove_exit(map, step) {
    const stage = theStage(map, step.stage);
    const exit = theExit(stage, step.exit);
    if (hasLocked(stage, exit.id)) refuse("this exit holds a locked rule");
    stage.exits = stage.exits.filter((e) => e !== exit);
    if (stage.rules) stage.rules = stage.rules.filter((g) => g.to !== exit.id);
    if (stage.otherwise === exit.id) {
      if (stage.exits[0]) stage.otherwise = stage.exits[0].id;
      else delete stage.otherwise;
    }
    return `Removed the exit "${exit.label}"`;
  },
  set_rules(map, step) {
    const stage = theStage(map, step.stage);
    if (likeOf(map, stage) !== "check") refuse("only a check has rules");
    setRules(stage, step);
    return `Changed the rules of "${stage.name}"`;
  },
  move_stage(map, step) {
    const stage = theStage(map, step.id);
    const beside = step.after ?? step.before ?? step.below ?? step.above;
    if (given(beside)) {
      const other = theStage(map, beside);
      stage.area = other.area;
      stage.x = other.x + (step.after ? COLUMN : step.before ? -COLUMN : 0);
      stage.y = other.y + (step.below ? ROW : step.above ? -ROW : 0);
    } else {
      if (given(step.x)) stage.x = numberIn(text(step.x));
      if (given(step.y)) stage.y = Math.max(0, numberIn(text(step.y)));
    }
    stage.unplaced = "near";
    return `Moved "${stage.name}"`;
  },
  set_line(map, step) {
    const exit = theExit(theStage(map, step.stage), step.exit);
    clearLine(exit);
    if (["left", "right", "top", "bottom"].includes(text(step.enter))) exit.enter = step.enter;
    if (step.leave === "left" || step.leave === "right") exit.leave = step.leave;
    return `Placed the line "${exit.label}"`;
  },
  arrange(map, step) {
    for (const stage of map.stages) {
      if (given(step.area) && stage.area !== step.area) continue;
      stage.unplaced = "area";
      stage.exits.forEach(clearLine);
    }
    return "Arranged the stages";
  },
  add_area(map, step) {
    need(step, "id", "name");
    if (map.areas.some((a) => a.id === step.id)) refuse(`the area ${text(step.id)} is in use`);
    const area = { id: text(step.id), name: text(step.name), unit: text(step.line), color: pickColor(AREA_COLORS, step.color, AREA_COLORS[map.areas.length % AREA_COLORS.length]) };
    if (step.first) map.areas.unshift(area);
    else map.areas.push(area);
    return `Added the area "${area.name}"`;
  },
  edit_area(map, step) {
    const area = theArea(map, step.id);
    if (given(step.name)) area.name = text(step.name);
    if (step.line !== void 0) area.unit = text(step.line);
    area.color = pickColor(AREA_COLORS, step.color, area.color);
    return `Changed the area "${area.name}"`;
  },
  remove_area(map, step) {
    const area = theArea(map, step.id);
    if (map.stages.some((s) => s.area === area.id)) refuse(`"${area.name}" still holds stages`);
    if (map.areas.length < 2) refuse("a map needs one area");
    map.areas = map.areas.filter((a) => a !== area);
    return `Removed the area "${area.name}"`;
  },
  add_kind(map, step) {
    need(step, "id", "name", "like");
    const id = text(step.id);
    if (isBase(id) || map.kinds.some((k) => k.id === id)) refuse(`the kind ${id} is in use`);
    const like = text(step.like);
    if (!isBase(like)) return refuse(`like must be one of ${Object.keys(BASE).join(", ")}`);
    const types = ["long", "number", "yesno"];
    const fields = listOf(step.fields).map((f) => ({
      key: text(f.key || f.label).replace(/\W+/g, "_"),
      label: text(f.label || f.key),
      type: f.type && types.includes(f.type) ? f.type : "text"
    }));
    map.kinds.push({ id, name: text(step.name), about: text(step.about), like, color: pickColor(KIND_COLORS, step.color, "teal"), fields });
    return `Added the kind of stage "${text(step.name)}"`;
  },
  remove_kind(map, step) {
    if (map.stages.some((s) => s.kind === step.id)) refuse("stages of this kind are on the map");
    map.kinds = map.kinds.filter((k) => k.id !== step.id);
    return "Removed a kind of stage";
  },
  add_limit(map, step) {
    need(step, "why");
    if (!step.from && !step.to) refuse("say from or to");
    let n = 1;
    while (map.limits.some((l) => l.id === `l${n}`)) n += 1;
    map.limits.push({ id: `l${n}`, from: step.from ?? null, to: step.to ?? null, ...step.across ? { across: true } : {}, why: text(step.why) });
    return "Added a rule for lines";
  },
  remove_limit(map, step) {
    if (!map.limits.some((l) => l.id === step.id)) refuse(`no rule for lines ${text(step.id)}`);
    map.limits = map.limits.filter((l) => l.id !== step.id);
    return "Removed a rule for lines";
  }
};
var STEP_NAMES = Object.keys(STEPS);
function mapForClaude(map, live) {
  const filled = (settings) => Object.fromEntries(Object.entries(settings).filter(([, v]) => v !== "" && v !== false && !(Array.isArray(v) && !v.length)));
  return JSON.stringify({
    areas: map.areas.map((a) => ({ id: a.id, name: a.name })),
    kinds: map.kinds,
    limits: map.limits,
    stages: map.stages.map((s) => {
      const issues = Object.entries(live.issues[s.id] ?? {}).map(([source, list]) => [source, list?.length ?? 0]);
      return {
        id: s.id,
        kind: s.kind,
        area: s.area,
        name: s.name,
        line: s.line || void 0,
        settings: filled(s.settings),
        rules: s.rules?.map((g) => ({ to: g.to, any: g.any.map((r) => r.locked ? { text: r.text, locked: true } : r.text) })),
        otherwise: s.otherwise,
        exits: s.exits.map((e) => ({ id: e.id, label: e.label, to: e.to })),
        issuesThatWait: issues.length ? Object.fromEntries(issues) : void 0,
        videosThatWait: s.id === "youtube" ? void 0 : live.videos[s.id] || void 0,
        dollarsOfTokens: live.cost[s.id] ? Math.round(live.cost[s.id]) : void 0,
        howItDid: live.facts[s.id],
        note: s.note?.[1]
      };
    })
  });
}

// apps/admin/map/checks.ts
var NO_LIVE = { issues: {}, videos: {}, youtube: { now: 0, old: 0, none: 0 }, cost: {}, used: 0, days: 0, facts: {} };
var issueCount = (live, id) => Object.values(live.issues[id] ?? {}).reduce((sum, list) => sum + (list?.length ?? 0), 0);
var waitsAt = (live, id) => Math.max(issueCount(live, id), id === "youtube" ? 0 : live.videos[id] ?? 0);
function reached(map) {
  const todo = map.stages.filter((s) => likeOf(map, s) === "source");
  const seen = new Set(todo.map((s) => s.id));
  for (let at = todo.pop(); at; at = todo.pop()) {
    for (const exit of at.exits) {
      const next = stageOf(map, exit.to);
      if (next && !seen.has(next.id)) {
        seen.add(next.id);
        todo.push(next);
      }
    }
  }
  return seen;
}
function canEnd(map) {
  const ends = new Set(map.stages.filter((s) => likeOf(map, s) === "end").map((s) => s.id));
  for (let grew = true; grew; ) {
    grew = false;
    for (const { stage, exit } of allExits(map)) if (exit.to && ends.has(exit.to) && !ends.has(stage.id)) {
      ends.add(stage.id);
      grew = true;
    }
  }
  return ends;
}
function endlessCircles(map) {
  const stops = (s) => likeOf(map, s) === "person" || likeOf(map, s) === "claude" && numberIn(s.settings.tries) > 0;
  const done = /* @__PURE__ */ new Set();
  const path = [];
  const circles = [];
  const visit = (stage) => {
    path.push(stage);
    for (const exit of stage.exits) {
      const next = stageOf(map, exit.to);
      if (!next || stops(next) || done.has(next.id)) continue;
      if (path.includes(next)) circles.push(path.slice(path.indexOf(next)));
      else visit(next);
    }
    path.pop();
    done.add(stage.id);
  };
  for (const s of map.stages) if (!stops(s) && !done.has(s.id)) visit(s);
  return circles;
}
function findingsOf(map, live = NO_LIVE) {
  const found = [];
  const add = (bad, stage, key, text2, ask) => {
    if (!found.some((f) => f.key === `${stage.id}:${key}`)) found.push({ bad, stage: stage.id, key: `${stage.id}:${key}`, text: text2, ask });
  };
  for (const circle of endlessCircles(map)) {
    const claude = circle.some((s) => likeOf(map, s) === "claude" || s.settings.by === "Claude");
    add(
      true,
      circle[0],
      "circle",
      `Work can go round for ever: ${[...circle, circle[0]].map((s) => s.name).join(" \u2192 ")}.${claude ? " Claude uses tokens each time round." : ""}`,
      "Stop this endless circle. Add a limit of tries or a person."
    );
  }
  const comes = reached(map);
  const ends = canEnd(map);
  for (const s of map.stages) {
    const like = likeOf(map, s);
    const name = `"${s.name}"`;
    for (const e of s.exits) if (!e.to) add(true, s, `open-${e.id}`, `${name}: "${e.label}" goes nowhere.`, `Connect "${e.label}" of ${name} to the right stage.`);
    if (like !== "end" && !s.exits.length) add(true, s, "no-exit", `${name} has no exit.`, "Give this stage an exit.");
    if (!comes.has(s.id)) add(true, s, "alone", `Nothing comes to ${name}.`, `Connect ${name} or remove it.`);
    else if (!ends.has(s.id) && s.exits.length && s.exits.every((e) => e.to)) add(true, s, "stuck", `Work that comes to ${name} can never finish.`, `Give the work at ${name} a way to an end.`);
    if (map.stages.some((o) => o !== s && o.name === s.name && o.area === s.area && o.id < s.id)) add(false, s, "twin", `Two stages have the name ${name}.`, "Give these two stages different names.");
    if (like === "check") lookAtCheck(s, add);
    if (like === "claude") lookAtClaude(map, live, s, add);
    if (like === "source" && !String(s.settings.watches ?? "").trim()) add(true, s, "watches", `${name} does not say what it watches.`, "Say what this source watches.");
    lookAtWait(map, live, s, add);
    if (changesFiles(map, s)) {
      if (mergesUntested(map, s)) add(true, s, "untested", `${name}: the change can merge with no test.`, "Put a check with tests before the merge.");
      if (mergesUnapproved(map, s)) add(true, s, "unapproved", `${name}: the change can merge with no person and no merge rule.`, "Put a person or a merge rule before the merge.");
    }
  }
  const hidden = listOf(map.hidden);
  return found.filter((f) => f.bad || !hidden.includes(f.key)).sort((a, b) => Number(b.bad) - Number(a.bad));
}
function lookAtCheck(s, add) {
  const name = `"${s.name}"`;
  const rules = s.rules ?? [];
  if (!s.exits.some((e) => e.id === s.otherwise)) add(true, s, "otherwise", `${name} does not say where work goes when no rule is true.`, "Choose where this work goes.");
  if (rules.some((g) => !g.any.length || g.any.some((r) => !r.text.trim()))) add(true, s, "empty-rule", `${name} has an empty rule.`, `Suggest the missing rules for ${name}.`);
  for (const e of s.exits) {
    if (e.id !== s.otherwise && !rules.some((g) => g.to === e.id)) add(true, s, `no-rule-${e.id}`, `${name}: no rule sends work to "${e.label}".`, `Write the rules for "${e.label}" in ${name}.`);
  }
  if (s.settings.by === "Claude" && !s.settings.max && !/night|day/i.test(String(s.settings.when ?? ""))) {
    add(false, s, "no-limit", `${name} has no limit. Claude reads each item, however many come.`, `Set a sensible limit for ${name}.`);
  }
}
function lookAtClaude(map, live, s, add) {
  const name = `"${s.name}"`;
  const tries = numberIn(s.settings.tries);
  if (!String(s.settings.job ?? "").trim()) add(true, s, "job", `${name} has no instructions.`, `Write the instructions for ${name}.`);
  if (!(tries > 0)) add(true, s, "tries", `${name} has no limit of tries. Claude can use tokens for ever.`, "Set a limit of tries.");
  else if (tries > 5) add(false, s, "many-tries", `${name} tries ${tries} times. After 3 tries, a person usually helps more than another try.`, "Set 3 tries and send the rest to a person.");
  if (!numberIn(s.settings.max)) add(false, s, "no-limit", `${name} has no limit for each start. A busy day can use all the tokens.`, "Set a limit for each start.");
  const pause = stageOf(map, String(s.settings.pauseAt ?? ""));
  if (pause && waitsAt(live, pause.id) > numberIn(s.settings.pauseMax)) {
    add(
      false,
      s,
      "pause",
      `${name} stops while more than ${numberIn(s.settings.pauseMax)} items wait at "${pause.name}". ${waitsAt(live, pause.id)} wait there now, so the ${waitsAt(live, s.id)} items at ${name} wait too.`,
      `Suggest how the work at ${name} can move again.`
    );
  }
}
function lookAtWait(map, live, s, add) {
  const name = `"${s.name}"`;
  const waits = waitsAt(live, s.id);
  const perDay = numberIn(s.settings.perDay);
  if (likeOf(map, s) === "person" && !s.settings.remind && waits >= 10) {
    add(false, s, "reminder", `${waits} items wait at ${name}, and no reminder is set.`, `Add a reminder to ${name}, and suggest how fewer items come here.`);
  }
  if (perDay && waits > perDay * 3) {
    add(false, s, "slow", `${waits} items wait at ${name}. At ${perDay} each day, that is ${Math.ceil(waits / perDay)} days of work.`, `Suggest how the queue at ${name} gets shorter.`);
  }
  const cost = live.cost[s.id] ?? 0;
  if (likeOf(map, s) === "check" && live.used && cost / live.used > 0.25) {
    add(false, s, "cost", `${name} used $${Math.round(cost)} of tokens in ${live.days} days: ${Math.round(100 * cost / live.used)}% of all of Claude's work.`, `Suggest how ${name} can use fewer tokens.`);
  }
}

// ../../../tmp/try/q.ts
var make = (say) => ({ map: TODAY, live: NO_LIVE, ask: `THE MAP NOW is today's map, how the work really goes.
${mapForClaude(TODAY, NO_LIVE)}

WHAT THE PAGE'S OWN CHECKS FOUND:
${findingsOf(TODAY).map((f) => f.text).join("\n")}

THE PERSON HAS SELECTED: nothing

THE PERSON SAYS:
${say}` });
export {
  make
};
