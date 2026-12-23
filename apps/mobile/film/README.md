# apps/mobile/film

The filming build: the web export that the tutorial videos are filmed on
(`docs/tutorial-videos.md`, Videos that need a phone; decision 177, amended
2026-12-23). A browser has no memory card, file picker, Bluetooth or teammate's
phone nearby, so the web app offers neither Save a backup nor Share nearby. This
build shows those screens as a phone draws them, and acts what is outside the
app.

```sh
FILM_PHONE=1 bash e2e/ui-web.sh &
npm run tutorials -- --dry share-work-nearby
```

**It is never what people open.** `metro.config.js` reads `swaps.cjs` only with
`FILM_PHONE=1`, `scripts/export-web.mjs` refuses that for the production export,
and `test/filmSwaps.test.ts` fails if a script or workflow that ships the app
asks for it, or if anything in `src/` imports from here.

## What is real and what is acted

| Real | Acted |
| --- | --- |
| Every screen, word and step a person sees: the app's own components and models | What a phone's system does: its folder picker (`FolderPicker.tsx`), its permission questions (never drawn: the voice says they come) |
| What a save would hold, counted by the app's own code (`backupPhone.ts`) | The card or stick, which the script plugs in and takes out (`phoneStorage.ts`), and the sealing and writing: no file is written |
| Restoring: a real backup, made in the test world with the app's own code, is opened with its password, read and put back (`backupRestorePhone.ts`) | The file's way onto the stick |
| Whose organization has a feature, who the teammates are, the roles and books to choose from | The radios and the other phone: who comes near, what came across, a new person asking to join (`useNearby.ts`, `useLetIn.ts`, `useGiveApp.ts`, `useJoinOffline.ts`) |

So a film shows no screen a phone does not have. What came across from an acted
teammate is only a count: no work of theirs arrives.

## How it fits

- `swaps.cjs` lists each module the build replaces, and by what: a phone's own
  file (`NearbyRow.native.tsx`) or a stand-in here.
- `same.ts` fails the typecheck when a stand-in no longer fits the module it
  stands in for. When you change what one of those hooks returns, change its
  stand-in in the same pull request.
- `stage.ts` puts `window.__film` on the page. A script plays the world through
  it with the functions of `e2e/tutorials/phone-stage.ts` (`plugIn`, `takeOut`,
  `teammateComesNear`, `newPhone`, `letIn`).
- `stageTypes.ts` holds the types both sides use and imports nothing, so that
  the scripts' typecheck does not read the app's screens.

A video that does not use these screens looks the same on this build as on the
plain development export, so every video is filmed on this one.
