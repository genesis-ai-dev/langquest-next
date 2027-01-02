// The app's Text: React Native's, laid out in the reading direction. On iOS
// an unaligned line follows the phone's own language, so in a right-to-left
// app language on an English phone it would sit at the left; the base
// writing direction puts it where Arabic readers start (decision 81). Every
// screen imports Text from here (apps/mobile/test/i18n.test.ts holds them to it).
import { createContext, useContext } from 'react';
import { Platform, StyleSheet, Text as NativeText, type TextInstance, type TextProps, type TextStyle } from 'react-native';
import { factParts, hasRtl, isRtl, type FactPart } from '../i18n';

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
    const Web = isRtl() ? RtlWebText : NativeText;
    return <Web {...props} style={[props.style, joined]} />;
  }
  return <NativeText {...props} style={[isRtl() && { writingDirection: 'rtl' }, props.style, joined]} />;
}

/** Whether this text is a piece of another text, which places it. */
const InText = createContext(false);

/**
 * A browser also starts a line on the side of its first letter, so on an
 * Arabic page a passage's Latin name sat at the far left of its row
 * (LAN-674). Such words get a box only as wide as they are, at the start of
 * the part that holds them: the right, or the left in an `alwaysLtr` part.
 * Words that wrap fill the line, so an English paragraph reads as it did.
 */
function RtlWebText(props: TextProps & { ref?: React.Ref<TextInstance> }) {
  const inText = useContext(InText);
  const { children, numberOfLines: lines } = props;
  const parts = factParts(children);
  let text = <NativeText {...props} {...(parts && { dir: 'rtl', children: parts.map(webPart) })} />;
  if (!inText && !hasRtl(String(children))) {
    // A box of its own takes no underline from the text around it, so it asks for it.
    const box = {
      display: lines && lines > 1 ? '-webkit-inline-box' : 'inline-block', verticalAlign: 'top',
      textDecorationLine: 'inherit', textDecorationStyle: 'inherit', textDecorationColor: 'inherit'
    } as unknown as TextStyle;
    text = (
      <NativeText {...props} numberOfLines={lines === 1 ? 1 : undefined} style={[props.style, { writingDirection: 'inherit' } as unknown as TextStyle]}>
        <NativeText {...{ dir: 'auto' }} numberOfLines={lines} style={box}>{children}</NativeText>
      </NativeText>
    );
  }
  return <InText.Provider value>{text}</InText.Provider>;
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
