#!/usr/bin/env node
// One question of the chat on the ops dashboard's "Videos and issues map", answered on a GitHub machine with the
// team's Claude plan (docs/stage-map.md, "Claude in the chat";
// docs/decisions/2026-12-23-the-map-chat-uses-the-claude-plan.md). .github/workflows/map-chat.yml runs it: the
// person's page waits for this machine, so each second counts, and it is plain Node with no `npm ci`.
//
//   node scripts/map-chat.mjs <question id>    takes the question from the app's Worker, starts Claude Code, and
//                                              sends its words and its changes to the page while they come
//   node scripts/map-chat.mjs tools <file>     Claude's tools of the map, for Claude Code (MCP over stdio)
//
// Claude has only those tools: no shell, no files, no web. Its process gets none of the job's keys but the plan's
// token. This public repository's log says only how long each part took and how many words and changes there were.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAP_PROMPT, MAP_TOOLS, MapTools } from '../apps/admin/src/generated/mapTools.mjs';
import { fullOf, readingOf } from './claude-plan.mjs';
import { oidcToken } from './gh.mjs';

const DOOR = 'https://next.langquest.org/api/map-chat';
/** A page gets the words this often, at most: soon enough to read along. */
const SEND_MS = 350;
/** With nothing to say, the page still hears this often that the machine works; the answer says when to stop. */
const BEAT_MS = 3000;
/** Longer than this is no answer of a chat. */
const MOST_MS = 8 * 60_000;
const INSTALL_MS = 90_000;
const TOOL = 'mcp__map__';
/** What the page says while Claude writes for a tool. */
const DOES = { change_map: 'changes', suggest_map: 'suggests', ask_team: 'asks' };
const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });

// ---- Claude's words and tools, as the page takes them ----

/**
 * Pure but for its memory: turns each line of Claude Code's stream-json into lines for the page (apps/web/worker/mapTalk.ts
 * MapLine). A change goes to the page only after the tool took it, so the page never tries one that does not work.
 */
export function pageLines() {
  const calls = new Map();
  let now = '';
  const at = (word) => (word === now ? [] : [{ now: (now = word) }]);
  return (m) => {
    if (m.parent_tool_use_id) return [];
    if (m.type === 'stream_event') {
      const e = m.event ?? {};
      if (e.type === 'content_block_start') {
        const kind = e.content_block?.type;
        if (kind === 'text') return [...at('writes'), { text: '\n' }];
        if (kind === 'tool_use') return at(DOES[e.content_block.name.slice(TOOL.length)] ?? 'changes');
        return kind === 'thinking' ? at('thinks') : [];
      }
      return e.type === 'content_block_delta' && e.delta?.type === 'text_delta' && e.delta.text ? [{ text: e.delta.text }] : [];
    }
    const blocks = Array.isArray(m.message?.content) ? m.message.content : [];
    if (m.type === 'assistant') for (const b of blocks) if (b.type === 'tool_use') calls.set(b.id, b);
    if (m.type !== 'user') return [];
    return blocks.flatMap((b) => {
      const call = b.type === 'tool_result' && !b.is_error ? calls.get(b.tool_use_id) : null;
      if (!call) return [];
      return [{ use: call.name.slice(TOOL.length), input: call.input }, ...at('looks')];
    });
  };
}

/** Pure: why Claude gave no whole answer, in words for the person, from all its messages; null when it did. */
export function faultOf(messages, now = Date.now()) {
  const result = messages.findLast((m) => m.type === 'result');
  if (result && !result.is_error && result.subtype === 'success') return null;
  const full = fullOf(readingOf(messages.map((m) => JSON.stringify(m)), new Date(now)), now);
  if (full) return { error: 'Our Claude plan is used up for now.', until: full.until };
  if (result?.subtype === 'error_max_turns') return { error: 'Claude needed too many steps. Ask for a smaller part.' };
  if (/authenticat|oauth|log ?in|401/i.test(String(result?.result ?? ''))) return { error: 'Claude does not accept the key of our plan. An admin must make a new one.' };
  return { error: 'Claude\'s answer was not complete. Send it again.' };
}

// ---- the door of the app's Worker ----

/** Sends lines to the page in order, some at a time; each call says from which line on, so a second try adds nothing twice. */
export class Sender {
  waiting = [];
  /** How many of those were in a call already: their words stay as they are, since the Worker can have them. */
  tried = 0;
  sent = 0;
  stopped = false;
  lost = 0;
  last = 0;
  constructor(post) { this.post = post; }
  add(...lines) {
    for (const line of lines) {
      const before = this.waiting.at(-1);
      if (line.text !== undefined && before?.text !== undefined && this.waiting.length > this.tried) before.text += line.text;
      else this.waiting.push(line);
    }
  }
  async send() {
    const lines = this.waiting.slice();
    if (!lines.length && Date.now() - this.last < BEAT_MS) return;
    this.tried = lines.length;
    try {
      const { stop } = await this.post({ from: this.sent, lines });
      this.waiting.splice(0, lines.length);
      this.tried = 0;
      this.sent += lines.length;
      this.last = Date.now();
      this.lost = 0;
      if (stop) this.stopped = true;
    } catch (e) {
      this.lost += 1;
      if (this.lost > 5) { this.stopped = true; console.log(`The app's Worker does not take the answer: ${e.message}`); }
      await sleep(400 * this.lost);
    }
  }
  /** All that waits, before the machine goes away. */
  async all() { while (this.waiting.length && this.lost <= 5) await this.send(); }
}

/** The door for one question. A token of GitHub lasts some minutes, so a new one is asked for before it ends. */
function doorOf(id) {
  return async (body) => {
    const token = await oidcToken(DOOR, { workflow: 'map-chat.yml', keepMs: 150_000 });
    const res = await fetch(`${DOOR}/${id}`, {
      method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(15_000),
      headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {})
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  };
}

// ---- Claude Code ----

/** Claude Code's place: the workflow puts it there while this script reads the question. */
async function claudeCode(file, until = Date.now() + INSTALL_MS) {
  while (!existsSync(file)) { if (Date.now() > until) throw new Error('Claude Code did not install.'); await sleep(100); }
  const path = readFileSync(file, 'utf8').trim();
  if (!path) throw new Error('Claude Code did not install.');
  return path;
}

/** What Claude Code starts with. The question goes in by stdin, never as an argument. */
export function claudeArgs(folder) {
  return ['-p', '--model', 'opus', '--effort', 'medium', '--max-turns', '12', '--tools', '', '--strict-mcp-config', '--mcp-config', join(folder, 'mcp.json'),
    '--allowedTools', MAP_TOOLS.map((t) => TOOL + t.name).join(','), '--setting-sources', '', '--no-session-persistence', '--system-prompt', MAP_PROMPT,
    '--output-format', 'stream-json', '--verbose', '--include-partial-messages'];
}

/** Claude's answer to one question: every message of Claude Code goes to `on`; `stopped` ends it. */
export async function askClaude({ claude, question, on, stopped, env = process.env }) {
  const folder = mkdtempSync(join(tmpdir(), 'map-chat-'));
  writeFileSync(join(folder, 'question.json'), JSON.stringify({ map: question.map, live: question.live }));
  writeFileSync(join(folder, 'mcp.json'), JSON.stringify({ mcpServers: { map: { command: process.execPath, args: [fileURLToPath(import.meta.url), 'tools', join(folder, 'question.json')] } } }));
  const child = spawn(claude, claudeArgs(folder), {
    cwd: folder, stdio: ['pipe', 'pipe', 'ignore'],
    env: { PATH: env.PATH, HOME: env.HOME, CLAUDE_CODE_OAUTH_TOKEN: env.CLAUDE_CODE_OAUTH_TOKEN, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1' }
  });
  child.stdin.on('error', () => {});
  child.stdin.end(question.ask);
  const messages = [];
  const over = new Promise((done, bad) => { child.on('close', done); child.on('error', bad); });
  const watch = setInterval(() => { if (stopped()) child.kill('SIGTERM'); }, 200);
  const late = setTimeout(() => child.kill('SIGKILL'), MOST_MS);
  try {
    for await (const line of createInterface({ input: child.stdout })) {
      let m;
      try { m = JSON.parse(line); } catch { continue; }
      if (m.type !== 'stream_event') messages.push(m);
      on(m);
    }
    await over;
  } finally { clearInterval(watch); clearTimeout(late); }
  return messages;
}

/** The whole work of the machine for one question. */
export async function answer({ door, claude, env = process.env }) {
  const began = Date.now();
  const question = await door().catch(async () => { await sleep(1000); return door(); });
  if (!question) { console.log('This question is answered or stopped already.'); return []; }
  const sender = new Sender(door);
  let going = true;
  const sending = (async () => { while (going && !sender.stopped) { await sender.send(); await sleep(SEND_MS); } })();
  const lines = pageLines();
  let messages = [];
  let fault;
  try {
    const path = await claude;
    sender.add({ state: 'claude' });
    messages = await askClaude({ claude: path, question, env, stopped: () => sender.stopped, on: (m) => sender.add(...lines(m)) });
    fault = faultOf(messages);
  } catch (e) {
    console.log(`Claude did not start: ${e.message}`);
    fault = { error: 'Claude did not start on the GitHub machine. Send it again.' };
  }
  going = false;
  await sending;
  if (!sender.stopped) { sender.add(fault ?? { done: true }); await sender.all(); }
  console.log(`${fault ? 'No whole answer' : 'Answered'} after ${Math.round((Date.now() - began) / 1000)} s, ${sender.sent} lines to the page.`);
  return messages;
}

// ---- Claude's tools (MCP over stdio: one JSON-RPC message a line) ----

/** Pure: the answer to one message of Claude Code, or null when it wants none. */
export function toolAnswer(tools, m) {
  if (m.id === undefined) return null;
  const good = (result) => ({ jsonrpc: '2.0', id: m.id, result });
  if (m.method === 'initialize') return good({ protocolVersion: m.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'map', version: '1' } });
  if (m.method === 'ping') return good({});
  if (m.method === 'tools/list') return good({ tools: MAP_TOOLS.map((t) => ({ name: t.name, description: t.description, inputSchema: t.input_schema })) });
  if (m.method === 'tools/call') {
    const used = tools.use(String(m.params?.name), m.params?.arguments);
    return good({ content: [{ type: 'text', text: used.text }], ...(used.refused ? { isError: true } : {}) });
  }
  return { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Not here.' } };
}

async function serveTools(file) {
  const { map, live } = JSON.parse(readFileSync(file, 'utf8'));
  const tools = new MapTools(map, live);
  for await (const line of createInterface({ input: process.stdin })) {
    let m;
    try { m = JSON.parse(line); } catch { continue; }
    const out = toolAnswer(tools, m);
    if (out) process.stdout.write(`${JSON.stringify(out)}\n`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [what, file] = process.argv.slice(2);
  if (what === 'tools') await serveTools(file);
  else {
    const messages = await answer({ door: doorOf(what), claude: claudeCode(process.env.CLAUDE_CODE_FILE) });
    // For the step that notes Claude's tokens (scripts/claude-usage.mjs): numbers only leave the machine.
    if (process.env.EXECUTION) writeFileSync(process.env.EXECUTION, JSON.stringify(messages));
  }
}
