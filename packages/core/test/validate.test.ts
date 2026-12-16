import fc from 'fast-check';
import { isServerEventId } from '../src/nearbyDoor';
import { NEARBY_MAX_DEPTH, nearbyPayloadError, utf8Encode } from '../src/nearbySigning';
import { idAuthor, validateEvent } from '../src/validate';
import { buildFixture, buildOrgFixture, buildRecordFixture, buildStep11Fixture } from './fixtures';

describe('validateEvent guards the append-only log', () => {
  // Why: the log refuses UPDATE and DELETE. A malformed event that gets in
  // is there forever, on every device. Validation is the only door.
  it('accepts every event in the fixture', () => {
    for (const e of [...buildFixture(), ...buildStep11Fixture(), ...buildRecordFixture(), ...buildOrgFixture()]) expect(validateEvent(e), e.type).toBeNull();
  });

  it('rejects a RecordingAdded without cards', () => {
    const e = buildFixture().find((e) => e.type === 'v1.RecordingAdded')!;
    const { cards: _c, ...payload } = e.payload as { cards: unknown };
    expect(validateEvent({ ...e, payload } as never)).toMatch(/cards/);
  });

  it('rejects a payload that is not an object, a membership without a role, and a bad envelope', () => {
    const e = buildOrgFixture().find((e) => e.type === 'v1.MemberAdded')!;
    expect(validateEvent({ ...e, payload: 'nope' } as never)).toMatch(/payload/);
    expect(validateEvent({ ...e, payload: { profileId: 'p', role: 'king', scope: { level: 'org' } } } as never)).toMatch(/roleId/);
    expect(validateEvent({ ...e, hlc: '' } as never)).toMatch(/hlc/);
    expect(validateEvent({ ...e, streamId: '' } as never)).toMatch(/streamId/);
    const role = buildOrgFixture().find((e) => e.type === 'v1.RoleDefined')!;
    expect(validateEvent({ ...role, payload: { roleId: 'r', name: 'R', privileges: ['rule_the_world'] } } as never)).toMatch(/privileges/);
  });

  it('refuses sharing a Bible from the Digital Bible Library, and takes not sharing it', () => {
    const e = [...buildFixture(), ...buildOrgFixture()].find((x) => x.type === 'v1.LibrarySharingSet')!;
    const share = (itemId: string, shared: boolean) => validateEvent({ ...e, payload: { ...(e.payload as object), itemId, shared, subscribable: shared } } as never);
    expect(share('dbl.swh.0123456789abcdef', true)).toMatch(/Digital Bible Library/);
    expect(share('dbl.swh.0123456789abcdef', false)).toBeNull();
    expect(share('aquifer-bible.hin.irv', true)).toBeNull();
  });

  it('accepts only an org scope or a language scope that names its language', () => {
    // Why: privileges are computed per scope; a scope the fold cannot read
    // (a retired partition or lane scope, a language with no id) would grant
    // nothing on one device and something on another once a reader guessed.
    const e = buildOrgFixture().find((e) => e.type === 'v1.MemberAdded')!;
    const at = (scope: unknown) => validateEvent({ ...e, payload: { profileId: 'p', roleId: 'translator', scope } } as never);
    expect(at({ level: 'org' })).toBeNull();
    expect(at({ level: 'language', languageId: 'L1' })).toBeNull();
    expect(at({ level: 'language' })).toMatch(/languageId/);
    expect(at({ level: 'language', languageId: 'L1', laneId: 'L1' })).toMatch(/languageId/);
    expect(at({ level: 'org', languageId: 'L1' })).toMatch(/org scope/);
    expect(at({ level: 'lane', partitionId: 'p', laneId: 'L1' })).toMatch(/scope.level/);
    expect(at(undefined)).toMatch(/scope/);
  });

  it('a language id is a stream id: plain characters, never the organization stream\'s', () => {
    const e = buildOrgFixture().find((e) => e.type === 'v1.LanguageAdded')!;
    const add = (languageId: string) => validateEvent({ ...e, payload: { languageId, name: 'X', code: 'x', sourceCode: 'eng' } } as never);
    expect(add('L-din_1')).toBeNull();
    expect(add('_org')).not.toBeNull();
    expect(add('a/b')).toMatch(/languageId/);
    expect(add('')).toMatch(/languageId/);
  });

  it('does not reject unknown future event types (an old app must keep folding)', () => {
    const e = buildFixture()[0]!;
    expect(validateEvent({ ...e, type: 'v9.Later', payload: { anything: 1 } } as never)).toBeNull();
  });
});

describe('utf8Encode', () => {
  it('gives what TextEncoder gives, lone surrogates and all', () => {
    const encoder = new TextEncoder();
    const units = fc.array(fc.oneof(fc.integer({ min: 0, max: 0x10ffff }).map((c) => String.fromCodePoint(c)), fc.integer({ min: 0xd800, max: 0xdfff }).map((c) => String.fromCharCode(c))), { maxLength: 30 }).map((a) => a.join(''));
    fc.assert(fc.property(units, (s) => {
      expect(utf8Encode(s)).toEqual(encoder.encode(s));
    }));
    expect(utf8Encode('')).toEqual(new Uint8Array(0));
    expect(utf8Encode('\ud83d')).toEqual(encoder.encode('\ud83d'));
  });
});

describe('nearbyPayloadError', () => {
  const nested = (depth: number, wrap: (x: unknown) => unknown = (x) => ({ x })) => {
    let v: unknown = 1;
    for (let i = 0; i < depth; i++) v = wrap(v);
    return v;
  };

  it('takes ordinary values', () => {
    for (const v of [null, undefined, 1, 'text', 'é👋', true, [], {}, { a: [1, { b: 'c' }] }]) expect(nearbyPayloadError(v)).toBeNull();
  });

  it('refuses depth over the limit, of either kind, and no depth overflows the stack', () => {
    expect(nearbyPayloadError(nested(NEARBY_MAX_DEPTH))).toBeNull();
    expect(nearbyPayloadError(nested(NEARBY_MAX_DEPTH + 1))).toMatch(/deeper/);
    expect(nearbyPayloadError(nested(NEARBY_MAX_DEPTH, (x) => [x]))).toBeNull();
    expect(nearbyPayloadError(nested(NEARBY_MAX_DEPTH + 1, (x) => [x]))).toMatch(/deeper/);
    expect(nearbyPayloadError(nested(200_000))).toMatch(/deeper/);
  });

  it('refuses U+0000 and lone surrogates in a string or a key, at any depth, and takes a real pair', () => {
    for (const bad of ['a\u0000b', '\ud800', 'x\ud800y', '\udc00', 'x\udc00', '\ud83d']) {
      expect(nearbyPayloadError(bad)).toMatch(/string/);
      expect(nearbyPayloadError({ a: [{ b: bad }] })).toMatch(/string/);
      expect(nearbyPayloadError({ [bad]: 1 })).toMatch(/key/);
    }
    expect(nearbyPayloadError('👋')).toBeNull();
  });

  it('refuses numbers that are not finite', () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      expect(nearbyPayloadError(bad)).toMatch(/finite/);
      expect(nearbyPayloadError({ a: [bad] })).toMatch(/finite/);
    }
  });
});

describe('isServerEventId', () => {
  it('reads the ids only a server makes, and near misses as what they are', () => {
    for (const id of ['invite:1', 'invitemember:x', 'inviteredeem:x', 'invitecheck:x', 'joindecided:x', 'joinmember:x', 'removed:x', 'accountdeleted:x', 'blob:x', 'blobinvalid:x', 'pin:x', 'seed:x', 'timings:x', 'v2:x', 'api-1', 'api-']) {
      expect(isServerEventId(id), id).toBe(true);
    }
    for (const id of ['e1', '', 'invite', 'invites:1', 'xinvite:1', ' invite:1', 'INVITE:1', 'api', 'api:1', 'by:a:b:0', 'take:by:a:b']) expect(isServerEventId(id), id).toBe(false);
  });
});

describe('idAuthor', () => {
  it('reads the author of an event id and of what a command makes', () => {
    for (const id of ['by:sam:r:0', 'by:sam:r:take:1', 'take:by:sam:r', 'take:by:sam:r:take', 'review:by:sam:r:0', 'note:by:sam:r', 'req:by:sam:r', 'dep:by:sam:r', 'rendering:by:sam:r', 'adjustment:by:sam:r']) {
      expect(idAuthor(id), id).toBe('sam');
    }
    expect(idAuthor('by:11111111-1111-4111-8111-111111111111:r:0')).toBe('11111111-1111-4111-8111-111111111111');
  });

  it('reads entity keys, with the term of a key term left out, because it is shared by design', () => {
    for (const key of ['take:take:by:sam:r', 'review:review:by:sam:r', 'departure:dep:by:sam:r', 'request:req:by:sam:r', 'note:note:by:sam:r', 'response:take:by:sam:r', 'recording:by:sam:r']) {
      expect(idAuthor(key), key).toBe('sam');
    }
    expect(idAuthor('rendering:T/rendering:by:sam:r')).toBe('sam');
    expect(idAuthor('adjustment:T/adjustment:by:sam:r')).toBe('sam');
    expect(idAuthor('rendering:by:carla:term/rendering:by:sam:r')).toBe('sam');
    expect(idAuthor('rendering:by:carla:term/old-id')).toBeNull();
    expect(idAuthor('adjustment:by:carla:term/old-id')).toBeNull();
  });

  it('reads the first author, even with another further on', () => {
    expect(idAuthor('by:sam:by:carla:0')).toBe('sam');
    expect(idAuthor('take:by:sam:by:carla:0')).toBe('sam');
  });

  it('gives null for any other id, so it behaves as today', () => {
    for (const id of ['', 'e1', 'uuid:0', '11111111-1111-4111-8111-111111111111:0', 'take:uuid', 'by:', 'by:sam', 'by::r', 'BY:sam:r', 'Take:by:sam:r', '1:by:sam:r', 'xby:sam:r', ' by:sam:r', 'audioformat:abc', 'x-by:sam:r']) {
      expect(idAuthor(id), id).toBeNull();
    }
  });

  it('never throws', () => {
    fc.assert(fc.property(fc.string(), (s) => {
      const author = idAuthor(s);
      expect(author === null || (author !== '' && !author.includes(':'))).toBe(true);
    }));
  });
});

describe('each payload rule refuses its bad input, for its reason', () => {
  // Why: the SQL twin (validate_payload) must say the same (PLAN.md invariant 11), and a rule no
  // test sends bad input to can change, or stop refusing, unseen. The nightly mutation run listed
  // these as reached by no test (docs/testing.md, mutation). Each row: a payload the rule takes,
  // then changes to it that it must refuse, each with the reason it gives.
  const envelope = buildOrgFixture()[0]!;
  const check = (type: string, payload: Record<string, unknown>) => validateEvent({ ...envelope, type, payload } as never);
  const HASH = 'a'.repeat(64);
  const rules: [type: string, valid: Record<string, unknown>, refused: [change: Record<string, unknown>, reason: string][]][] = [
    ['v1.RecordingAdded', { recordingId: 'r1', unitId: 'u1', kind: 'source', cards: [{ hash: 'h1', durationMs: 1000, atMs: 0 }] }, [
      [{ cards: ['h1'] }, 'cards entries must be objects'],
      [{ cards: [{ durationMs: 1000 }] }, 'cards entries need a hash'],
      [{ cards: [{ hash: '', durationMs: 1000 }] }, 'cards entries need a hash'],
      [{ cards: [{ hash: 'h1' }] }, 'cards entries need durationMs'],
      [{ cards: [{ hash: 'h1', durationMs: 1000, atMs: -1 }] }, 'cards atMs must be a whole number of milliseconds'],
      [{ cards: [{ hash: 'h1', durationMs: 1000, atMs: 1.5 }] }, 'cards atMs must be a whole number of milliseconds']
    ]],
    ['v1.ReviewKindDefined', { kindId: 'k1', name: 'Community check', withholdsContext: true }, [
      [{ withholdsContext: 'yes' }, 'withholdsContext must be a boolean']
    ]],
    ['v1.LibraryVersionPublished', { itemId: 'org.item-1_a', kind: 'template', docHash: HASH }, [
      [{ itemId: 'an item' }, 'itemId may use letters, digits, . _ and - only'],
      [{ itemId: '-item' }, 'itemId may use letters, digits, . _ and - only'],
      [{ itemId: 'x'.repeat(122) }, 'itemId may use letters, digits, . _ and - only']
    ]],
    ['v1.ReviewRecorded', { reviewId: 'v1', takeId: 't1', kindId: 'k1', outcome: 'looks_good', via: 'app', answers: { q1: 'yes' }, skipped: {} }, [
      [{ answers: { q1: 3 } }, 'answers must map ids to strings'],
      [{ answers: ['yes'] }, 'answers must map ids to strings'],
      [{ skipped: 'q1' }, 'skipped must map ids to strings'],
      [{ people: -1 }, 'people must be a number'],
      [{ people: '3' }, 'people must be a number'],
      [{ outcome: 'recorded' }, 'recorded needs artifacts'],
      [{ outcome: 'recorded', artifacts: [] }, 'recorded needs artifacts']
    ]],
    ['v1.DepartureRecorded', { departureId: 'd1', unitId: 'u1', reason: 'Checked by the elders', type: 'keep', reviewId: 'v1' }, [
      [{ reviewId: undefined }, 'keep needs reviewId'],
      [{ type: 'skip' }, 'skip needs kindId'],
      [{ type: 'override' }, 'override needs stepId']
    ]],
    ['v1.ClusterNamed', { clusterId: 'east-1_a', name: 'East' }, [
      [{ clusterId: '-east' }, 'clusterId may use letters, digits, _ and - only'],
      [{ clusterId: 'east.1' }, 'clusterId may use letters, digits, _ and - only']
    ]],
    ['v1.LanguageCodeSet', { languageId: 'L1', code: 'x'.repeat(40), languoidId: null }, [
      [{ code: 'x'.repeat(41) }, 'code must be at most 40 characters']
    ]],
    ['v1.LanguageTargetSet', { languageId: 'L1', scope: 'nt', startDate: '2026-01-01', targetDate: '2026-01-02' }, [
      [{ targetDate: '2026-01-01' }, 'targetDate must be after startDate'],
      [{ targetDate: '2025-12-31' }, 'targetDate must be after startDate']
    ]],
    ['v1.LibraryItemDefined', { itemId: 'i1', kind: 'material', name: 'Guide', description: '', copiedFrom: { orgId: 'o2', orgName: 'Other', itemId: 'i9', docHash: HASH } }, [
      [{ copiedFrom: { orgId: 'o2', orgName: 'Other', itemId: 'i9' } }, 'copiedFrom needs orgId, orgName, itemId and a docHash'],
      [{ copiedFrom: { orgId: 'o2', orgName: '', itemId: 'i9', docHash: HASH } }, 'copiedFrom needs orgId, orgName, itemId and a docHash'],
      [{ copiedFrom: { orgId: 'o2', orgName: 'Other', docHash: HASH } }, 'copiedFrom needs orgId, orgName, itemId and a docHash'],
      [{ copiedFrom: 'o2' }, 'copiedFrom needs orgId, orgName, itemId and a docHash']
    ]],
    ['v1.TemplateSelected', { itemId: 't1', unitPrefix: 'MAT', docHash: HASH, books: ['MAT', '1JN'] }, [
      [{ unitPrefix: 'M T' }, 'unitPrefix may not contain / or spaces'],
      [{ unitPrefix: 'M/T' }, 'unitPrefix may not contain / or spaces'],
      [{ books: ['mat'] }, 'books must be USFM book codes']
    ]],
    ['v1.BookNamesSelected', { itemId: 'n1', language: 'pt-br', docHash: HASH, names: { MAT: 'Mateus' } }, [
      [{ language: 'Portuguese' }, 'language must be a language code'],
      [{ language: 'p' }, 'language must be a language code'],
      [{ names: { MAT: '' } }, 'names must map USFM book codes to names']
    ]],
    ['v1.FlowSelected', { flowId: 'flow-1', docHash: HASH }, [
      [{ flowId: 'a flow' }, 'flowId may not contain /, @ or spaces'],
      [{ flowId: 'a/flow' }, 'flowId may not contain /, @ or spaces'],
      [{ flowId: 'a@flow' }, 'flowId may not contain /, @ or spaces'],
      [{ docHash: 'abc' }, 'docHash must be a SHA-256 hex digest']
    ]],
    // Sixty characters, as SQL length() counts them: an emoji is one, though JavaScript counts two.
    ['v1.VersionReleased', { takeId: 't1', channel: '😀'.repeat(60), live: true }, [
      [{ channel: 'x'.repeat(61) }, 'channel must be at most 60 characters']
    ]],
    ['v1.RequestMade', { requestId: 'q1', unitId: 'u1', what: 'record', profileId: 'p1',
      questions: [{ id: 'a', text: 'Clear?', type: 'rating', required: true }, { id: 'b', text: 'Natural?', type: 'yesno' }, { id: 'c', text: 'Notes', type: 'text' }] }, [
      [{ questions: [{ id: 'a', text: 'Clear?', type: 'essay' }] }, 'questions must be id, text, type'],
      [{ questions: [{ id: 'a', text: 'Clear?', type: 'rating', required: 'yes' }] }, 'questions must be id, text, type'],
      [{ questions: [{ id: '', text: 'Clear?', type: 'rating' }] }, 'questions must be id, text, type'],
      [{ questions: 'Clear?' }, 'questions must be id, text, type'],
      [{ profileId: undefined, guest: { name: 'Ana', channel: 'email', contact: 'ana@example.org' } }, 'guest needs name, channel, contact'],
      [{ profileId: undefined, guest: { name: 'Ana', channel: 'sms' } }, 'guest needs name, channel, contact']
    ]],
    ['v1.ReferenceLanguageSet', { language: 'eng' }, [
      [{ language: 'English' }, 'language must be a language code']
    ]],
    ['v1.ReferenceLanguageAdded', { language: 'zh-hans', added: true }, [
      [{ language: 'e' }, 'language must be a language code'],
      [{ added: 'yes' }, 'added must be a boolean']
    ]],
    ['v1.ReferencesUsed', { unitId: 'u1', takeId: 't1', items: [{ itemId: 'i1', name: 'Notes', kind: 'note', opened: false, docHash: HASH, ref: 'MAT 1:1' }] }, [
      [{ items: ['i1'] }, 'items must be objects'],
      [{ items: [{ itemId: 'i1', name: 'Notes', kind: 'video', opened: false }] }, 'item kind must be one of source, guide, note, questions'],
      [{ items: [{ itemId: 'i1', name: 'Notes', kind: 'note', opened: 'no' }] }, 'opened must be a boolean'],
      [{ items: [{ itemId: 'i1', name: 'Notes', kind: 'note', opened: false, docHash: 1 }] }, 'docHash must be a string'],
      [{ items: [{ itemId: 'i1', name: 'Notes', kind: 'note', opened: false, copyright: {} }] }, 'copyright must be a string']
    ]],
    ['v1.NoteAdded', { noteId: 'n1', unitId: 'u1', text: 'Check verse 3', anchor: { kind: 'passage' } }, [
      [{ anchor: { kind: 'version' } }, 'anchor.takeId required'],
      [{ anchor: { kind: 'verse', verse: '' } }, 'anchor.verse required'],
      [{ anchor: { kind: 'study', guideId: 'g1' } }, 'anchor.guideId and stepId required'],
      [{ anchor: { kind: 'study', stepId: 's1' } }, 'anchor.guideId and stepId required'],
      [{ anchor: { kind: 'term' } }, 'anchor.termId required']
    ]]
  ];

  it.each(rules)('%s', (type, valid, refused) => {
    expect(check(type, valid)).toBeNull();
    for (const [change, reason] of refused) expect(check(type, { ...valid, ...change }), JSON.stringify(change)).toBe(reason);
  });

  it('takes each kind of note anchor with what it needs', () => {
    for (const anchor of [{ kind: 'version', takeId: 't1' }, { kind: 'verse', verse: '3' }, { kind: 'study', guideId: 'g1', stepId: 's1' }, { kind: 'term', termId: 'T1' }]) {
      expect(check('v1.NoteAdded', { noteId: 'n1', unitId: 'u1', text: 'Check', anchor }), anchor.kind).toBeNull();
    }
  });
});
