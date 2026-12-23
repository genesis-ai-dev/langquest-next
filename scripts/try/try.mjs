import { existsSync, readFileSync } from 'node:fs';
import { answer } from '../map-chat.mjs';
import { make } from './q.mjs';
const claude = (async () => { while (!existsSync(process.env.CLAUDE_CODE_FILE)) await new Promise((r) => setTimeout(r, 100)); return readFileSync(process.env.CLAUDE_CODE_FILE, 'utf8').trim(); })();
for (const say of ['Why does so much work wait for a person?', 'Remind the person after 2 days when a fix waits for them.', 'Suggest a better map']) {
  const t = Date.now(); let last = '';
  console.log('=====', say);
  const door = async (b) => { if (!b) return make(say); for (const l of b.lines) console.log(((Date.now() - t) / 1000).toFixed(1), JSON.stringify(l).slice(0, 1500)); return { stop: false }; };
  const messages = await answer({ door, claude });
  for (const m of messages) console.log('  msg', m.type, m.subtype ?? '', m.type === 'result' ? JSON.stringify({ ...m, result: undefined }).slice(0, 1500) : m.type === 'system' ? JSON.stringify({ model: m.model, tools: m.tools, mcp: m.mcp_servers }).slice(0, 400) : '');
}
