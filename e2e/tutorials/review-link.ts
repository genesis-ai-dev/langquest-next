// The review link of a film: what a team would see, not the address of the machine that films.
import type { Page } from 'playwright';
import { APP_LINK } from './playlists';

/** A review link reads as it does for a team (this machine's address otherwise), and the same in every film. */
export async function linksAsTeamsSeeThem(page: Page): Promise<void> {
  await page.route('**/api/v1/session/review-links', async (route) => {
    const response = await route.fetch();
    const made = await response.text();
    await route.fulfill({ response, body: made.replace(/https?:\/\/[^"/]+\/r\/[\w-]+/g, `${APP_LINK}/r/gR7mK2vXq9TzB4nLw8YcHd`) });
  });
}
