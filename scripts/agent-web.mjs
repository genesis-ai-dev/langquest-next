#!/usr/bin/env node
// Ask the web researcher a question, from the issue manager's shell (scripts/agent-sandbox.mjs, `web`).
// Plain Node, no packages. The fix job puts a copy at /srv/agent/tools/web.mjs.
//
//   node /srv/agent/tools/web.mjs "Does expo-sqlite 16 run VACUUM on its own when a database shrinks?"
//
// A second Claude answers from any page of the web, with the address of each page it used. It sees only the
// question: never your files, the issue or production. A question that carries what people sent (their
// words, an id of a phone or an account) is refused: ask it in your own words. Waits up to 13 minutes.

import { request } from 'node:http';
import { pathToFileURL } from 'node:url';

export const WEB_URL = process.env.AGENT_WEB || 'http://127.0.0.1:47617/ask';

/** POST the question to the door; resolves { status, body }. */
export function ask(question, url = WEB_URL) {
  return new Promise((done, fail) => {
    const req = request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, timeout: 13 * 60_000 }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (body += c));
      res.on('end', () => done({ status: res.statusCode ?? 0, body }));
    });
    req.on('timeout', () => req.destroy(new Error('no answer in 13 minutes')));
    req.on('error', fail);
    req.end(JSON.stringify({ question }));
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const question = process.argv.slice(2).join(' ').trim();
  if (!question) {
    console.error('usage: node web.mjs "your question"');
    process.exit(2);
  }
  ask(question).then(({ status, body }) => {
    let j = {};
    try { j = JSON.parse(body); } catch { /* not JSON */ }
    if (status === 200 && typeof j.answer === 'string') {
      console.log(j.answer);
    } else {
      console.error(`the web researcher did not answer (${status}): ${j.error ?? body.slice(0, 300)}`);
      process.exit(1);
    }
  }).catch((e) => {
    console.error(`the web researcher cannot be reached: ${e.message}`);
    process.exit(1);
  });
}
