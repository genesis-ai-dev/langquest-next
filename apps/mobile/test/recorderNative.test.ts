import { readFileSync } from 'node:fs';

/**
 * Text guards over the microphone module's file writer (modules/microphone-energy, `SegmentWriter`). No test
 * here runs the Kotlin or the Swift, and a chunk's file can hold many parts said before a phone filled: both
 * writers must say the failure at once and keep what they wrote.
 */
const MODULE = 'apps/mobile/modules/microphone-energy';
const kotlin = readFileSync(`${MODULE}/android/src/main/java/expo/modules/microphoneenergy/MicrophoneEnergyModule.kt`, 'utf8');
const swift = readFileSync(`${MODULE}/ios/MicrophoneEnergyModule.swift`, 'utf8');
/** From `start` to the next line that is only the closing brace at `indent`. */
const block = (code: string, start: string, indent: string) => {
  const at = code.indexOf(start);
  expect(at, start).toBeGreaterThan(-1);
  return code.slice(at, code.indexOf(`\n${indent}}`, at));
};

describe('a file the phone has no more room for', () => {
  it('is said when the write fails, not when the file ends', () => {
    expect(block(kotlin, 'private fun write(', '  ')).toContain('failure = e; onFailure(e)');
    expect(block(swift, 'private func write(', '    ')).toMatch(/failure = error\s+onFailure\(error\)/);
    for (const opener of [block(kotlin, 'private fun openWriter(', '  '), block(swift, 'private func openWriter(', '    ')]) {
      expect(opener).toContain('sendEvent("onError"');
    }
  });

  it('is deleted only when it holds no sound', () => {
    const android = block(kotlin, '@Synchronized fun finish(', '  ');
    expect(android.match(/\.delete\(\)/g)).toHaveLength(1);
    expect(android).toContain('else if (samplesWritten == 0) file.delete()');
    const ios = block(swift, 'func finish(trimSamples', '    ');
    expect(ios.match(/removeItem/g)).toHaveLength(1);
    expect(ios).toMatch(/else if samplesWritten == 0 \{\s+try\? FileManager\.default\.removeItem\(at: url\)/);
  });
});
