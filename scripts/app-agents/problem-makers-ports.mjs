// Inside the closed room of a browser test (scripts/app-agents/problem-makers-room.mjs), which has no network: opens
// the ports of the local stack (ROOM_PORTS) on the room's own loopback, each through the socket in /mnt/ports that the
// problem makers' process answers, then runs the command it is given and ends as that ends.
import { spawn } from 'node:child_process';
import { connect, createServer } from 'node:net';

const ports = (process.env.ROOM_PORTS || '').split(',').filter(Boolean).map(Number);
const open = (port, host) => new Promise((done) => {
  createServer((from) => {
    const to = connect(`/mnt/ports/${port}.sock`);
    from.pipe(to).pipe(from);
    for (const [a, b] of [[from, to], [to, from]]) a.on('error', () => b.destroy()).on('close', () => b.destroy());
  }).on('error', () => done(false)).listen(port, host, () => done(true));
});
for (const p of ports) if (!(await open(p, '127.0.0.1'))) console.error(`Port ${p} did not open in the room.`);
for (const p of ports) await open(p, '::1');
const [cmd, ...args] = process.argv.slice(2);
spawn(cmd, args, { stdio: 'inherit' }).on('error', (e) => { console.error(e.message); process.exit(1); }).on('close', (code) => process.exit(code ?? 1));
