import { serviceClient, type Env } from './env';
import type { FilmedDeps } from './tutorialFilmed';
import { openItems } from '../../../server/tutorialRefilm';
import { settingsOf, VIDEO_TRIES, type TutorialSettings } from '../../../server/tutorialStages';

/** How much each stage does at a time, as the dashboard set it; the defaults when the database does not answer, so no run stops for it. */
export async function tutorialSettings(env: Env): Promise<TutorialSettings> {
  const { data, error } = await serviceClient(env).rpc('ops_tutorial_settings');
  if (error) console.error(`ops_tutorial_settings: ${error.message}`);
  return settingsOf(error ? null : data);
}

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
    },
    atOnce: async () => (await tutorialSettings(env)).filmLanguages,
    open: async () => {
      const { data, error } = await serviceClient(env).rpc('ops_tutorial_review_state');
      if (error) console.error(`ops_tutorial_review_state: ${error.message}`);
      const suggestions = (data as { suggestions?: Parameters<typeof openItems>[0] } | null)?.suggestions;
      return error || !suggestions ? null : openItems(suggestions, VIDEO_TRIES);
    }
  };
}
