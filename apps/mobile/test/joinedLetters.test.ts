import type { TextProps, TextStyle } from 'react-native';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// What the app's Text (src/ui/text.tsx) hands React Native, on each platform.
const { platform, flatten } = vi.hoisted(() => {
  const merge = (style: unknown): object => (Array.isArray(style) ? Object.assign({}, ...style.map(merge)) as object : { ...(style || {}) as object });
  return { platform: { OS: 'web' }, flatten: merge };
});
vi.mock('react-native', () => ({ Platform: platform, StyleSheet: { flatten }, Text: 'Text' }));

import { showLanguage } from '../src/i18n';
import { Text } from '../src/ui/text';

const HEADING = { fontSize: 13, letterSpacing: 1.4 } as const;
const drawn = (children: TextProps['children'], style: TextProps['style'] = HEADING): TextStyle =>
  flatten((Text({ children, style }).props as TextProps).style);

describe.each(['web', 'ios', 'android'])('small headings on %s', (os) => {
  beforeEach(() => { platform.OS = os; showLanguage('en'); });

  it.each([
    ['Bengali', 'আপনার জন্য এরপর'],
    ['Hindi', 'आपके लिए अगला'],
    ['Nepali', 'तपाईंका लागि अर्को'],
    ['Arabic', 'التالي لك']
  ])('puts no space between the joined letters of %s', (_, words) => {
    expect(drawn(words)).toEqual({ fontSize: 13, letterSpacing: 0 });
  });

  it('finds joined letters among the parts of a line', () => {
    expect(drawn(['हिन्दी', ' · ', 3]).letterSpacing).toBe(0);
  });

  it.each(['Next for you', 'À suivre', 'ለእርስዎ ቀጣይ', 'รายการถัดไป', '下一步', 'နောက်တစ်ခု'])('keeps the space of %s', (words) => {
    expect(drawn(words)).toEqual(HEADING);
  });

  it('keeps the space of a text with no words', () => {
    expect(drawn(null)).toEqual(HEADING);
  });
});

it('still runs from the right on an iPhone in Arabic, and draws 700 at 600 on Android', () => {
  platform.OS = 'ios';
  showLanguage('ar');
  expect(drawn('التالي لك')).toEqual({ fontSize: 13, letterSpacing: 0, writingDirection: 'rtl' });
  showLanguage('en');
  platform.OS = 'android';
  expect(drawn('हिन्दी', { fontWeight: '700', lineHeight: 21 })).toEqual({ fontWeight: '600', lineHeight: 21, letterSpacing: 0 });
});
