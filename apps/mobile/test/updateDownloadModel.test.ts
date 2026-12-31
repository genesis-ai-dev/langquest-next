import fc from 'fast-check';
import { CODE_HEADER_BYTES, codeFileInProgress, codeFileSize, downloadShare } from '../src/appVersion/updateDownloadModel';

/** A Hermes header as a published update's code file starts: magic, version 99, hash, size. */
function header(size: number): Uint8Array {
  const head = new Uint8Array(CODE_HEADER_BYTES);
  head.set([0xc6, 0x1f, 0xbc, 0x03, 0xc1, 0x03, 0x19, 0x1f, 99]);
  new DataView(head.buffer).setUint32(32, size, true);
  return head;
}

describe("the share of an update's code file that has come", () => {
  it('reads the whole size from the header, whatever has come after it', () => {
    fc.assert(fc.property(fc.integer({ min: 1, max: 0xffffffff }), fc.integer({ min: 0, max: 50 }), (size, before) => {
      const padded = new Uint8Array(before + CODE_HEADER_BYTES);
      padded.set(header(size), before);
      expect(codeFileSize(padded.subarray(before))).toBe(size);
    }));
  });

  it('says nothing for a file that is not Hermes code, or is too short to tell', () => {
    expect(codeFileSize(new Uint8Array(CODE_HEADER_BYTES))).toBeNull();
    expect(codeFileSize(header(19_291_192).subarray(0, CODE_HEADER_BYTES - 1))).toBeNull();
    expect(codeFileSize(header(0))).toBeNull();
  });

  it('finds the file by the key of the code file, and by nothing that leaves the folder', () => {
    const update = { launchAsset: { key: '60b3878e56d1846260416fbd4d7bc591' } };
    expect(codeFileInProgress(update, 'android')).toBe('.expo-internal/60b3878e56d1846260416fbd4d7bc591.tmp');
    expect(codeFileInProgress(update, 'ios')).toBe('../Library/Application Support/.expo-internal/60b3878e56d1846260416fbd4d7bc591.bundle.tmp');
    expect(codeFileInProgress(update, 'web')).toBeNull();
    for (const manifest of [undefined, null, {}, { launchAsset: {} }, { launchAsset: { key: '../x' } }, { launchAsset: { key: '' } }]) {
      expect(codeFileInProgress(manifest, 'android')).toBeNull();
      expect(codeFileInProgress(manifest, 'ios')).toBeNull();
    }
  });

  it('counts only a size that moves: a file a killed download left says nothing', () => {
    const left = { here: 400, whole: 1000 };
    expect(downloadShare(null, null)).toBeNull();
    expect(downloadShare(left, left)).toBeNull();
    expect(downloadShare(left, null)).toBeNull();
    expect(downloadShare(left, { here: 100, whole: 1000 })).toBe(0.1);
    expect(downloadShare(left, { here: 1000, whole: 1000 })).toBe(1);
  });
});
