# The web app keeps its libraries in a file that lasts, and numbers its modules by their paths

Date: 2026-12-11 · By: Carl Sauder · Status: accepted

Reason: a browser keeps each file of the web app until its name changes, and
every deploy changed every name, a dozen deploys a day. So each visit
downloaded the whole main file again (1.2 MB as sent), and then the screens
that load when opened (123), though most had not changed. Two causes:
- The app's code and its libraries were one file. `splitEntry.mjs` now cuts
  it in two after the export: `lasting-<hash>.js` holds the libraries and two
  tables of reference data (`lastingModules.cjs`), and `index-<hash>.js` the
  app. A package update renames the first; an ordinary merge does not.
- Metro numbers modules in the order it meets them, so one new file moved the
  numbers in all the others. A web export numbers them by path instead
  (`createModuleIdFactory`). Measured: after one new module in the app, 40 of
  42 files kept their names, where 4 did; a returning browser fetches about
  0.75 MB and not 1.2, and the opened screens only when they change.

The numbers are five digits where most were two to four, so a first visit
grew by 20 KB as sent (1.5%), and both budgets (123) rise by as much. The
other languages' words are asked for by their own hash and not the build's
(`EXPO_PUBLIC_WORDS_ID`): they change in a third of merges.

Only the web: a phone's update is already a patch of the one before.

Turned down: Expo's `granular` chunking (it shares modules between lazy
screens and leaves the main file whole, and is still an experiment); one file
for each area of the app (after a day's deploys nearly all of them changed).

Reverse if: Expo or Metro splits the main file itself, or an upgrade changes
the bundle's shape (`splitEntry` then stops the export and says why).
