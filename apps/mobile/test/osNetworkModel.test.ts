import { networkTracker, sameNetwork } from '../src/sync/osNetworkModel';

// The operating system's network state as the app keeps it (src/sync/osNetworkModel.ts): events, and reads asked for
// where Android sends none. A read answers late, so what came after it wins.

const online = { isConnected: true, isInternetReachable: true, type: 'WIFI' };
const offline = { isConnected: false, isInternetReachable: false, type: 'NONE' };

describe('the network state, from events and reads again', () => {
  it('a read with nothing newer in between replaces a stale offline', () => {
    // Why: Android said "no network" while it blocked the app behind another one, and sends no event once it is back.
    const tracker = networkTracker();
    tracker.event(offline);
    const token = tracker.startRead();
    expect(tracker.finishRead(token, online)).toEqual(online);
    expect(tracker.state).toEqual(online);
  });

  it('a read answered after a newer event is dropped', () => {
    const tracker = networkTracker();
    const token = tracker.startRead();
    tracker.event(offline);
    expect(tracker.finishRead(token, online)).toBeNull();
    expect(tracker.state).toEqual(offline);
  });

  it('an older read answering after a newer one is dropped', () => {
    const tracker = networkTracker();
    const first = tracker.startRead();
    const second = tracker.startRead();
    expect(tracker.finishRead(second, online)).toEqual(online);
    expect(tracker.finishRead(first, offline)).toBeNull();
    expect(tracker.state).toEqual(online);
  });

  it('starts unknown, which is not offline', () => {
    expect(networkTracker().state).toEqual({});
  });

  it('two states are the same when connected, reachable and the kind of connection match', () => {
    expect(sameNetwork(online, { ...online })).toBe(true);
    expect(sameNetwork(online, { ...online, type: 'CELLULAR' })).toBe(false);
    expect(sameNetwork(online, { ...online, isInternetReachable: false })).toBe(false);
    expect(sameNetwork({}, {})).toBe(true);
  });
});
