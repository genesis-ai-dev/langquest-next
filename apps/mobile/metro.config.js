// Expo's defaults, with these changes: the app's env files are not bundled,
// modules are required where they are first used (inline requires), and a web
// export numbers its modules by their paths (at the end).
//
// `npm start` and `npm run ios` decrypt the committed dotenvx files into
// process.env and turn off Expo's own .env loading (EXPO_NO_DOTENV=1). In a
// development bundle Expo 57 still reads every `.env*` file beside the app
// itself, to reload env changes live, and those values win over
// process.env. Here that means the encrypted strings, so the app got
// "encrypted:..." as its server URL. Watching no `.env*` files leaves that
// module with nothing to read, and process.env is used as it is in a
// release build.
//
// Web is a test target (e2e): the browser runs the same SqliteStore on
// expo-sqlite's wasm build, so journeys exercise the real event log. That
// build needs the .wasm asset and cross-origin isolation (SharedArrayBuffer).
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Expo sets inlineRequires to false. With it, every module App.tsx imports
// ran before the first frame, whether or not the person ever opened its
// screen. On, a module's top-level code runs the first time something in it
// is used. Imports written as a bare `import './x'` (the i18n boot in
// index.ts) still run in order, so side effects that must run at launch
// are written that way (docs/performance-audit-app.md S1). Not on web: a
// browser downloads and parses the whole entry file either way, and the
// `_r(_d[n]).name` that inlining writes at every use added 110 KB to it.
const expoTransformOptions = config.transformer.getTransformOptions;
config.transformer.getTransformOptions = async (entryPoints, options, getDependenciesOf) => {
  const expo = await expoTransformOptions(entryPoints, options, getDependenciesOf);
  return { ...expo, transform: { ...expo.transform, inlineRequires: options.platform !== 'web' } };
};
const envExts = new Set(['env', 'local', 'development']);
config.watcher = {
  ...config.watcher,
  additionalExts: (config.watcher?.additionalExts ?? []).filter((ext) => !envExts.has(ext))
};
config.resolver.assetExts.push('wasm');
// In development the browser fetches the other languages' words from here,
// with nearby sync's and backups' merged in, section by section (scripts/mergeWords.cjs);
// an export copies them beside the page (src/i18n/catalogs.web.ts,
// scripts/export-web.mjs).
const path = require('node:path');
const fs = require('node:fs');
const { mergeWords } = require('./scripts/mergeWords.cjs');
config.server.enhanceMiddleware = (middleware) => (req, res, next) => {
  res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  const catalog = /^\/i18n\/([A-Za-z-]+)\.json(\?|$)/.exec(req.url ?? '');
  if (catalog) {
    const file = path.join(__dirname, 'src/i18n', `${catalog[1]}.json`);
    if (fs.existsSync(file)) {
      const words = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const apart of ['src/nearby/i18n', 'src/backup/i18n', 'src/ownContent/i18n']) {
        const more = path.join(__dirname, apart, `${catalog[1]}.json`);
        if (fs.existsSync(more)) mergeWords(words, JSON.parse(fs.readFileSync(more, 'utf8')));
      }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(words));
      return;
    }
  }
  // pdf.js, which an export copies to the same place (src/ownContent/pdfReader.ts).
  const pdf = /^\/pdfjs\/(pdf(?:\.worker)?\.min\.mjs)(\?|$)/.exec(req.url ?? '');
  if (pdf) {
    res.setHeader('Content-Type', 'text/javascript');
    fs.createReadStream(path.join(path.dirname(require.resolve('pdfjs-dist/package.json')), 'legacy/build', pdf[1])).pipe(res);
    return;
  }
  // Mediabunny, the same way (src/ownContent/soundFiles.ts).
  const sound = /^\/mediabunny\/(mediabunny\.min\.js|aac-encoder\.min\.js)(\?|$)/.exec(req.url ?? '');
  if (sound) {
    res.setHeader('Content-Type', 'text/javascript');
    const [from, file] = sound[1] === 'mediabunny.min.js' ? ['mediabunny', 'mediabunny.min.cjs'] : ['@mediabunny/aac-encoder', 'mediabunny-aac-encoder.min.js'];
    fs.createReadStream(path.join(path.dirname(require.resolve(from)), file)).pipe(res);
    return;
  }
  middleware(req, res, next);
};

// react-native-screens freezes the screens under the top one with
// react-freeze (`freezeOnBlur`, decision 119). Its 1.0.4 loops on React 19.1
// and later (software-mansion/react-freeze#44): the app gets a mended
// `Freeze` instead (src/shell/freeze.tsx, decision 251), until react-freeze
// publishes the fix (test/freezeShim.test.ts says when).
const FREEZE = path.join(__dirname, 'src/shell/freeze.tsx');
const resolveBefore = config.resolver.resolveRequest;
// The web build that films the tutorials (FILM_PHONE=1, film/README.md) takes a phone's own screens, and stand-ins for
// what a browser has none of, where film/swaps.cjs says so. What people open is never built so (scripts/export-web.mjs).
const FILM = path.join(__dirname, 'film');
const swaps = process.env.FILM_PHONE === '1' ? require('./film/swaps.cjs') : {};
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === 'react-freeze') return { type: 'sourceFile', filePath: FREEZE };
  const found = (resolveBefore ?? context.resolveRequest)(context, moduleName, platform);
  if (platform !== 'web' || found.type !== 'sourceFile') return found;
  const swap = swaps[path.relative(__dirname, found.filePath)];
  // A film module names the module it stands in for to build on it, so what it asks for is what it gets.
  return swap && !context.originModulePath.startsWith(FILM + path.sep) ? { type: 'sourceFile', filePath: path.join(__dirname, swap) } : found;
};

// A web export numbers its modules by their paths, so a file of it changes
// only when what is in it does (scripts/lastingModules.cjs).
if (process.env.WEB_EXPORT === '1') {
  // The web page loads scripts as UTF-8. Keep multilingual text in that
  // encoding instead of spending six bytes per escaped character. Let the
  // minifier write both the code and its matching source map.
  config.transformer.minifierConfig.output.ascii_only = false;
  const { moduleIds } = require('./scripts/lastingModules.cjs');
  config.serializer.createModuleIdFactory = () => moduleIds(path.resolve(__dirname, '../..'));
}

// A build of its own cache: Expo writes EXPO_PUBLIC_* values into each file
// as Metro transforms it, and Metro's cache does not know a value changed,
// so a release build could reuse a file transformed with other settings.
// The UI test build (scripts/maestro-build.mjs) bundles from an empty cache
// of its own, and leaves the one every Metro on this machine shares alone.
if (process.env.METRO_CACHE_DIR) {
  const { FileStore } = require('metro-cache');
  config.cacheStores = [new FileStore({ root: process.env.METRO_CACHE_DIR })];
}

module.exports = config;
