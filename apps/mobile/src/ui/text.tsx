// The app's Text: React Native's, laid out in the reading direction. On iOS
// an unaligned line follows the phone's own language, so in a right-to-left
// app language on an English phone it would sit at the left; the base
// writing direction puts it where Arabic readers start (decision 81). Every
// screen imports Text from here (apps/mobile/test/i18n.test.ts holds them to it).
import { Platform, StyleSheet, Text as NativeText, type TextInstance, type TextProps, type TextStyle } from 'react-native';
import { factParts, isRtl, type FactPart } from '../i18n';

/**
 * Arabic, Hindi, Nepali and Bengali join the letters of a word by a line, and
 * space between the letters (a small heading's `letterSpacing`) breaks that
 * line (LAN-638). So a text with a letter of the scripts from Arabic to
 * Gurmukhi (U+0600 to U+0A7F) is drawn without that space, whatever language
 * the app shows: a name can be in any script.
 */
export function Text(props: TextProps & { ref?: React.Ref<TextInstance> }) {
  const joined = /[\u0600-\u0a7f]/.test(String(props.children)) && { letterSpacing: 0 };
  if (Platform.OS === 'android') return <NativeText {...props} style={[androidWeight(props.style), joined]} />;
  if (Platform.OS === 'web') {
    const parts = isRtl() && factParts(props.children);
    return <NativeText {...props} style={[props.style, joined]} {...(parts && { dir: 'rtl', children: parts.map(webPart) })} />;
  }
  return <NativeText {...props} style={[isRtl() && { writingDirection: 'rtl' }, props.style, joined]} />;
}

/**
 * In a browser each text takes the direction of its first letter
 * (react-native-web's `dir="auto"`), so an Arabic line that starts with a
 * Latin name ran from the left, its count out of order (LAN-599). Such a line
 * runs from the right, each name an element of its own that keeps its
 * direction to itself. No hidden marks go in: the words stay as written, to
 * copy and to find.
 */
const webPart = ([text, alone]: FactPart, i: number) => (alone ? <NativeText key={i} {...{ dir: 'auto' }}>{text}</NativeText> : text);

/**
 * Android draws a line in weight 700 that has a line height set wider than
 * React Native measured it, so a label as wide as its words loses its last
 * word ("Versions and" under Continue recording on a Pixel, 2026-10-16). At
 * 600 Android measures and draws alike, and its system font draws 600 and
 * 700 near enough the same, so there 700 is drawn at 600 (decision 139).
 */
function androidWeight(style: TextProps['style']): TextProps['style'] {
  const flat = StyleSheet.flatten(style) as TextStyle | undefined;
  if (!flat || flat.lineHeight === undefined) return style;
  return flat.fontWeight === '700' || flat.fontWeight === 'bold' || flat.fontWeight === 700 ? [style, { fontWeight: '600' }] : style;
}
