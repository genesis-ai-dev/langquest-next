import { t } from '../src/i18n';
import { adoptError, uploadRefusal } from '../src/library/failureModel';

describe('why library_adopt refused, in words', () => {
  it('its known reasons by their message', () => {
    expect(adoptError({ message: 'not a member', code: '42501' }).message).toBe(t('library.errors.notMember'));
    expect(adoptError({ message: 'that item is not shared', code: '22023' }).message).toBe(t('library.errors.notShared'));
    expect(adoptError({ message: 'not allowed to manage the library', code: '42501' }).message).toBe(t('library.errors.notAllowed'));
    expect(adoptError({ message: 'that is not a version of the item', code: '22023' }).message).toBe(t('library.errors.notAVersion'));
    expect(adoptError({ message: 'that version v3 has not been published yet', code: '22023' }).message).toBe(t('library.errors.notPublishedYet'));
  });
  it('not allowed by code, no connection by no code, else a general message', () => {
    expect(adoptError({ message: 'x', code: '42501' }).message).toBe(t('library.errors.notAllowed'));
    expect(adoptError({ message: 'Failed to fetch' }).message).toBe(t('common.notConnected'));
    expect(adoptError({ message: 'x', code: '23505' }).message).toBe(t('library.errors.couldNotGet'));
  });
});

// Why: the two places that send documents made here (publishing, and each sync) noted every failure
// differently: one all as expected, the other anything not worded "network" as a fault. One rule now:
// no connection or the server refusing is expected, with its code; anything else is a fault.
describe('a library upload that failed', () => {
  const server = (message: string, code?: string, status?: number) => Object.assign(new Error(message), code ? { code } : {}, status ? { status } : {});
  it('is expected with no connection, however the platform says it', () => {
    expect(uploadRefusal(new Error('TypeError: Network request failed'))).toBe('offline');
    expect(uploadRefusal(server('TypeError: Failed to fetch', undefined, 0))).toBe('offline');
  });
  it('is expected, by its code, when the server refused the document', () => {
    expect(uploadRefusal(server('not allowed', '42501', 403))).toBe('42501');
    expect(uploadRefusal(server('bad document', 'P0001', 400))).toBe('P0001');
  });
  it('is a fault when the server was in trouble, or it was not the server at all', () => {
    expect(uploadRefusal(server('database down', '57P01', 503))).toBeNull();
    expect(uploadRefusal(server('gateway', undefined, 502))).toBeNull();
    expect(uploadRefusal(new Error('The server named the document differently.'))).toBeNull();
    expect(uploadRefusal(new Error('could not read the file'))).toBeNull();
  });
});
