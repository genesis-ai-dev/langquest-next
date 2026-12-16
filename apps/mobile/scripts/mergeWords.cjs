// Nearby sync's words joined to a language's catalog file for the web
// (scripts/export-web.mjs, metro.config.js; src/i18n/catalogs.web.ts fetches
// the result). Both keep words under the same sections ("offline" holds the
// app's and a book download's), so the join goes all the way down: a shallow
// one replaced the catalog's whole section with nearby sync's, and the web
// showed English for every word left out (LAN-365).
function mergeWords(into, from) {
  for (const [key, value] of Object.entries(from)) {
    const was = into[key];
    into[key] = value && typeof value === 'object' && was && typeof was === 'object' ? mergeWords(was, value) : value;
  }
  return into;
}

module.exports = { mergeWords };
