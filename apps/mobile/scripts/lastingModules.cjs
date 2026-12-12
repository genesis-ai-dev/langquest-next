// The modules of the web app that seldom change, and their numbers in an
// export (docs/decisions/2026-12-11-the-web-app-keeps-its-libraries-in-a-file-that-lasts.md).
//
// Every deploy renames the web app's main file, because the app's own code
// changed, so every browser downloaded all of it again: 1.2 MB as sent, a
// third of it libraries that had not changed. The export puts these modules
// in a file of their own (splitEntry.mjs), which keeps its name, and so its
// place in the browser's cache, until one of them changes.
//
// For that modules need numbers that do not move. Metro numbers them in the
// order it meets them, so one new file in the app gave every module after it
// another number, and every file of the export another name: the screens that
// load when opened too. Here a module's number comes from its path.
const { createHash } = require('node:crypto');
const path = require('node:path');

/** Lasting modules are numbered from 10,000 and the others from 55,000: five digits each, and the number says which. */
const FIRST = { lasting: 10_000, other: 55_000 };
const SPAN = 45_000;

const LASTING = [
  // The libraries.
  /(^|\/)node_modules\//,
  // Our mend of one of them, which a library asks for (metro.config.js).
  /^apps\/mobile\/src\/shell\/freeze\.tsx$/,
  // Two tables of reference data, 170 KB between them.
  /^packages\/core\/src\/(catalogData|bibleBreaksData)\.ts$/
];
const isLasting = (file) => LASTING.some((is) => is.test(file));
const isLastingId = (id) => id >= FIRST.lasting && id < FIRST.lasting + SPAN;

/** Metro's numbers for an export's modules, each file's the same however often it is asked. */
function moduleIds(root) {
  const ids = new Map();
  const taken = new Set();
  return (file) => {
    const had = ids.get(file);
    if (had !== undefined) return had;
    const name = path.relative(root, file).split(path.sep).join('/');
    const first = isLasting(name) ? FIRST.lasting : FIRST.other;
    let id = first + (createHash('sha256').update(name).digest().readUInt32BE(0) % SPAN);
    // Two paths on one number, a few in a build: the second takes the next one that is free.
    while (taken.has(id)) id = id + 1 < first + SPAN ? id + 1 : first;
    taken.add(id);
    ids.set(file, id);
    return id;
  };
}

module.exports = { isLasting, isLastingId, moduleIds };
