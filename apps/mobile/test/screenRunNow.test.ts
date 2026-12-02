import { NEARBY_RUN_START } from '../src/nearby/nearbyRunModel';
import { onScreenRun, screenRunNow, screenRunReported } from '../src/nearby/screenRunNow';

// What Share nearby's own room sees, for the header's Share nearby button and the switch's line (src/nearby/screenRunNow.ts).
// Found 2026-12-01: a phone taking a teammate's files on Share nearby showed no green dot, since the header read the quiet
// room alone.

describe("Share nearby's run, for the header", () => {
  afterEach(() => { screenRunReported(NEARBY_RUN_START); });

  it('is the start state until the screen says otherwise, then each change, and the start state again as it closes', () => {
    expect(screenRunNow()).toBe(NEARBY_RUN_START);
    const told: boolean[] = [];
    const off = onScreenRun(() => told.push(screenRunNow().running));
    const running = { ...NEARBY_RUN_START, running: true };
    screenRunReported(running);
    expect(screenRunNow()).toBe(running);
    screenRunReported(NEARBY_RUN_START);
    expect(told).toEqual([true, false]);
    off();
  });

  it('tells no one when nothing changed, and nobody after they leave', () => {
    const told: boolean[] = [];
    const off = onScreenRun(() => told.push(screenRunNow().running));
    screenRunReported(NEARBY_RUN_START);
    expect(told).toEqual([]);
    off();
    screenRunReported({ ...NEARBY_RUN_START, running: true });
    expect(told).toEqual([]);
  });
});
