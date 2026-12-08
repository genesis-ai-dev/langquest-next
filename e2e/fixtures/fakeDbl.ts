// A stand-in for the Digital Bible Library's API on this machine
// (docs/publisher-imports.md, importer `dbl`): the local Worker talks to it
// (DBL_API_URL, scripts/web-dev-vars.ts), since a local stack has no real
// DBL key. It answers any key except one whose API key starts with REFUSE,
// lists sample Bibles, two of them licensed to the organization, and serves
// each one's release: Ruth and Jonah in USX 3, and English versification.
// It lists two recordings too: a Swahili one to join to a Swahili Bible, and
// a Maasai one with no text, each chapter of Ruth and Jonah a small file.
//
//   node e2e/fixtures/fakeDbl.ts          listens on 127.0.0.1:8799
//
// The UI test of the DBL sheet starts it itself (e2e/ui/09-language-setup-dbl.spec.ts).
import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';

export const FAKE_DBL_PORT = 8799;

interface Sample { uid: string; name: string; iso: string; language: string; licensor: string; licensed?: boolean }

/** Sample Bibles: names made up for the stand-in, in real languages. */
export const FAKE_BIBLES: Sample[] = [
  { uid: 'a1b2c3d4e5f60001', name: 'Sample Swahili Bible', iso: 'swh', language: 'Swahili', licensor: 'Sample Bible Society', licensed: true },
  { uid: 'a1b2c3d4e5f60002', name: 'Sample Kiswahili New Version', iso: 'swh', language: 'Swahili', licensor: 'Sample Bible Society', licensed: true },
  ...[
    ['amh', 'Amharic'], ['arb', 'Arabic'], ['ben', 'Bengali'], ['eng', 'English'], ['fra', 'French'], ['hau', 'Hausa'], ['hin', 'Hindi'],
    ['ind', 'Indonesian'], ['kik', 'Gikuyu'], ['lug', 'Ganda'], ['mya', 'Burmese'], ['npi', 'Nepali'], ['por', 'Portuguese'], ['spa', 'Spanish'],
    ['tgl', 'Tagalog'], ['tha', 'Thai'], ['yor', 'Yoruba'], ['zul', 'Zulu'], ['luo', 'Dholuo'], ['kam', 'Kamba'], ['nyn', 'Nyankore'],
    ['tir', 'Tigrinya'], ['som', 'Somali'], ['wol', 'Wolof'], ['ibo', 'Igbo'], ['ewe', 'Ewe'], ['lin', 'Lingala'], ['kin', 'Kinyarwanda']
  ].map(([iso, language], i): Sample => ({ uid: `b0b0b0b0b0b0${String(i).padStart(4, '0')}`, name: `Open ${language} Bible`, iso: iso!, language: language!, licensor: 'Sample Open Bibles' }))
];

/** Sample recordings (medium audio): one in a language with text Bibles, one in a language with none. */
export const FAKE_RECORDINGS: Sample[] = [
  { uid: 'a1b2c3d4e5f6a001', name: 'Sample Swahili Audio Bible', iso: 'swh', language: 'Swahili', licensor: 'Sample Bible Society', licensed: true },
  { uid: 'a1b2c3d4e5f6a002', name: 'Sample Maasai Audio Bible', iso: 'mas', language: 'Maasai', licensor: 'Sample Audio Society' }
];

const library = (path: string) => readFileSync(new URL(`../../library/versifications/${path}`, import.meta.url), 'utf8');

/** A book in USX 3 with every verse of its chapters (English numbering), each a short line. */
function usx(book: string, name: string, chapters: number[]): string {
  const body = chapters.map((last, c) => [
    `<chapter number="${c + 1}" style="c" sid="${book} ${c + 1}"/>`,
    `<para style="p">${Array.from({ length: last }, (_, v) => `<verse number="${v + 1}" style="v" sid="${book} ${c + 1}:${v + 1}"/>${name} ${c + 1}:${v + 1}.<verse eid="${book} ${c + 1}:${v + 1}"/>`).join(' ')}</para>`,
    `<chapter eid="${book} ${c + 1}"/>`
  ].join('\n')).join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>\n<usx version="3.0">\n<book code="${book}" style="id">Sample</book>\n<para style="h">${name}</para>\n${body}\n</usx>\n`;
}

const BOOKS: Record<string, { name: string; chapters: number[] }> = { RUT: { name: 'Ruth', chapters: [22, 23, 18, 22] }, JON: { name: 'Jonah', chapters: [17, 10, 10, 11] } };

export function startFakeDbl(port = FAKE_DBL_PORT): Promise<Server> {
  const vrs = library('paratext/eng.vrs');
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
    const json = (status: number, body: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    const heard = /^\/files\/([0-9a-f]{16})\/audio\/([A-Z0-9]{3})_(\d{3})\.mp3$/.exec(url.pathname);
    if (heard) {
      // Not real sound: the import only keeps the bytes by their hash.
      res.writeHead(200, { 'content-type': 'audio/mpeg' });
      res.end(`ID3 sample recording ${heard[1]} ${heard[2]} ${heard[3]}`);
      return;
    }
    const file = /^\/files\/([0-9a-f]{16})\/(\w+)\.(usx|vrs)$/.exec(url.pathname);
    if (file) {
      const book = BOOKS[file[2]!];
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(file[3] === 'vrs' ? vrs : book ? usx(file[2]!, book.name, book.chapters) : '');
      return;
    }
    const token = /token=([^,]+)/.exec(String(req.headers['x-dbl-authorization'] ?? ''))?.[1] ?? '';
    if (!token || token.startsWith('REFUSE')) return json(401, { error: 'Unauthorized' });
    const entry = (b: Sample) => ({
      uid: b.uid, name: b.name, medium: FAKE_RECORDINGS.includes(b) ? 'audio' : 'text', language: { isoCode: b.iso, name: b.language }, latestRevision: 2,
      primaryLicensorOrg: { name: b.licensor }
    });
    if (url.pathname === '/v1/content-entry-ids') return json(200, { ids: [...FAKE_BIBLES, ...FAKE_RECORDINGS].filter((b) => b.licensed).map((b) => b.uid) });
    if (url.pathname === '/v1/content-entries') {
      const medium = url.searchParams.get('medium');
      const of = medium === 'text' ? FAKE_BIBLES : medium === 'audio' ? FAKE_RECORDINGS : [];
      const items = of.filter((b) => url.searchParams.get('is_licensed_to_my_org') !== 'true' || b.licensed).map(entry);
      return json(200, { items, totalCount: items.length });
    }
    const one = /^\/v1\/content-entries\/([0-9a-f]{16})(\/files)?$/.exec(url.pathname);
    const b = one ? [...FAKE_BIBLES, ...FAKE_RECORDINGS].find((x) => x.uid === one[1]) : undefined;
    if (!one || !b) return json(404, { error: 'Not found' });
    if (!one[2]) {
      return json(200, { ...entry(b), revision: 2, nameAbbreviation: b.name.replace(/[^A-Z]/g, ''), copyrightStatement: `<p>© 2024 ${b.licensor}. Sample text for testing.</p>` });
    }
    const link = (name: string) => `http://127.0.0.1:${port}/files/${b.uid}/${name}`;
    if (FAKE_RECORDINGS.includes(b)) {
      const chapters = Object.entries(BOOKS).flatMap(([code, book]) => book.chapters.map((_, c) => `${code}_${String(c + 1).padStart(3, '0')}.mp3`));
      return json(200, { latestRevisionNumber: 2, publications: { a1: { items: chapters.map((f) => ({ fileURI: `release/audio/${f.slice(0, 3)}/${f}`, presignedURL: link(`audio/${f}`) })) } } });
    }
    return json(200, { latestRevisionNumber: 2, publications: { p1: { items: [
      { fileURI: 'release/USX_1/RUT.usx', presignedURL: link('RUT.usx') }, { fileURI: 'release/USX_1/JON.usx', presignedURL: link('JON.usx') },
      { fileURI: 'release/versification.vrs', presignedURL: link('versification.vrs') }
    ] } } });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  void startFakeDbl().then(() => console.log(`fake DBL on http://127.0.0.1:${FAKE_DBL_PORT}/v1`));
}
