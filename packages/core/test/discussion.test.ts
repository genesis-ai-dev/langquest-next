import { describe, it, expect } from 'vitest';
import { helpDocError } from '../src/helpDocs';
import { contentFilesOf } from '../src/contentTypes';
import { libraryFilesOf } from '../src/libraryInUse';
import type { LibraryDoc } from '../src/libraryDocs';

const H = (c: string) => c.repeat(64);

describe('a row\'s copy of its audio', () => {
  it('counts the bytes of the same file that a nearby phone can provide', () => {
    const audio = { hash: H('b'), bytes: 456, format: 'm4a' as const, seconds: 2 };
    const docs: LibraryDoc[] = [
      { format: 'helpBook@1', book: 'JHN', deps: [], rows: [{ id: 'n', ref: '1:1', text: 'Word', audio }] },
      { format: 'dictionaryPart@1', deps: [], entries: [{ id: 'd', headword: 'Light', body: 'Light', audio }] }
    ];
    for (const doc of docs) {
      expect(libraryFilesOf(doc)).toEqual([{ hash: H('b'), format: 'm4a', kind: 'words' }]);
      expect(contentFilesOf(doc)).toEqual([{ type: 'helps', role: 'audio', hash: H('b'), bytes: 456, format: 'm4a' }]);
    }
  });
  it('validates an audio object and refuses an invalid hash', () => {
    const book = {
      format: 'helpBook@1', book: 'RUT', deps: [],
      rows: [{ id: 'a', ref: '2:17', text: 'Ruth gleans in the field.', audio: { hash: H('a'), bytes: 125, format: 'm4a', seconds: 12 } }]
    };
    expect(helpDocError(book)).toBeNull();
    expect(helpDocError({ ...book, rows: [{ ...book.rows[0], audio: { ...book.rows[0]!.audio, hash: 'lamp' } }] })).not.toBeNull();
  });
});
