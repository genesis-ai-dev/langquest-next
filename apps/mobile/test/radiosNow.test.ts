import { onRadios, radiosOnNow, radiosReported } from '../src/nearby/radiosNow';

// Whether the nearby radios find now, for the header's Share nearby button (src/nearby/radiosNow.ts): whichever room
// holds them says it. Found on the emulator: with Share nearby open its own room looked for teammates while the
// header, reading the quiet room alone, said the radios rested.

describe('the nearby radios now', () => {
  afterEach(() => { radiosReported(false); });

  it('follows the room that holds them: the quiet room stops, Share nearby\'s own starts', () => {
    const told: boolean[] = [];
    const off = onRadios(() => told.push(radiosOnNow()));
    radiosReported(true);
    // Share nearby opens: the quiet room stops and says so, then the screen's room starts.
    radiosReported(false);
    radiosReported(true);
    expect(radiosOnNow()).toBe(true);
    expect(told).toEqual([true, false, true]);
    off();
  });

  it('tells no one when nothing changed, and nobody after they leave', () => {
    const told: boolean[] = [];
    const off = onRadios(() => told.push(radiosOnNow()));
    radiosReported(false);
    expect(told).toEqual([]);
    off();
    radiosReported(true);
    expect(told).toEqual([]);
  });
});
