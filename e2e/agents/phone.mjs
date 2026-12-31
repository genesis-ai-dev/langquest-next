#!/usr/bin/env node
// A phone for a Claude agent: one command, one thing a person can do with a phone. It is the only program such an agent
// may run (README.md beside it). One file that needs nothing from the repository, because the agent runs a copy of it
// as a Linux user that cannot read the repository. PHONE_URL is the phones' own server on this machine, and PHONE_KEY
// opens one person's phone and no other.
//
//   node phone.mjs look | tap <number or "words"> | type <number> "text" | enter | scroll up|down | back
//                  | wait <seconds> | hold <number> <seconds> | end done|stuck "why"
import { request } from 'node:http';

const { PHONE_URL, PHONE_KEY } = process.env;
if (!PHONE_URL || !PHONE_KEY) {
  console.error('There is no phone here: PHONE_URL and PHONE_KEY are not set.');
  process.exit(2);
}

const ask = (body) => new Promise((done, fail) => {
  const req = request(new URL('/do', PHONE_URL), { method: 'POST', headers: { 'content-type': 'application/json', 'x-phone-key': PHONE_KEY }, timeout: 150_000 }, (res) => {
    let text = '';
    res.setEncoding('utf8');
    res.on('data', (c) => (text += c));
    res.on('end', () => done({ status: res.statusCode ?? 0, text }));
  });
  req.on('timeout', () => req.destroy(new Error('it gave no answer')));
  req.on('error', fail);
  req.end(JSON.stringify(body));
});

try {
  const { status, text } = await ask({ args: process.argv.slice(2) });
  console.log(text);
  process.exitCode = status === 200 ? 0 : 1;
} catch (e) {
  console.error(`The phone does not answer: ${e.message}`);
  process.exitCode = 1;
}
