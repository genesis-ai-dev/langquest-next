import { vi } from 'vitest';

/**
 * Asking for the microphone (src/recording/askForMicrophone.ts). Why: Expo asks Android each time, and many Androids take
 * the app off the screen for a moment to answer, even once the permission is given. In Carl's test of 2026-12-29 each
 * recording turned Share nearby's radios off that way and cut the session with the other phone.
 */

const phone = vi.hoisted(() => ({ OS: 'android', held: false, unread: false, answer: true, calls: [] as string[], during: [] as boolean[] }));

vi.mock('react-native', () => ({ Platform: { get OS() { return phone.OS; } } }));
vi.mock('expo-audio', () => ({
  AudioModule: {
    getRecordingPermissionsAsync: async () => {
      phone.calls.push('read');
      if (phone.unread) throw new Error('not read');
      return { granted: phone.held };
    },
    requestRecordingPermissionsAsync: async () => {
      phone.calls.push('ask');
      phone.during.push(mic.microphonePromptOpen());
      return { granted: phone.answer };
    }
  }
}));

const mic = await import('../src/recording/askForMicrophone');

beforeEach(() => { Object.assign(phone, { OS: 'android', held: false, unread: false, answer: true, calls: [], during: [] }); });

describe('asking for the microphone', () => {
  it('asks Android nothing once it is allowed', async () => {
    phone.held = true;
    expect((await mic.askForMicrophone()).granted).toBe(true);
    expect(phone.calls).toEqual(['read']);
  });

  it.each([['not allowed yet', false], ['not read', true]] as const)('asks Android while it is %s, with the prompt said to be open', async (_what, unread) => {
    phone.unread = unread;
    expect((await mic.askForMicrophone()).granted).toBe(true);
    phone.answer = false;
    expect((await mic.askForMicrophone()).granted).toBe(false);
    expect(phone.calls).toEqual(['read', 'ask', 'read', 'ask']);
    expect(phone.during).toEqual([true, true]);
    expect(mic.microphonePromptOpen()).toBe(false);
  });

  it.each(['ios', 'web'])('asks as before on %s, which answers at once', async (os) => {
    phone.OS = os;
    phone.held = true;
    await mic.askForMicrophone();
    expect(phone.calls).toEqual(['ask']);
  });
});
