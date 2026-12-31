// Letters inside a drawing (an avatar's initials, a chart's axis), in the
// app's font. A browser gives an SVG's text the font of the element around
// it: a button's own, or a serif on a plain page, never the font React Native
// gives the app's Text. A phone draws its system font already. Every drawing
// imports SvgText from here (apps/mobile/test/i18n.test.ts holds them to it).
import { Platform } from 'react-native';
import { Text, type TextProps } from 'react-native-svg';
import { isRtl } from '../i18n';

// i18n-ignore: a font's name. React Native's web build writes it out as the font list the app's Text has.
const FONT = Platform.OS === 'web' ? { fontFamily: 'System' } : null;

/**
 * A phone reads `start` as the left end of the words in every language. A
 * browser reads it as the end they begin at, the right one on an Arabic page,
 * and drew each label on the other side of its place, past the drawing's edge
 * (LAN-672): there the two are turned round, so one drawing serves both.
 */
function anchor(at: TextProps['textAnchor']): TextProps['textAnchor'] {
  if (Platform.OS !== 'web' || !isRtl() || at === 'middle') return at;
  return at === 'end' ? 'start' : 'end';
}

export function SvgText(props: TextProps) {
  return <Text {...FONT} {...props} textAnchor={anchor(props.textAnchor)} />;
}
