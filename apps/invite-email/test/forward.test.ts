import { parseForward, failureCode } from '../src/forward';

const good = { to: 'Ana@Example.org', replyTo: 'ben@example.org', fromName: 'Ben via LangQuest', subject: 'Problem from help mode: x', text: 'Words', files: [{ name: 'screen.jpg', type: 'image/jpeg', base64: '/9j/4AAQ' }] };

describe('a copy for the dashboard\'s list', () => {
  it('takes one address, an answer address, one-line headers and a few files', () => {
    expect(parseForward(good)).toEqual({ ...good, to: 'ana@example.org' });
    expect(parseForward({ ...good, replyTo: null })?.replyTo).toBeNull();
  });
  it('refuses more than one address, line breaks in a header, odd files and too much', () => {
    for (const to of ['a@example.org,b@example.org', 'a@example.org\r\nBcc: b@example.org', '<a@example.org>']) expect(parseForward({ ...good, to })).toBeNull();
    expect(parseForward({ ...good, subject: 'a\r\nBcc: b@example.org' })).toBeNull();
    expect(parseForward({ ...good, fromName: 'a\nb' })).toBeNull();
    expect(parseForward({ ...good, files: [{ name: '../x.exe', type: 'image/jpeg', base64: 'AAAA' }] })).toBeNull();
    expect(parseForward({ ...good, files: [{ name: 'x.jpg', type: 'text/html', base64: 'AAAA' }] })).toBeNull();
    expect(parseForward({ ...good, files: [{ name: 'x.jpg', type: 'image/jpeg', base64: 'not base64!' }] })).toBeNull();
    expect(parseForward({ ...good, files: Array(6).fill(good.files[0]) })).toBeNull();
    expect(parseForward({ ...good, files: [{ name: 'x.jpg', type: 'image/jpeg', base64: 'A'.repeat(19 * 1024 * 1024) }] })).toBeNull();
    expect(parseForward({ ...good, text: '' })).toBeNull();
    expect(parseForward(null)).toBeNull();
  });
  it('keeps only a safe code from a failed send', () => {
    expect(failureCode({ code: 'E_DAILY_LIMIT_EXCEEDED' })).toBe('E_DAILY_LIMIT_EXCEEDED');
    expect(failureCode(new TypeError('x'))).toBe('TypeError');
    expect(failureCode({ code: 'has spaces <b>' })).toBe('unknown');
  });
});
