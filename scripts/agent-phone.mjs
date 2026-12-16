#!/usr/bin/env node
/**
 * The issue manager's way to the phone helper (scripts/agent-phones.mjs), installed as
 * /srv/agent/tools/phone.mjs on the fix team's machine.
 *
 *   node /srv/agent/tools/phone.mjs start <android|ios|both> [tags]   puts your change (what you changed in
 *        this copy, now) into the phone tests on GitHub, with only the flows of those tags (for example
 *        smoke, or a tag of a flow you added under apps/mobile/test/maestro/flows); prints the check's id
 *   node /srv/agent/tools/phone.mjs wait <id>   waits up to 9 minutes, then prints the check: still
 *        running, or each phone's flows, the failures with Maestro's error and picture, and the folder
 *        with every picture (read them with your Read tool)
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

const [command, a, b] = process.argv.slice(2);
let r;
if (command === 'start' && a) r = await call('POST', '/checks', { phones: a, flows: b ?? '' });
else if (command === 'wait' && /^\d+$/.test(a ?? '')) r = await call('GET', `/checks/${a}?wait=540`);
else if (command === 'list') r = await call('GET', '/checks');
else {
  console.error('usage: phone.mjs start <android|ios|both> [tags] | wait <id> | list');
  process.exit(2);
}
let out = r.text;
try { out = JSON.stringify(JSON.parse(r.text), null, 2); } catch { /* as it came */ }
console.log(out);
process.exit(r.status && r.status < 300 ? 0 : 1);
