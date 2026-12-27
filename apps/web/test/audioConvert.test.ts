import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { durationMs, formatOf } from '@langquest-next/v2-import';
import { ffmpegConverter } from '../../../server/audioConvert';

/**
 * Which files the v2 import's converter opens (server/audioConvert.ts, LAN-630): anyone in a v2 team can upload
 * one, and ffmpeg runs beside the job's keys. What a conversion gives is in scripts/audioConvert.test.ts. The cases
 * with a real ffmpeg run where one is installed, as there; the arguments are always checked.
 */

describe('what the two programs are given', () => {
  const dir = mkdtempSync(join(tmpdir(), 'v2-convert-args-'));
  afterAll(() => { rmSync(dir, { recursive: true, force: true }); vi.unstubAllEnvs(); });

  /** A stand-in that writes down its arguments and environment, and answers as ffprobe does; the converter asks it its -version first. */
  function standIn(name: string): { bin: string; seen: () => { args: string[]; env: string[] } } {
    const bin = join(dir, name);
    const said = join(dir, `${name}.json`);
    writeFileSync(bin, `#!${process.execPath}
if (process.argv[2] !== '-version') require('node:fs').writeFileSync(${JSON.stringify(said)}, JSON.stringify({ args: process.argv.slice(2), env: Object.keys(process.env) }));
console.log(JSON.stringify({ format: { duration: '3', bit_rate: '64000' } }));
`);
    chmodSync(bin, 0o755);
    return { bin, seen: () => JSON.parse(readFileSync(said, 'utf8')) as { args: string[]; env: string[] } };
  }

  it('is a list of sound formats before the file, with no video decoder in it, and none of the keys of the job', async () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'a key');
    const probe = standIn('probe');
    const convert = standIn('convert');
    // The stand-in writes no M4A, so the conversion itself fails after both ran.
    await ffmpegConverter(convert.bin, probe.bin)!(new Uint8Array([1])).catch(() => null);
    for (const { args, env } of [probe.seen(), convert.seen()]) {
      const file = args.findIndex((a) => a.endsWith('/in'));
      const before = args.slice(0, file);
      expect(before[before.indexOf('-format_whitelist') + 1]!.split(',')).toEqual(expect.arrayContaining(['mp3', 'webm']));
      expect(before[before.indexOf('-codec_whitelist') + 1]!.split(',')).toEqual(expect.arrayContaining(['mp3float', 'opus']));
      expect(before.join(' ')).not.toMatch(/magicyuv|mpeg[12]video|h264|vp[89]|\bavi\b|\bmov\b/);
      expect(env).toContain('PATH');
      expect(env).not.toContain('SUPABASE_SERVICE_ROLE_KEY');
    }
  });
});

const hasFfmpeg = !spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).error;

describe.skipIf(!hasFfmpeg)('with ffmpeg', () => {
  const dir = mkdtempSync(join(tmpdir(), 'v2-convert-kinds-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  /** A file ffmpeg makes from a tone and, as a second input, a test picture. */
  function made(name: string, args: string[]): Uint8Array {
    const out = join(dir, name);
    const r = spawnSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-f', 'lavfi', '-i', 'testsrc=size=64x64:duration=3:rate=10', ...args, out]);
    if (r.status !== 0) throw new Error(`ffmpeg could not make ${name}: ${r.stderr}`);
    return new Uint8Array(readFileSync(out));
  }

  // The two decoders with known holes on 2026-12-27 (CVE-2026-8461, CVE-2026-145314), beside sound that would convert.
  it.each([['magicyuv', 'mkv'], ['mpeg2video', 'mkv'], ['magicyuv', 'avi']])('does not open a file with %s video in it (%s), though it has sound', async (codec, ext) => {
    const file = made(`${codec}.${ext}`, ['-c:v', codec, '-c:a', 'libmp3lame']);
    expect(await ffmpegConverter()!(file)).toBeNull();
  });

  it.each(['mjpeg', 'png'])('still converts an MP3 with a %s cover picture', async (codec) => {
    const file = made(`cover-${codec}.mp3`, ['-c:v', codec, '-pix_fmt', codec === 'png' ? 'rgb24' : 'yuvj420p', '-frames:v', '1', '-disposition:v', 'attached_pic', '-c:a', 'libmp3lame']);
    const out = await ffmpegConverter()!(file);
    expect(out && formatOf(out)).toBe('m4a');
    expect(Math.abs(durationMs(out!, 'm4a') - 3000)).toBeLessThan(100);
  });

  it.each([['webm', 'libopus'], ['ogg', 'libvorbis'], ['flac', 'flac'], ['aac', 'aac']])('still converts the sound of a .%s file', async (ext, codec) => {
    const out = await ffmpegConverter()!(made(`tone.${ext}`, ['-map', '0:a', '-c:a', codec]));
    expect(out && formatOf(out)).toBe('m4a');
  });
});
