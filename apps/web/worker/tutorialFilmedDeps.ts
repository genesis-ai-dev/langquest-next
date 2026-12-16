import { serviceClient, type Env } from './env';
import type { FilmedDeps } from './tutorialFilmed';

/**
 * The filming's door, wired for the Worker (index.ts): the intake job's object, and the filming
 * switches with the service role. Here and not in tutorialFilmed.ts, which e2e type-checks
 * without Cloudflare's types.
 */
export function filmedDeps(env: Env, verify: FilmedDeps['verify']): FilmedDeps {
  return {
    verify,
    intake: () => env.JOBS.get(env.JOBS.idFromName('tutorial-intake')).run({ again: true }),
    languages: async () => {
      const { data, error } = await serviceClient(env).rpc('ops_tutorial_filming_languages');
      if (error) throw new Error(`ops_tutorial_filming_languages: ${error.message}`);
      return (data as string[]) ?? [];
    }
  };
}
