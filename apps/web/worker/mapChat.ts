/**
 * The chat with Claude on the ops dashboard's "Videos and issues map" (docs/stage-map.md, "Claude in the chat";
 * docs/decisions/2026-12-23-the-map-chat-uses-the-claude-plan.md): the Durable Object that holds each question while
 * it is answered (mapTalk.ts), and what the dashboard asks of it (OpsActions, opsActions.ts). The GitHub machine that
 * answers comes in by mapChatDoor.ts.
 */
import { DurableObject } from 'cloudflare:workers';
import { claudeWords } from './claudeWords';
import type { Env } from './env';
import { UUID, type MapChatDeps } from './mapChatDoor';
import { MapTalk, questionOf, usualOf, withoutNames, type MapQuestion } from './mapTalk';
import { startRun, type RunStart } from './startRun';

/** One question, named by its id; and one named 'usual' that knows how long the last answers took. */
export class MapTalks extends DurableObject<Env> {
  private readonly talk: MapTalk;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.talk = new MapTalk({
      get: (key) => ctx.storage.get(key), list: (options) => ctx.storage.list(options), put: (entries) => ctx.storage.put(entries),
      deleteAll: () => ctx.storage.deleteAll(), setAlarm: (at) => ctx.storage.setAlarm(at)
    });
    void ctx.blockConcurrencyWhile(() => this.talk.load());
  }

  ask(by: string, question: MapQuestion, usual: number | null) { return this.talk.ask(by, question, usual); }
  fail(error: string) { return this.talk.fail(error); }
  follow(by: string, from: number) { return this.talk.follow(by, from); }
  stop(by: string) { return this.talk.stop(by); }
  take(run: string) { return this.talk.take(run); }
  async write(run: string, from: number, lines: unknown[]) {
    const answer = await this.talk.write(run, from, lines);
    const { took } = this.talk;
    // The answer is on the page; how long it took is only for the next question's "usually".
    if (took !== null && !answer.stop && lines.length) await talkOf(this.env, 'usual').note(took).catch(() => {});
    return answer;
  }
  override alarm() { return this.talk.alarm(); }

  async usual(): Promise<number> { return usualOf((await this.ctx.storage.get<number[]>('times')) ?? []); }
  async note(took: number): Promise<void> { await this.ctx.storage.put('times', [...((await this.ctx.storage.get<number[]>('times')) ?? []), took].slice(-20)); }
}

const talkOf = (env: Env, id: string) => env.MAP_TALKS.get(env.MAP_TALKS.idFromName(id));

/** Why no machine answers, as the page says it. */
const startFault = (run: RunStart) => (run === 'no_token' ? 'This dashboard cannot start a GitHub machine. An admin must set OPS_RUN_GITHUB_TOKEN.' : 'GitHub did not start a machine. Send it again in some minutes.');

/** A question from the page: kept, and a GitHub machine started for it. Its id, or null when it is no question. */
export async function askMap(env: Env, by: string, input: unknown): Promise<string | null> {
  const question = questionOf(input);
  if (!question) return null;
  const id = crypto.randomUUID();
  const talk = talkOf(env, id);
  await talk.ask(by, question, await talkOf(env, 'usual').usual().catch(() => null));
  const run = await startRun(env.OPS_RUN_GITHUB_TOKEN, 'map-chat.yml', fetch, { id });
  if (run !== 'started') { console.error(`map chat: ${run}`); await talk.fail(startFault(run)); }
  return id;
}

export async function followMap(env: Env, by: string, id: string, from: number): Promise<ReadableStream<Uint8Array> | null> {
  return UUID.test(id) && Number.isInteger(from) && from >= 0 ? await talkOf(env, id).follow(by, from) : null;
}

export async function stopMap(env: Env, by: string, id: string): Promise<void> { if (UUID.test(id)) await talkOf(env, id).stop(by); }

export function mapChatDeps(env: Env, verify: MapChatDeps['verify']): MapChatDeps {
  return {
    verify,
    take: async (id, run) => {
      const question = await talkOf(env, id).take(run);
      return question && await withoutNames(question, claudeWords(env));
    },
    write: async (id, run, from, lines) => await talkOf(env, id).write(run, from, lines)
  };
}
