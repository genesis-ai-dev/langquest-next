// The one command of a problem maker's session: runs its own test file in the closed room, by the door that
// scripts/app-agents/problem-makers-room.mjs opened for it (PROBLEM_DOOR), and prints what the run shows.
import { request } from 'node:http';

const door = process.env.PROBLEM_DOOR || '';
if (!door) { console.error('There is no PROBLEM_DOOR: scripts/app-agents/problem-makers.mjs sets it.'); process.exit(2); }
request(door, { method: 'POST' }, (res) => { res.setEncoding('utf8'); res.on('data', (c) => process.stdout.write(c)); res.on('end', () => process.stdout.write('\n')); })
  .on('error', (e) => { console.error(`The door is closed: ${e.message}`); process.exitCode = 1; })
  .end();
