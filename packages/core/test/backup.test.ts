import fc from 'fast-check';
import {
  BACKUP_CHUNK_BYTES, BACKUP_TAG_BYTES, backupHeadBytes, backupPackListBytes, chunkCountOf, chunkOf, parseBackupEvents, parseBackupHeader, parseBackupIndex, readBackupHead,
  readBackupPackList, readRecordHead, readTrailer, recordHeadBytes, sealedSizeOf, trailerBytes, utf8Decode, type BackupEvents, type BackupHeader, type BackupIndex
} from '../src/backupFormat';
import {
  backupKeyText, backupSecretText, newBackupId, openChunk, openPasswordWrap, openPiece, openServerWrap, parseBackupKeys, parseBackupSecrets, pieceIdOf,
  pieceKeyOf, sealChunk, sealPiece, wrapForPassword, wrapForServer
} from '../src/backupSeal';
import { backupSummaryOf, keepsBatch, partsOf, restorePlanOf, type RestoredRow } from '../src/backupRestore';
import { base64urlEncode, bytesToHex, utf8Encode } from '../src/nearbySigning';
import type { AnyEvent } from '../src/events';
import { backupKeyPair, nodeBackupCrypto, TEST_SCRYPT } from './backupCrypto';

const crypto = nodeBackupCrypto('backup-test');
const KEY = new Uint8Array(32).map((_, i) => i);
const ID = '0'.repeat(32);
const text = (s: string) => utf8Encode(s);

async function header(o: Partial<BackupHeader> = {}): Promise<BackupHeader> {
  const { key } = backupKeyPair('server');
  return {
    v: 1, id: ID, orgIds: ['org-1'], part: 1,
    server: await wrapForServer(crypto, KEY, key, ID),
    password: await wrapForPassword(crypto, KEY, 'pw', ID, TEST_SCRYPT),
    ...o
  };
}

const ev = (id: string, actorId: string, o: Partial<AnyEvent> = {}): AnyEvent => ({
  id, type: 'v1.NoteAdded', orgId: 'org-1', streamId: 'lang-1', actorId, deviceId: `d-${actorId}`, hlc: `000000000000001:000000:d-${actorId}`, payload: { text: id }, ...o
} as unknown as AnyEvent);

describe('the file\'s bytes', () => {
  it('reads back the head it wrote, and asks for more bytes until it has them', async () => {
    const h = await header();
    const bytes = backupHeadBytes(h);
    expect(readBackupHead(bytes)).toEqual({ header: h, length: bytes.length });
    expect(readBackupHead(bytes.subarray(0, 5))).toEqual({ need: 12 });
    expect(readBackupHead(bytes.subarray(0, 20))).toEqual({ need: bytes.length });
  });

  it('refuses what is not a backup, and says when a backup is from a newer build', async () => {
    expect(readBackupHead(text('PK\u0003\u0004 a zip, not a backup'))).toEqual({ error: 'not-a-backup' });
    const newer = utf8Encode(JSON.stringify({ v: 2 }));
    const bytes = new Uint8Array(12 + newer.length);
    bytes.set(text('LQBACKUP'));
    bytes.set([0, 0, 0, newer.length], 8);
    bytes.set(newer, 12);
    expect(readBackupHead(bytes)).toEqual({ error: 'newer' });
    const empty = new Uint8Array(12);
    empty.set(text('LQBACKUP'));
    expect(readBackupHead(empty)).toEqual({ error: 'not-a-backup' });
    const notJson = new Uint8Array(14);
    notJson.set(text('LQBACKUP'));
    notJson.set([0, 0, 0, 2, 0x7b, 0x7b], 8);
    expect(readBackupHead(notJson)).toEqual({ error: 'not-a-backup' });
  });

  it('frames records and the trailer, and a file cut short has no trailer', () => {
    const head = recordHeadBytes('90921c5a242f3fe336acfa910b0646b3', 'file', 300);
    expect(bytesToHex(head)).toBe('20393039323163356132343266336665333336616366613931306230363436623302000000000000012c');
    expect(readRecordHead(head)).toEqual({ id: '90921c5a242f3fe336acfa910b0646b3', kind: 'file', sealed: 300, length: 42 });
    expect(readRecordHead(recordHeadBytes('index', 'index', 2 ** 40))).toEqual({ id: 'index', kind: 'index', sealed: 2 ** 40, length: 15 });
    expect(readRecordHead(recordHeadBytes('index', 'file', 1))).toBeNull();
    expect(readRecordHead(new Uint8Array([0]))).toBeNull();
    expect(readRecordHead(head.subarray(0, 20))).toBeNull();
    expect(bytesToHex(trailerBytes(2 ** 33 + 5))).toBe('00000002000000054c51424b454e4431');
    expect(readTrailer(trailerBytes(2 ** 33 + 5))).toBe(2 ** 33 + 5);
    expect(readTrailer(text('half a backup...'))).toBeNull();
    expect(readTrailer(trailerBytes(3))).toBeNull();
  });

  it('decodes UTF-8 strictly', () => {
    fc.assert(fc.property(fc.string({ unit: 'grapheme' }), (s) => { expect(utf8Decode(utf8Encode(s))).toBe(s); }));
    for (const bad of [[0xff], [0xc0, 0x80], [0xe0, 0x80, 0x80], [0xed, 0xa0, 0x80], [0xe2, 0x82], [0xf4, 0x90, 0x80, 0x80], [0xc3, 0x28]]) expect(utf8Decode(Uint8Array.from(bad))).toBeNull();
  });

  it('counts chunks so that every piece, an empty one too, ends in a chunk that says so', () => {
    expect(chunkCountOf(0)).toBe(1);
    expect(sealedSizeOf(0)).toBe(BACKUP_TAG_BYTES);
    expect(chunkCountOf(BACKUP_CHUNK_BYTES)).toBe(1);
    expect(chunkCountOf(BACKUP_CHUNK_BYTES + 1)).toBe(2);
    expect(chunkOf(BACKUP_CHUNK_BYTES + 1, 1)).toEqual({ plainAt: BACKUP_CHUNK_BYTES, plain: 1, sealedAt: BACKUP_CHUNK_BYTES + BACKUP_TAG_BYTES, last: true });
  });
});

describe('a folder packed into one upload', () => {
  const piece = 'a'.repeat(32) + '.bin';
  const listed = [{ name: 'index-4.bin', size: 900 }, { name: piece, size: 3_000_000 }];

  it('reads back the list it wrote, asking for more bytes until it has them', () => {
    const bytes = backupPackListBytes(listed);
    expect(readBackupPackList(bytes)).toEqual({ files: listed, length: bytes.length });
    expect(readBackupPackList(bytes.subarray(0, 6))).toEqual({ need: 12 });
    expect(readBackupPackList(bytes.subarray(0, 20))).toEqual({ need: bytes.length });
  });

  it('says a backup file\'s first record is no pack, and refuses a list it did not write', () => {
    expect(readBackupPackList(recordHeadBytes(piece.slice(0, 32), 'events', 10))).toEqual({ error: 'not-a-pack' });
    for (const files of [[{ name: 'header.bin', size: 1 }], [{ name: '../x.bin', size: 1 }], [{ name: piece, size: -1 }], [{ name: piece, size: 1 }, { name: piece, size: 2 }]]) {
      expect(readBackupPackList(backupPackListBytes(files))).toEqual({ error: 'damaged' });
    }
  });
});

describe('JSON a file holds', () => {
  it('keeps a header only when every part is in order', async () => {
    const h = await header();
    expect(parseBackupHeader(JSON.parse(JSON.stringify(h)))).toEqual(h);
    for (const bad of [
      { ...h, id: 'nope' }, { ...h, orgIds: [] }, { ...h, orgIds: ['a', 'a'] }, { ...h, orgIds: ['_org'] }, { ...h, part: 0 },
      { ...h, server: { ...h.server, ct: 'short' } }, { ...h, server: null }, { ...h, password: { ...h.password, n: 1000 } },
      { ...h, password: { ...h.password, n: 2 ** 21 } }, { ...h, password: { ...h.password, r: 0 } }, { ...h, password: { ...h.password, kdf: 'pbkdf2' } }, null, []
    ]) expect(parseBackupHeader(bad)).toBeNull();
  });

  const index = (o: Partial<BackupIndex> = {}): BackupIndex => ({
    v: 1, id: ID, orgIds: ['org-1'], part: 1, last: true, savedBy: 'me', savedAt: 5, seq: 0,
    pieces: [
      { id: 'a'.repeat(32), kind: 'events', orgId: 'org-1', streamId: 'lang-1', size: 10, hash: 'b'.repeat(64), sealed: 26, rows: 2, actors: ['me'] },
      { id: 'c'.repeat(32), kind: 'file', orgId: 'org-1', streamId: 'lang-1', size: 0, hash: 'd'.repeat(64), sealed: 16, at: 100, format: 'm4a', mark: { group: 'needed' } }
    ],
    ...o
  });

  it('keeps an index only with pieces of its own organizations, each the size its seal says', () => {
    expect(parseBackupIndex(index())).toEqual(index());
    const [events, file] = index().pieces as [BackupIndex['pieces'][0], BackupIndex['pieces'][0]];
    for (const pieces of [
      [{ ...events, orgId: 'org-2' }], [{ ...events, sealed: 25 }], [events, { ...events, rows: 1 }], [events, { ...events, hash: 'e'.repeat(64) }], [{ ...events, rows: undefined }], [{ ...file, format: '../x' }],
      [{ ...file, mark: { group: 'mine' } }], [{ ...events, hash: 'x' }], [{ ...events, kind: 'checkpoint' }], [{ ...events, size: 5 * 1024 * 1024, sealed: sealedSizeOf(5 * 1024 * 1024) }]
    ]) expect(parseBackupIndex({ ...index(), pieces })).toBeNull();
    expect(parseBackupIndex({ ...index(), savedBy: '' })).toBeNull();
    // The same piece again, further on in the file, as phones wrote it until 2026-12-22: read once.
    expect(parseBackupIndex({ ...index(), pieces: [{ ...events, at: 10 }, { ...events, at: 50 }, file] })?.pieces).toEqual([{ ...events, at: 10 }, file]);
    expect(parseBackupIndex({ ...index(), pieces: 'all' })).toBeNull();
  });

  it('keeps an events piece only with events of its own stream, and drops any server number', () => {
    const piece: BackupEvents = { v: 1, orgId: 'org-1', streamId: 'lang-1', rows: [{ event: ev('e1', 'me'), status: 'pending' }, { event: ev('e2', 'me'), status: 'rejected', rejectReason: 'no' }] };
    expect(parseBackupEvents(JSON.parse(JSON.stringify(piece)))).toEqual(piece);
    expect(parseBackupEvents({ ...piece, rows: [{ event: { ...ev('e1', 'me'), serverSeq: 9 }, status: 'pending' }] })?.rows[0]?.event).toEqual(ev('e1', 'me'));
    for (const rows of [
      [{ event: ev('e1', 'me', { streamId: 'lang-2' }), status: 'pending' }], [{ event: ev('e1', 'me'), status: 'confirmed' }],
      [{ event: { ...ev('e1', 'me'), payload: { text: 'a\u0000' } }, status: 'pending' }], [{ event: ev('e1', 'me'), status: 'pending', rejectReason: 3 }], [{ event: null, status: 'pending' }]
    ]) expect(parseBackupEvents({ ...piece, rows })).toBeNull();
    expect(parseBackupEvents({ ...piece, batch: { key: 'nope' } })).toBeNull();
    const batch = { key: base64urlEncode(new Uint8Array(32)), n: 1, deviceId: 'd-me', actorId: 'me', firstHlc: null, manifest: '{}', sig: 's', chain: '[]' };
    expect(parseBackupEvents({ ...piece, batch })?.batch).toEqual(batch);
  });
});

describe('the seal', () => {
  it('matches its vectors', async () => {
    const c = nodeBackupCrypto('vectors');
    const id = await pieceIdOf(c, KEY, 'a'.repeat(64));
    expect(id).toBe('90921c5a242f3fe336acfa910b0646b3');
    const pk = await pieceKeyOf(c, KEY, id);
    expect(bytesToHex(pk)).toBe('6f4a643d7d1f7f2ae1d3c672f0defa59d1b4dcdcb7e66ce32e127fd13f20c7b9');
    expect(bytesToHex(await sealChunk(c, pk, id, 3, true, text('hello backup')))).toBe('c361fdd01885050957aca71c02aee8696b77eed7687be11879a04d13');
    expect(await wrapForPassword(c, KEY, 'correct horse', ID, { n: 1024, r: 8, p: 1 })).toEqual({
      kdf: 'scrypt', n: 1024, r: 8, p: 1, salt: 'fpH3Q92wZHlFaRqjpTXYYw', sealed: 'FMh0-mgt690_yTTf-4m2vgrLT6RVMac7F5Yqb11xapnlD__CTjcucdzwyf9xAIk5'
    });
    expect(bytesToHex(await sealPiece(c, KEY, id, text('one small piece')))).toBe('5da7cbde2f0efd9b13996fb942a887936b0b8773b9ae2ac9db6f706a1ff936');
  });

  it('opens with the password, the same password in another normal form too, and not with any other', async () => {
    const wrap = await wrapForPassword(crypto, KEY, 'Café', ID, TEST_SCRYPT);
    expect(await openPasswordWrap(crypto, wrap, 'Café', ID)).toEqual(KEY);
    expect(await openPasswordWrap(crypto, wrap, 'Cafe\u0301', ID)).toEqual(KEY);
    expect(await openPasswordWrap(crypto, wrap, 'cafe', ID)).toBeNull();
    expect(await openPasswordWrap(crypto, wrap, 'Café', newBackupId(crypto))).toBeNull();
    expect(await openPasswordWrap(crypto, { ...wrap, salt: '!' }, 'Café', ID)).toBeNull();
  });

  it('opens for the server only with the secret of the key it was sealed to', async () => {
    const { key, secret } = backupKeyPair('server');
    const other = backupKeyPair('another', 'b2');
    const wrap = await wrapForServer(crypto, KEY, key, ID);
    expect(await openServerWrap(crypto, wrap, [other.secret, secret], ID)).toEqual(KEY);
    expect(await openServerWrap(crypto, wrap, [other.secret], ID)).toBeNull();
    expect(await openServerWrap(crypto, wrap, [{ ...other.secret, kid: 'b1' }], ID)).toBeNull();
    expect(await openServerWrap(crypto, wrap, [secret], 'f'.repeat(32))).toBeNull();
    expect(await openServerWrap(crypto, { ...wrap, ct: wrap.eph }, [secret], ID)).toBeNull();
    const flipped = Buffer.from(wrap.sealed, 'base64url');
    flipped[0] = flipped[0]! ^ 1;
    expect(await openServerWrap(crypto, { ...wrap, sealed: flipped.toString('base64url') }, [secret], ID)).toBeNull();
  });

  it('reads key lists as the nearby keys are read: one bad entry empties the list', () => {
    const a = backupKeyPair('a', 'k1');
    const b = backupKeyPair('b', 'k2');
    expect(parseBackupKeys(`${backupKeyText(a.key)}, ${backupKeyText(b.key)}`)).toEqual([a.key, b.key]);
    expect(parseBackupSecrets(backupSecretText(a.secret))).toEqual([a.secret]);
    expect(parseBackupKeys(undefined)).toEqual([]);
    expect(parseBackupKeys(`${backupKeyText(a.key)},${backupKeyText(a.key)}`)).toEqual([]);
    expect(parseBackupKeys(`${backupKeyText(a.key)},k3:AAAA`)).toEqual([]);
    expect(parseBackupKeys(`bad kid:${backupKeyText(a.key).split(':')[1]}`)).toEqual([]);
    expect(parseBackupKeys('nocolon')).toEqual([]);
  });

  it('opens a piece of any size, and refuses one changed, cut short, moved or reordered', async () => {
    for (const size of [0, 1, BACKUP_CHUNK_BYTES - 1, BACKUP_CHUNK_BYTES, 2 * BACKUP_CHUNK_BYTES + 7]) {
      const plain = crypto.randomBytes(size);
      const id = await pieceIdOf(crypto, KEY, String(size));
      const sealed = await sealPiece(crypto, KEY, id, plain);
      expect(sealed.length).toBe(sealedSizeOf(size));
      expect(await openPiece(crypto, KEY, id, sealed, size)).toEqual(plain);
      const changed = sealed.slice();
      changed[changed.length >> 1] = changed[changed.length >> 1]! ^ 0x80;
      expect(await openPiece(crypto, KEY, id, changed, size)).toBeNull();
      expect(await openPiece(crypto, KEY, 'f'.repeat(32), sealed, size)).toBeNull();
      expect(await openPiece(crypto, new Uint8Array(32), id, sealed, size)).toBeNull();
      expect(await openPiece(crypto, KEY, id, sealed.subarray(0, sealed.length - 1), size)).toBeNull();
    }
    // Two chunks swapped, or the last dropped and the one before it passed off as the end.
    const size = 2 * BACKUP_CHUNK_BYTES;
    const id = await pieceIdOf(crypto, KEY, 'two');
    const sealed = await sealPiece(crypto, KEY, id, crypto.randomBytes(size));
    const half = BACKUP_CHUNK_BYTES + BACKUP_TAG_BYTES;
    const swapped = new Uint8Array(sealed.length);
    swapped.set(sealed.subarray(half), 0);
    swapped.set(sealed.subarray(0, half), half);
    expect(await openPiece(crypto, KEY, id, swapped, size)).toBeNull();
    expect(await openPiece(crypto, KEY, id, sealed.subarray(0, half), BACKUP_CHUNK_BYTES)).toBeNull();
    const key = await pieceKeyOf(crypto, KEY, id);
    expect(await openChunk(crypto, key, id, 0, false, sealed.subarray(0, half))).not.toBeNull();
    expect(await openChunk(crypto, key, id, 0, true, sealed.subarray(0, half))).toBeNull();
    expect(await openChunk(crypto, key, id, 0, false, new Uint8Array(3))).toBeNull();
  });
});

describe('what a restore writes', () => {
  const batch = { key: base64urlEncode(new Uint8Array(32).fill(1)), n: 4, deviceId: 'd-sam', actorId: 'sam', firstHlc: null, manifest: '{}', sig: 's', chain: '[]' };
  const via = { batch: 4, key: batch.key };

  it('puts the person\'s own rows back to push, and keeps the refused ones refused', () => {
    const piece: BackupEvents = {
      v: 1, orgId: 'org-1', streamId: 'lang-1',
      rows: [{ event: ev('e1', 'me'), status: 'pending' }, { event: ev('e2', 'me'), status: 'nearby' }, { event: ev('e3', 'me'), status: 'rejected', rejectReason: 'no' }, { event: ev('e4', 'sam'), status: 'pending' }]
    };
    expect(restorePlanOf(piece, 'me', null)).toEqual({
      rows: [{ event: ev('e1', 'me'), status: 'pending' }, { event: ev('e2', 'me'), status: 'pending' }, { event: ev('e3', 'me'), status: 'rejected', rejectReason: 'no' }],
      waiting: 1, refused: 0
    });
  });

  it('takes a teammate\'s rows only from a batch that checked, as nearby rows its batch carries', () => {
    const piece: BackupEvents = { v: 1, orgId: 'org-1', streamId: 'lang-1', batch, rows: [{ event: ev('s1', 'sam'), status: 'nearby' }, { event: ev('s2', 'sam'), status: 'rejected', rejectReason: 'gone' }, { event: ev('s3', 'sam'), status: 'pending' }] };
    const plan = restorePlanOf(piece, 'me', new Set(['s1', 's2']));
    expect(plan).toEqual({ rows: [{ event: ev('s1', 'sam'), status: 'nearby', via }, { event: ev('s2', 'sam'), status: 'rejected', rejectReason: 'gone', via }], waiting: 0, refused: 1 });
    expect(keepsBatch(plan)).toBe(true);
    expect(restorePlanOf(piece, 'me', null)).toEqual({ rows: [], waiting: 0, refused: 3 });
    expect(keepsBatch(restorePlanOf(piece, 'me', null))).toBe(false);
    // The person's own signed rows go back to push, and keep their batch so this phone can pass them on.
    expect(restorePlanOf({ ...piece, batch: { ...batch, actorId: 'me' }, rows: [{ event: ev('m1', 'me'), status: 'pending' }] }, 'me', new Set(['m1'])).rows)
      .toEqual([{ event: ev('m1', 'me'), status: 'pending', via }]);
    // Theirs still go back when the batch did not check: the password says they are theirs.
    expect(restorePlanOf({ ...piece, batch: { ...batch, actorId: 'me' }, rows: [{ event: ev('m1', 'me'), status: 'pending' }] }, 'me', null).rows)
      .toEqual([{ event: ev('m1', 'me'), status: 'pending' }]);
  });

  it('restores any subset of a backup\'s pieces, in any order, to the same log, and twice to the same as once', () => {
    const people = ['me', 'sam', 'ana'];
    const rowArb = fc.record({ actor: fc.constantFrom(...people), status: fc.constantFrom('pending' as const, 'nearby' as const, 'rejected' as const), signed: fc.boolean() });
    fc.assert(fc.property(fc.array(fc.array(rowArb, { maxLength: 6 }), { maxLength: 6 }), fc.func(fc.integer()), fc.array(fc.boolean(), { minLength: 6, maxLength: 6 }), (groups, rank, keep) => {
      let n = 0;
      const pieces: BackupEvents[] = groups.map((rows, g) => {
        const signed = rows[0]?.signed ?? false;
        const actor = rows[0]?.actor ?? 'me';
        return {
          v: 1, orgId: 'org-1', streamId: 'lang-1',
          ...(signed ? { batch: { ...batch, n: g + 1, actorId: actor } } : {}),
          rows: rows.map((r) => ({ event: ev(`e${n++}`, signed ? actor : r.actor), status: r.status }))
        };
      });
      const restore = (list: BackupEvents[]) => {
        const log = new Map<string, RestoredRow>();
        for (const p of list) for (const row of restorePlanOf(p, 'me', new Set(p.rows.map((r) => r.event.id))).rows) if (!log.has(row.event.id)) log.set(row.event.id, row);
        return log;
      };
      const chosen = pieces.filter((_, i) => keep[i] !== false);
      const shuffled = [...chosen].sort((a, b) => rank(a.rows[0]?.event.id ?? '') - rank(b.rows[0]?.event.id ?? ''));
      const once = restore(chosen);
      expect(restore(shuffled)).toEqual(once);
      expect(restore([...chosen, ...shuffled])).toEqual(once);
      // Each piece adds its own rows and no other's.
      const ids = new Set(chosen.flatMap((p) => restorePlanOf(p, 'me', new Set(p.rows.map((r) => r.event.id))).rows.map((r) => r.event.id)));
      expect(new Set(once.keys())).toEqual(ids);
    }));
  });

  it('sums what a backup holds, and which of its parts are missing', () => {
    const idx = (part: number, last: boolean): BackupIndex => ({
      v: 1, id: ID, orgIds: ['org-1'], part, last, savedBy: 'me', savedAt: 1, seq: 0,
      pieces: [
        { id: 'a'.repeat(32), kind: 'events', orgId: 'org-1', streamId: 's', size: 1, hash: 'b'.repeat(64), sealed: 17, rows: 3, actors: ['me', 'sam'] },
        { id: 'c'.repeat(32), kind: 'file', orgId: 'org-1', streamId: 's', size: 4, hash: 'd'.repeat(64), sealed: 20, format: 'wav' }
      ]
    });
    expect(backupSummaryOf([idx(1, false), idx(3, true)])).toEqual({ recordings: 2, changes: 6, people: 2, bytes: 74, orgIds: ['org-1'] });
    expect(partsOf([idx(1, false), idx(3, true)])).toEqual({ have: [1, 3], missing: [2], knownTotal: 3 });
    expect(partsOf([idx(2, false)])).toEqual({ have: [2], missing: [1], knownTotal: null });
    expect(partsOf([])).toEqual({ have: [], missing: [], knownTotal: null });
  });
});
