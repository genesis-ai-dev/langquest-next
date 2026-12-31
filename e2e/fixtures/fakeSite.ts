// An organization's website and API on this machine (docs/own-content.md): the
// local Worker reads it (CONTENT_SOURCES_LOCAL, scripts/web-dev-vars.ts). The
// API opens with the key "hope-key" in X-Api-Key; the website is open.
//
// The UI test of content from a website starts it (e2e/ui/09-language-setup-own-content.spec.ts).
import { createServer, type Server } from 'node:http';

const guide = (n: string, title: string, what: string) => ({
  id: Number(n), title: `Luke ${n} ${title}`, updated: '2026-12-01',
  html: `<h2>Listen and picture it</h2><p>${what}</p><img src="/img/road.png" alt="The road"><h2>Act it out</h2><p>Say the story in your own words.</p>`
});

export async function startFakeSite(png: Uint8Array): Promise<{ url: string; stop: () => Promise<void> }> {
  const guides = [guide('10:25-37', 'The good neighbor', 'A lawyer asked Jesus a hard question.'), guide('15:1-7', 'The lost sheep story', 'A shepherd looked for one sheep.')].map((g, i) => ({ ...g, id: i + 1 }));
  const words = [{ id: 'priest', term: 'priest', meaning: 'A man who serves in the temple.' }];
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const send = (status: number, type: string, body: string | Uint8Array) => { res.writeHead(status, { 'content-type': type }); res.end(body); };
    const json = (body: unknown) => send(200, 'application/json', JSON.stringify(body));
    if (url.pathname === '/img/road.png') return send(200, 'image/png', png);
    if (url.pathname.startsWith('/api') && req.headers['x-api-key'] !== 'hope-key') return send(401, 'application/json', '{"error":"key"}');
    if (url.pathname === '/api') return json({ guides: '/api/guides', words: '/api/words' });
    if (url.pathname === '/api/words') return json(words);
    // A page for each guide, as a long list is given.
    if (url.pathname === '/api/guides') { const page = Number(url.searchParams.get('page') ?? 1); return json({ data: [guides[page - 1]], meta: { page, totalPages: 2, total: 2 } }); }
    if (url.pathname === '/studies/') return send(200, 'text/html', '<html><head><title>Studies</title></head><body><a href="luke-8">Luke 8</a><a href="luke-9">Luke 9</a></body></html>');
    const m = /^\/studies\/luke-(\d+)$/.exec(url.pathname);
    if (m) return send(200, 'text/html', `<html><head><title>Luke ${m[1]} | Hope</title></head><body><nav>Menu</nav><main><h2>Listen</h2><p>The story of Luke ${m[1]}.</p><h2>Talk</h2><p>What do you see?</p></main></body></html>`);
    return send(404, 'text/html', 'Not here');
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const at = server.address() as { port: number };
  return { url: `http://localhost:${at.port}`, stop: () => new Promise((ok) => { server.closeAllConnections(); server.close(() => ok()); }) };
}
