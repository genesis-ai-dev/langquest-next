// What a script does round the phone it films (apps/mobile/film/README.md): plugs a memory card or a stick in, puts a
// backup on it, brings a teammate's phone near. Each goes to the filming build's `window.__film`; what a person taps, the
// film taps on the screen. A build without it (npm run export:web with no FILM_PHONE=1) stops the script with the reason.
import type { Page } from 'playwright';
import type { Stage } from '../../apps/mobile/film/stageTypes';
import type { SavedBackup } from '../ui/offline-phone';
import type { Mic } from './tutorial';
import { asIs, escape, uiCounted, uiText } from './ui';
import { button, id, shows } from './workspace';

async function stage<K extends keyof Stage>(page: Page, does: K, ...how: Parameters<Stage[K]>): Promise<void> {
  const there = await page.evaluate(([d, h]) => {
    const film = (globalThis as unknown as { __film?: Record<string, (...a: unknown[]) => void> }).__film;
    if (!film?.[d as string]) return false;
    film[d as string]!(...(h as unknown[]));
    return true;
  }, [does, how] as const);
  if (!there) throw new Error('This video needs the filming build: FILM_PHONE=1 npm run export:web -w mobile -- development (docs/tutorial-videos.md)');
}

/** `card`: the memory card that stays in the phone. `stick`: a card or USB stick plugged in for now. */
export const plugIn = (page: Page, what: 'card' | 'stick') => stage(page, 'plug', what, true);
export const takeOut = (page: Page, what: 'card' | 'stick') => stage(page, 'plug', what, false);
/** The backup, on the stick or card that is in the phone. */
export const putBackup = (page: Page, b: SavedBackup) => stage(page, 'file', b.name, b.buffer.toString('base64'));
export const teammateComesNear = (page: Page, ...how: Parameters<Stage['teammate']>) => stage(page, 'teammate', ...how);
export const newPhone = (page: Page, ...how: Parameters<Stage['newPhone']>) => stage(page, 'newPhone', ...how);
export const letIn = (page: Page) => stage(page, 'letIn');

/** One of the phone's tabs, and the cloud in the header, by what it says. */
export const tab = (page: Page, name: string) => page.getByRole('tab', { name }).locator('visible=true').first();
export const cloud = (page: Page, name: RegExp) => page.getByRole('button', { name }).locator('visible=true').first();
export const words = (page: Page, s: string | RegExp) => page.getByText(s, typeof s === 'string' ? { exact: true } : {}).locator('visible=true').last();

/** The cloud with no internet and passages that wait, by the app's catalog lines: with one passage, some languages write no number. */
export const waiting = (page: Page) =>
  cloud(page, asIs(new RegExp(`^${escape(uiText('account.sync.standing.offline'))}, (?:${uiCounted('uploads.barPassages').source})$`)));

/** The internet goes, and the person records the passage they were asked for: three parts that only this phone has. Ends on My Work. */
export async function recordWithNoInternet(page: Page, mic: Mic): Promise<void> {
  await page.getByText('Luke 13:31–35').locator('visible=true').first().waitFor({ timeout: 60_000 });
  await page.context().setOffline(true);
  await id(page, 'primary-action').click();
  await shows(page, 'path-step-record');
  await id(page, 'primary-action').click();
  await shows(page, 'record-button');
  await id(page, 'record-button').click();
  await mic.say(0);
  await id(page, 'record-button').click();
  await page.getByText('Stopped', { exact: true }).waitFor();
  await button(page, 'Done').click();
  await shows(page, 'publish-button');
  await button(page, /^Parts 1–3, 3 parts · /).waitFor({ timeout: 60_000 });
  await button(page, 'Close').click();
  while (!(await tab(page, 'Work').isVisible())) {
    await button(page, 'Back').click();
    await page.waitForTimeout(500);
  }
  await waiting(page).waitFor({ timeout: 30_000 });
}
