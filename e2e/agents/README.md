# A phone for an agent

Kind: reference

Lets a Claude agent use the app as a person uses a phone: it sees the screen, taps, types, scrolls and goes back, and
nothing else. The weekly agents that look for problems (`docs/app-agents.md`) use it.

- `phone.mjs`: the agent's one command. One file with nothing from the repository; the agent runs a copy of it.
- `phone-server.ts`: owns Chromium, one fixture world (`e2e/ui/fixture.ts`) and one phone for each person. It listens on
  this machine only, and its browser reaches nothing outside this machine.
- `phones.mjs`: `startPhones`, for the programs that run agents. Its comment is the interface.
- `phone-eyes.ts`: runs in the page: what shows, where a finger lands, what to blur.
- `phone-words.ts`, `phone-checks.ts`, `phone-files.ts`: the commands and the list, the checks of each screen, the files
  on the phone. The tests are beside them.

## Try it by hand

With the local stack and the app on port 8787 (`npm run db:start`, then `bash e2e/ui-web.sh`):

```bash
echo '{"out":"e2e/results/phones","people":[{"id":"me","start":{"account":"TRANS","language":"A"}}]}' > /tmp/phones.json
npx tsx e2e/agents/phone-server.ts /tmp/phones.json
```

It prints two lines for each person: the address and the key to export, and the command. Then, in a second terminal:
`node e2e/results/phones/phone.mjs look`, `... tap 9`, `... end done "I sent it"`. With no command it lists them all.

`start` is `new` (no account), `no-team`, or an account of the fixture in a language: `TRANS` in `A`, `OWNER2` in `C` (the
second organization), `ADMIN` (in both). `locale` is one of the app's languages, `size` is `phone`, `small` or `wide` (a
computer with a mouse), `reads` is `all`, `little` or `none`.

## What a person sees

Each answer has the path of a new picture and a numbered list in the words on the screen. A button with only a drawing
says so, and never gives the name a screen reader says. What is turned off says `(grey)` only when it also looks it.
A solid round drawing on a row that is itself the button looks like a button of its own, so it is a `picture` in the list
and can be tapped.
With `reads: none` the list has places and no words, and the words in the picture are blurred; `little` keeps words of at
most two, and a passage with its book ("Luke 14:15–24") inside a longer line. Numbers always stay. In the list, "…" stands
for the words between that this person cannot read.

## What it keeps

In `<out>/<person>/`: the pictures, `trail.jsonl` (each step, with the time until the screen was still, what failed under
it, and the list with its boxes in the picture's pixels) and `checks.json` (targets under 48 pt, cut words, words left
in English, each once). The last two hold names that a person cannot see, so only their owner can read them.

## What is not like a phone

It is the web build standing in for a phone (`e2e/asPhone.ts`).

- No keyboard covers the screen, and no camera, push notification, Share nearby, saved backup, app lock, background
  recording or permission question of a phone is there.
- `back` closes a sheet, else presses the screen's own Back or ✕, else goes to the screen before. At the first screen it
  does nothing.
- The microphone hears a tone in bursts: 1.5 seconds on, 2.5 off. Nobody speaks words, so no agent can judge a sound.
- It does not write an email address that somebody could have (one that ends in `@example.test` is right), a telephone
  number, the address of a page outside the app, or more than 1,000 letters at one time.
- A link out of the app, a video from the web and a folder to upload are answered with "not possible here". A file the app
  asks for is a small invented one.
- The local library has no Bible, so a passage says "No text for this passage", and no FIA guide but one. That is the
  stack's, not a fault of the app.
- The build for tests (`e2e/ui-web.sh`) has no sound models, so "Clean up" always says "Something went wrong". That is the
  build's.
- Take a phone offline after its first look (or `open-app`): before that it holds no work.
- Some settings are closed to agents.
