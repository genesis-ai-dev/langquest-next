// Build phone copies of Frontier's published discussions. The output directory
// belongs to one source snapshot. A retry reuses only verified, complete files.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';

const run = promisify(execFile);
const sha = (b) => createHash('sha256').update(b).digest('hex');
export const episodeId = (key) => key.replace(/[^a-zA-Z0-9-]+/g, '_');
export const sourceUrl = (id) =>
  'https://translation-podcasts.empty-hill-6049.workers.dev/audio/' + id + '.m4a';

async function prepare(dir, [key, , , duration], local) {
  const id = local ? key : episodeId(key);
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw Error('Invalid recording id');
  const src = join(dir, id + '.source.m4a');
  const meta = join(dir, id + '.json');
  if (existsSync(meta)) {
    const m = JSON.parse(readFileSync(meta));
    if ((local && m.original !== sha(readFileSync(src))) || m.id !== id || !/^[0-9a-f]{64}$/.test(m.hash) || m.duration !== duration ||
        sha(readFileSync(join(dir, m.hash + '.m4a'))) !== m.hash) throw Error('Stale copy ' + id);
    return;
  }
  const temp = join(dir, id + '.part.m4a');
  if (!local) {
    const { stdout } = await run('curl', ['-q', '-sSf', '--max-time', '120',
    '--max-filesize', '24000000', '--output', src, '-w', '%{http_code}', sourceUrl(id)]);
    if (stdout !== '200') throw Error('Source HTTP ' + stdout);
  }
  const original = readFileSync(src);
  if (original.toString('ascii', 4, 8) !== 'ftyp') throw Error('Wrong source type');
  await run('ffmpeg', ['-v', 'error', '-xerror', '-y', '-nostdin', '-protocol_whitelist', 'file',
    '-f', 'mov', '-i', src, '-map', '0:a:0', '-map_metadata', '-1', '-ac', '1',
    '-ar', '24000', '-c:a', 'aac', '-aac_coder', 'fast', '-b:a', '28000',
    '-movflags', '+faststart', temp], { timeout: 120000 });
  const seconds = Number((await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration',
    '-of', 'csv=p=0', temp])).stdout);
  if (!Number.isFinite(seconds) || Math.abs(seconds - duration) > 2) throw Error('Check duration: ' + seconds + ' vs ' + duration);
  const bytes = readFileSync(temp);
  const hash = sha(bytes);
  renameSync(temp, join(dir, hash + '.m4a'));
  writeFileSync(meta + '.part', JSON.stringify({
    id, hash, bytes: bytes.length, duration, original: sha(original), originalBytes: original.length
  }));
  renameSync(meta + '.part', meta);
}

async function main(catalog, dir) {
  const { audio, episodes } = JSON.parse(readFileSync(catalog));
  // Additional languages bring their source recordings alongside the
  // profile. Never fetch an arbitrary publisher URL with local authority.
  const rows = audio ? [...audio.overviews, ...audio.passages, ...audio.topics]
    : episodes.filter(e => e.variants?.some(v => v.type === 'audio/mp4' && v.role === 'original'))
      .map(e => [e.id, null, null, e.seconds]);
  if (new Set(rows.map(([key]) => episodeId(key))).size !== rows.length) throw Error('Duplicate episode');
  mkdirSync(dir, { recursive: true });
  let next = 0, done = 0, failed = 0, stop = false;
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (next < rows.length && !stop) {
      const row = rows[next++];
      try {
        await prepare(dir, row, !audio);
        if (++done % 100 === 0) console.log(done, 'of', rows.length);
      } catch (e) {
        console.error(episodeId(row[0]), e.message.slice(-180));
        if (++failed > 20 || /429|403|503/.test(e.stderr ?? '')) stop = true;
      }
    }
  }));
  if (failed) throw Error('Incomplete. Check the failures before resuming.');
  console.log(done, 'verified copies');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv[2], process.argv[3]).catch(error => { console.error(error); process.exitCode = 1; });
}
