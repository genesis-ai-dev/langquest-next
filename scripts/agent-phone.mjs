#!/usr/bin/env node
/**
 * The issue manager's way to the phone helper (scripts/agent-phones.mjs), installed as
 * /srv/agent/tools/phone.mjs on the fix team's machine.
 *
 *   node /srv/agent/tools/phone.mjs start <android|ios|both> [tags] [--room <MB>] [--before]   puts your change (what you
 *        changed in this copy, now) into the phone tests on GitHub, with only the flows of those tags (for
 *        example smoke, or a tag of a flow you added under apps/mobile/test/maestro/flows); prints the check's
 *        id. --room: an Android phone that is almost full, with this many MB of storage left (100 to 4000).
 *        --before: only your phone flow goes, so the phones show the app as it is without your fix
 *   node /srv/agent/tools/phone.mjs wait <id>   waits up to 9 minutes, then prints the check: still
 *        running, or each phone's flows, the failures with Maestro's error and picture, and the folder
 *        with every picture (read them with your Read tool)
 *   node /srv/agent/tools/phone.mjs ready       whether your change as it is now needs a phone before it may go on,
 *        and whether one of your checks showed it. Run it before you write fix.json
 *   node /srv/agent/tools/phone.mjs list        every check of this job
 */
import { request } from 'node:http';

const URL_BASE = process.env.AGENT_PHONES || 'http://127.0.0.1:47618';

function call(method, path, body) {
  return new Promise((done, fail) => {
    const req = request(`${URL_BASE}${path}`, { method, headers: { 'content-type': 'application/json' }, timeout: 10 * 60_000 }, (res) => {
      let text = '';
      res.on('data', (c) => (text += c));
      res.on('end', () => done({ status: res.statusCode, text }));
    });
    req.on('timeout', () => req.destroy(new Error('no answer from the phone helper')));
    req.on('error', fail);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

const args = process.argv.slice(2);
const before = args.includes('--before');
if (before) args.splice(args.indexOf('--before'), 1);
const roomAt = args.indexOf('--room');
const room = roomAt < 0 ? null : Number(args.splice(roomAt, 2)[1]);
const [command, a, b] = args;
let r;
if (command === 'start' && a) r = await call('POST', '/checks', { phones: a, flows: b ?? '', ...(room === null ? {} : { room }), ...(before ? { before } : {}) });
else if (command === 'ready') r = await call('GET', '/ready');
else if (command === 'wait' && /^\d+$/.test(a ?? '')) r = await call('GET', `/checks/${a}?wait=540`);
else if (command === 'list') r = await call('GET', '/checks');
else {
  console.error('usage: phone.mjs start <android|ios|both> [tags] [--room <MB>] [--before] | wait <id> | ready | list');
  process.exit(2);
}
let out = r.text;
try { out = JSON.stringify(JSON.parse(r.text), null, 2); } catch { /* as it came */ }
console.log(out);
process.exit(r.status && r.status < 300 ? 0 : 1);
