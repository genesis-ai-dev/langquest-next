#!/usr/bin/env node
// Serves an app update slowly from this computer, to see the line "Downloading
// update… 42%" on a simulator, with the real expo-updates code of a release
// build (docs/decisions/2026-12-26-we-patch-expo-updates-on-iphone.md). As EAS
// does, it sends the app's code compressed and without its size. For tests
// only: the build must ask this address in place of EAS's.
//
//   npx expo export --platform ios --output-dir /tmp/update
//   node scripts/slow-update-server.mjs --dir /tmp/update --platform ios --seconds 60
//
// Then, in a prebuilt project (ios/ and android/, which git ignores), before
// the release build: EXUpdatesURL in Expo.plist, or
// expo.modules.updates.EXPO_UPDATE_URL in AndroidManifest.xml, is
// http://localhost:8099/manifest. Android also needs
// android:usesCleartextTraffic="true" and `adb reverse tcp:8099 tcp:8099`.
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const { values } = parseArgs({
  options: { dir: { type: 'string' }, platform: { type: 'string' }, seconds: { type: 'string', default: '60' }, port: { type: 'string', default: '8099' } }
});
const { dir, platform } = values;
if (!dir || !['ios', 'android'].includes(platform)) {
  console.error('Usage: node scripts/slow-update-server.mjs --dir <expo export folder> --platform ios|android [--seconds 60] [--port 8099]');
  process.exit(1);
}
const seconds = Number(values.seconds);
const origin = `http://localhost:${values.port}`;

const exported = JSON.parse(readFileSync(join(dir, 'metadata.json'), 'utf8')).fileMetadata[platform];
const app = fileURLToPath(new URL('..', import.meta.url));
const expoClient = JSON.parse(execFileSync('npx', ['expo', 'config', '--json', '--type', 'public'], { cwd: app, encoding: 'utf8', maxBuffer: 1 << 26 }));

/** What the manifest says of each file, and the file itself by its address. */
const files = new Map();
function asset(path, ext, contentType) {
  const bytes = readFileSync(join(dir, path));
  const key = createHash('md5').update(bytes).digest('hex');
  files.set(`/files/${key}`, { bytes, contentType });
  return { key, hash: createHash('sha256').update(bytes).digest('base64url'), contentType, url: `${origin}/files/${key}`, ...(ext ? { fileExtension: `.${ext}` } : {}) };
}
const launchAsset = asset(exported.bundle, null, 'application/javascript');
const update = {
  id: randomUUID(), createdAt: new Date().toISOString(), launchAsset,
  assets: exported.assets.map((a) => asset(a.path, a.ext, 'application/octet-stream')),
  metadata: {}, extra: { expoClient }
};
const code = files.get(`/files/${launchAsset.key}`);
const packed = {
  // EAS's window, 256 KB. Android unpacks a window at a time, so Node's own of 4 MB made the number climb 19 at a time.
  br: brotliCompressSync(code.bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 5, [constants.BROTLI_PARAM_LGWIN]: 18 } }),
  gzip: gzipSync(code.bytes)
};

/** The app's code: compressed, with no size, spread over the seconds asked for. */
async function sendCode(req, res) {
  const encoding = /\bbr\b/.test(req.headers['accept-encoding'] ?? '') ? 'br' : 'gzip';
  const bytes = packed[encoding];
  res.writeHead(200, { 'content-type': code.contentType, 'content-encoding': encoding });
  const steps = Math.max(1, Math.round(seconds * 5));
  for (let i = 0; i < steps && !res.destroyed; i += 1) {
    res.write(bytes.subarray(Math.floor((bytes.length * i) / steps), Math.floor((bytes.length * (i + 1)) / steps)));
    if (i % 25 === 0) console.log(`${new Date().toISOString()} sent ${Math.round((100 * i) / steps)}% (${encoding})`);
    await wait(200);
  }
  res.end();
  console.log(`${new Date().toISOString()} ${res.destroyed ? 'the phone stopped the download' : 'sent 100%'}`);
}

createServer((req, res) => {
  const { pathname } = new URL(req.url, origin);
  if (pathname === '/manifest') {
    // The build's own runtime version, so that it takes the update.
    const runtimeVersion = req.headers['expo-runtime-version'];
    console.log(`${new Date().toISOString()} manifest for ${runtimeVersion}`);
    res.writeHead(200, { 'content-type': 'application/expo+json', 'expo-protocol-version': '1', 'expo-sfv-version': '0', 'cache-control': 'private, max-age=0' });
    res.end(JSON.stringify({ ...update, runtimeVersion }));
  } else if (pathname === `/files/${launchAsset.key}`) {
    void sendCode(req, res);
  } else if (files.has(pathname)) {
    const file = files.get(pathname);
    res.writeHead(200, { 'content-type': file.contentType, 'content-length': file.bytes.length });
    res.end(file.bytes);
  } else {
    res.writeHead(404).end();
  }
}).listen(Number(values.port), () => {
  console.log(`An update of ${1 + update.assets.length} files at ${origin}/manifest; the code is ${code.bytes.length} bytes, ${packed.br.length} as br, over ${seconds} s`);
});
