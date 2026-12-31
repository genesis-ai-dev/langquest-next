import type { BrowserContext, Page } from '@playwright/test';

/**
 * The web build standing in for a phone, for the tutorial films and the tests of what phones offer and a browser does
 * not: the download buttons, what is on this device, Ready for offline (apps/mobile/src/sync/offersOffline.ts,
 * docs/decisions/2026-12-23-a-browser-offers-nothing-to-keep-for-offline.md). Call it before the page loads; only a
 * local test build reads it.
 */
export async function asPhone(target: Page | BrowserContext): Promise<void> {
  await target.addInitScript(() => { (globalThis as { __langquestAsPhone?: boolean }).__langquestAsPhone = true; });
}
