import { serviceClient, type Env } from './env';

/**
 * What the team typed or named, as Claude may read it: email addresses, phone numbers and the names of people who
 * have an account are [hidden] (`public.ops_claude_words`, migration 20261231051700_claude_gets_no_personal_data.sql;
 * docs/production-reads.md, "What people write"). It answers a text for each text or fails: no text goes on unread.
 */
export type ClaudeWords = (texts: string[]) => Promise<string[]>;

export const claudeWords = (env: Env): ClaudeWords => async (texts) => {
  if (!texts.length) return [];
  const { data, error } = await serviceClient(env).rpc('ops_claude_words', { p_texts: texts });
  if (error) throw new Error(`ops_claude_words: ${error.message}`);
  if (!Array.isArray(data) || data.length !== texts.length) throw new Error('ops_claude_words: not a text for each');
  return data.map(String);
};
