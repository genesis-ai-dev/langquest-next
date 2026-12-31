import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

/**
 * Our patches to packages' native code (docs/decisions/2026-12-26-we-patch-expo-updates-on-iphone.md):
 * `npm ci` applies them, and each makes a new store build only of the platform that compiles it.
 */

const require = createRequire(import.meta.url);
const config = require('../apps/mobile/fingerprint.config.js') as { fileHookTransform: (source: object, chunk: string | null) => string | null };
const read = (path: string) => readFileSync(path, 'utf8');
const patches = readdirSync('patches').filter((name) => name.endsWith('.patch'));
const native = (platform: string) => config.fileHookTransform({ type: 'contents', id: `expoAutolinkingConfig:${platform}` }, '[]');

describe('patches to packages', () => {
  it.each(patches)('%s is for the installed version, and is applied', (name) => {
    const [, pkg, version] = /^(.+)\+([^+]+)\.patch$/.exec(name)!;
    expect(JSON.parse(read(`node_modules/${pkg.replace('+', '/')}/package.json`)).version).toBe(version);
    for (const part of read(`patches/${name}`).split(/^(?=diff --git )/m).filter(Boolean)) {
      const file = /^\+\+\+ b\/(.+)$/m.exec(part)![1];
      expect(existsSync(file)).toBe(true);
      const lines = new Set(read(file).split('\n'));
      const added = part.split('\n').filter((l) => /^\+(?!\+\+ )/.test(l)).map((l) => l.slice(1));
      expect(added.filter((line) => !lines.has(line)), 'run npm ci: the patch is not applied').toEqual([]);
    }
  });

  it("the iPhone's fingerprint counts the patch to expo-updates' Swift, and Android's does not", () => {
    expect(native('ios')).toContain('PartialFileDownload');
    expect(native('android')).toBe('[]');
  });

  it('nothing else in the fingerprint changes', () => {
    expect(config.fileHookTransform({ type: 'contents', id: 'expoConfig' }, '{}')).toBe('{}');
    expect(config.fileHookTransform({ type: 'file', filePath: 'app.json' }, null)).toBeNull();
  });
});
