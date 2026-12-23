// The map on the ops dashboard is a committed bundle (apps/admin/src/generated/stageMapPage.ts, docs/stage-map.md).
import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
// @ts-expect-error a plain .mjs build script, without types
import { bundleMap, bundleTools, MAP_FILE, TOOLS_FILE } from './build-stage-map.mjs';

it('the map is built from its source: run npm run build:map after a change in apps/admin/map', async () => {
  expect(await bundleMap()).toBe(await readFile(MAP_FILE, 'utf8'));
  expect(await bundleTools()).toBe(await readFile(TOOLS_FILE, 'utf8'));
});
