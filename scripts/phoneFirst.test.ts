import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { gate, gateInput, retryOf, verdictOf } from './agent-team.mjs';
import { requestRefusal } from './agent-phones.mjs';
import { changeRefusal, flowsPart, needsPhone, phoneDigest, phonePart } from './phone-change.mjs';
import { checksIn, PHONE_SAID, phonePicture, phonesSaw, pictureChecks, readyOf } from './phone-seen.mjs';

/** A fix that only a phone shows is seen on a simulated phone first (docs/decisions/2026-12-31-a-simulated-phone-shows-a-phone-fix-first.md). */

const part = (path: string, line = 'b', index = '1111111..2222222') => `diff --git a/${path} b/${path}\nindex ${index} 100644\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-a\n+${line}\n`;
const APP = 'apps/mobile/src/recording/useRecorder.ts';
const FLOW = 'apps/mobile/test/maestro/flows/REC-099.yaml';
const phone = (over: Record<string, unknown> = {}) => ({ phone: 'Android emulator', passed: 1, failed: 0, ...over });
const check = (over: Record<string, unknown> = {}) => ({ id: 1, state: 'done', digest: phoneDigest(part(APP)), url: 'https://run/1', phones: [phone()], pictures: [], ...over });

describe('which changes only a phone shows', () => {
  it('knows a phone\'s own files, native code, and what records, plays, keeps, backs up, shares, alerts and updates', () => {
    for (const f of [APP, 'apps/mobile/src/sync/DownloadSheet.native.tsx', 'apps/mobile/src/shell/AppCover.android.tsx', 'apps/mobile/modules/backup-native/ios/Pack.swift', 'apps/mobile/src/storage/store.ts', 'apps/mobile/src/backup/i18n/words.ts']) expect(needsPhone([f]), f).toBe(true);
    for (const f of ['apps/mobile/src/ui/kit.tsx', 'apps/mobile/src/audio/barsModel.ts', 'apps/mobile/src/audio/wavCut.web.ts', 'apps/mobile/src/backup/webWords.json', 'packages/core/src/reducer.ts', 'apps/mobile/test/recorder.test.ts', 'apps/admin/src/page.ts']) expect(needsPhone([f]), f).toBe(false);
  });

  it('sends the app\'s code and the flows to the phones, and leaves the tests and the documents out', () => {
    const change = part(APP) + part('apps/mobile/test/recorder.test.ts') + part('docs/sync.md') + part(FLOW) + part('apps/mobile/webBudget.json');
    expect(phonePart(change)).toBe(part(APP) + part(FLOW));
    expect(changeRefusal(phonePart(change))).toBeNull();
    expect(flowsPart(change)).toBe(part(FLOW));
    // What builds the app, or a server's part, is said, never dropped in silence.
    for (const f of ['apps/mobile/app.json', 'package.json', 'apps/web/worker/blobs.ts', 'apps/mobile/modules/backup-native/android/build.gradle', 'apps/mobile/modules/backup-native/BackupNative.podspec', 'apps/mobile/plugins/x.js']) expect(changeRefusal(phonePart(part(APP) + part(f))), f).toMatch(/outside/);
    for (const f of ['apps/mobile/modules/backup-native/ios/Pack.swift', 'apps/mobile/modules/backup-native/android/src/main/java/expo/Pack.kt', 'apps/mobile/modules/backup-native/index.ts']) expect(changeRefusal(phonePart(part(f))), f).toBeNull();
  });

  it('gives the same app code the same digest, whatever changed beside it', () => {
    const whole = part('docs/sync.md') + part(APP, 'b', '3333333..4444444') + part('apps/mobile/test/recorder.test.ts') + part(FLOW, 'c');
    expect(phoneDigest(whole)).toBe(phoneDigest(part(APP) + part(FLOW)));
    expect(phoneDigest(part(APP, 'c'))).not.toBe(phoneDigest(part(APP)));
    expect(phoneDigest(part(FLOW))).toBeNull();
  });

  it('takes an almost full Android phone, and never an iPhone\'s', () => {
    expect(requestRefusal({ phones: 'android', flows: 'full', room: 200 })).toBeNull();
    for (const ask of [{ phones: 'both', room: 200 }, { phones: 'android', room: 20 }, { phones: 'android', room: '200; rm' }]) expect(requestRefusal(ask)).toMatch(/room/);
  });
});

describe('whether a phone showed this very change', () => {
  it('counts the newest check that passed with the code as it is now', () => {
    expect(phonesSaw(part(APP), [check(), check({ id: 2, phones: [phone(), phone({ phone: 'iPhone simulator' })] })])).toEqual({ seen: { id: 2, phones: ['Android emulator', 'iPhone simulator'], run: 'https://run/1' }, why: null });
    // A later try that failed does not take back one that passed with the same code.
    expect(phonesSaw(part(APP), [check(), check({ id: 2, phones: [phone({ failed: 1 })] })]).seen).toMatchObject({ id: 1 });
  });

  it('says why nothing counts', () => {
    const why = (checks: unknown[]) => phonesSaw(part(APP), checks).why;
    expect(why([])).toBe('Claude did not try the fix on a simulated phone.');
    expect(why([check({ digest: 'other' })])).toBe('Claude changed the app after its last try on a simulated phone.');
    expect(why([check({ state: 'running', phones: undefined })])).toBe('The try on a simulated phone did not end before Claude ended its work.');
    for (const phones of [[], [phone({ failed: 1 })], [phone({ passed: 0 })], [phone({ broke: 'no emulator' })], [phone(), phone({ passed: 0, broke: 'x' })]]) expect(why([check({ phones })])).toBe('The try on a simulated phone failed.');
    expect(why([check({ before: true, digest: null })])).toBe('Claude changed the app after its last try on a simulated phone.');
  });

  it('tells Claude before it ends', () => {
    expect(readyOf(part(APP), [])).toMatchObject({ needsPhone: true, seen: null, say: expect.stringContaining('noPhone') });
    expect(readyOf(part(APP), [check()])).toMatchObject({ seen: 'check 1', say: expect.stringContaining('phonePicture') });
    expect(readyOf(part('apps/mobile/src/ui/kit.tsx'), []).needsPhone).toBe(false);
  });

  it('takes only a picture of a check that counts, inside its folder, small enough for the card', () => {
    const dir = mkdtempSync(join(tmpdir(), 'phones-'));
    mkdirSync(join(dir, '1', 'android'), { recursive: true });
    mkdirSync(join(dir, '2'));
    writeFileSync(join(dir, '1', 'android', 'done ✓.png'), 'png');
    writeFileSync(join(dir, 'secret.png'), 'key');
    symlinkSync(join(dir, 'secret.png'), join(dir, '1', 'link.png'));
    const sizes = [900, 90];
    const shrink = () => { let n = 0; return () => Buffer.alloc(sizes[Math.min(n++, 1)]!, 1); };
    expect(phonePicture(dir, '1/android/done ✓.png', [1], 100, shrink())?.length).toBe(90);
    expect(phonePicture(dir, '/srv/agent/phones/1/android/done ✓.png', [1], 100, shrink())?.length).toBe(90);
    for (const [name, ids] of [['1/android/done ✓.png', [2]], ['1/link.png', [1]], ['1/../secret.png', [1]], ['secret.png', [1]], ['1/none.png', [1]], [null, [1]], ['1/android/done ✓.png', []]] as const) expect(phonePicture(dir, name, ids, 100, shrink()), String(name)).toBeNull();
    expect(phonePicture(dir, '1/android/done ✓.png', [1], 10, shrink())).toBeNull();
    expect(pictureChecks([check(), check({ id: 2, before: true }), check({ id: 3, before: true, state: 'failed' })], { id: 1 })).toEqual({ picture: [1], before: [2] });
    expect(checksIn(dir)).toEqual([]);
    writeFileSync(join(dir, 'checks.json'), JSON.stringify([check()]));
    expect(checksIn(dir)).toHaveLength(1);
  });
});

describe('the gate', () => {
  const verdict = (over: Record<string, unknown> = {}) => verdictOf({ verdict: 'fix', cause: 'The recorder closes the file too soon.', proof: 'recorder.test.ts fails without it.', ...over });
  const seen = { seen: { id: 1, phones: ['Android emulator'], run: null }, picture: true, before: true, why: null };
  const all = (over: Record<string, unknown> = {}) => gate({ verdict: verdict(), changes: [{ file: APP, lines: 4 }, { file: 'apps/mobile/test/recorder.test.ts', lines: 9 }], checks: { typecheck: 'passed', tests: 'passed' }, vet: { ok: true, why: 'It does what it says.' }, phone: seen, ...over });

  it('sends a fix for phones back to Claude until a simulated phone showed it, with its two pictures', () => {
    expect(all().reason).toBeNull();
    for (const phone of [null, { seen: null, why: 'The try on a simulated phone failed.' }, { ...seen, picture: false }, { ...seen, before: false }]) {
      const d = all({ phone });
      expect(d).toMatchObject({ merge: false, reason: 'checks', why: expect.stringContaining('simulated phone') });
      expect(retryOf({ decision: d, verdict: verdict() })?.do).toContain('try 2');
    }
    // The picture of the same screen in a browser may stand for the one before the fix.
    expect(all({ phone: { ...seen, before: false }, pictures: { before: true, after: true } }).reason).toBeNull();
  });

  it('does so also for a fix that a person must say yes to, before it comes to that person', () => {
    const tables = [{ file: 'apps/mobile/modules/backup-native/ios/Pack.swift', lines: 4 }, { file: 'apps/mobile/test/recorder.test.ts', lines: 9 }];
    expect(all({ changes: tables, phone: null }).reason).toBe('checks');
    expect(all({ changes: tables }).reason).toBe('paths');
    expect(all({ verdict: verdict({ verdict: 'decision', why: 'Two buttons fit.' }), phone: null }).reason).toBe('checks');
  });

  it('asks for a phone when Claude says that only a phone shows it, and for none otherwise', () => {
    const screen = [{ file: 'apps/mobile/src/ui/kit.tsx', lines: 4 }, { file: 'apps/mobile/test/kit.test.ts', lines: 9 }];
    expect(all({ changes: screen, phone: null }).reason).toBeNull();
    expect(all({ changes: screen, phone: null, verdict: verdict({ onPhone: true }) }).reason).toBe('checks');
  });

  it('gives a fix that no simulated phone can show to a person, and says why', () => {
    const d = all({ phone: null, verdict: verdict({ noPhone: 'It has no microphone.' }) });
    expect(d).toEqual({ merge: false, reason: 'review', why: 'No simulated phone can show this fix: It has no microphone.' });
    expect(d.day).toBeUndefined();
  });

  it('never stops a fix that a developer said to merge', () => {
    expect(all({ approved: true, phone: null })).toMatchObject({ merge: true, approved: true });
  });

  it('reads what the fix job saved', () => {
    const dir = mkdtempSync(join(tmpdir(), 'team-'));
    mkdirSync(join(dir, 'fix'));
    writeFileSync(join(dir, 'fix', PHONE_SAID.json), JSON.stringify({ seen: { id: 1, phones: ['Android emulator'], run: null }, why: null }));
    writeFileSync(join(dir, 'fix', PHONE_SAID.picture), Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(200)]));
    expect(gateInput(dir).phone).toEqual({ seen: { id: 1, phones: ['Android emulator'], run: null }, picture: true, before: false, why: null });
  });
});
