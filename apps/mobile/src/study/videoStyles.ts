// A film's frame, shared by its tile and its players (VideoTile.tsx, VideoPlayer.tsx).
import { StyleSheet } from 'react-native';
import { radius } from '../ui/theme';

export const videoStyles = StyleSheet.create({
  frame: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000', borderRadius: radius.md, overflow: 'hidden' }
});
