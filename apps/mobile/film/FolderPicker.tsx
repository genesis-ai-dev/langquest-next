// The phone's own folder picker, drawn for the films (film/README.md). It belongs to Android and speaks the phone's
// language, so no words are drawn: grey bars stand where they are, and the voice says that a real phone looks a little
// different (e2e/tutorials/keep-your-work-safe.ts). In the order Android has it (Android 15, 2026-12-23): the card, a folder on
// it, the wide button at the bottom, then Android's own question.
import { useState, useSyncExternalStore } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { Text } from '../src/ui/text';
import { askedNow, onAsked, type Asked } from './phoneStorage';

const BLUE = '#1a73e8';
const INK = '#5f6368';
const LINE = '#dadce0';

const Bar = ({ w, h = 10, color = LINE }: { w: number; h?: number; color?: string }) => <View style={{ width: w, height: h, borderRadius: h / 2, backgroundColor: color }} />;

function Icon({ d, color = INK, size = 28 }: { d: string; color?: string; size?: number }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24"><Path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" /></Svg>;
}
const FOLDER = 'M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z';
const NEW_FOLDER = `${FOLDER}M12 10v6M9 13h6`;
const MENU = 'M4 7h16M4 12h16M4 17h16';
const FILE = 'M6 3h8l4 4v14H6zM14 3v4h4';

/** The card inside the phone, or a stick, so a viewer sees which one is being chosen. */
function Storage({ on }: { on: Asked['on'] }) {
  return on === 'card' ? <Icon size={34} color={BLUE} d="M7 3h7l4 4v14H7zM10 6v3M13 6v3" /> : (
    <Svg width={34} height={34} viewBox="0 0 24 24">
      <Rect x={7} y={9} width={10} height={12} rx={2} fill="none" stroke={BLUE} strokeWidth={2} />
      <Path d="M9 9V3h6v6M11 5.5v1M13 5.5v1" fill="none" stroke={BLUE} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

const OTHERS = [64, 88, 72, 54, 80];

export function FolderPicker() {
  const asked = useSyncExternalStore(onAsked, askedNow, askedNow);
  return asked ? <Picker asked={asked} /> : null;
}

function Picker({ asked }: { asked: Asked }) {
  const [step, setStep] = useState<'card' | 'folder' | 'ask'>('card');
  const files = asked.mode === 'files';
  const inside = step !== 'card';
  return (
    <Modal visible transparent={false} animationType="none" onRequestClose={() => asked.answer(false)}>
      <View style={styles.page} testID="film-picker">
        <View style={styles.top}>
          <Icon d={MENU} />
          <Storage on={asked.on} />
          <View style={styles.grow}>{inside ? <Text style={styles.name}>LangQuest</Text> : <Bar w={120} h={14} color={INK} />}</View>
          <View testID="film-new-folder"><Icon d={NEW_FOLDER} /></View>
        </View>
        <View style={styles.grid}>
          {!inside ? (
            <>
              {OTHERS.slice(0, 2).map((w) => <Tile key={w} w={w} />)}
              <Pressable style={[styles.tile, styles.pick]} testID="film-folder" onPress={() => setStep('folder')}>
                <Icon d={FOLDER} color={BLUE} /><Text style={styles.name}>LangQuest</Text>
              </Pressable>
              {OTHERS.slice(2).map((w) => <Tile key={w} w={w} />)}
            </>
          ) : files ? asked.files.map((f) => (
            <Pressable key={f.name} style={styles.file} testID="film-file" onPress={() => asked.answer(true)}>
              <Icon d={FILE} color={BLUE} /><Text style={styles.fileName}>{f.name}</Text>
            </Pressable>
          )) : null}
        </View>
        {files ? null : (
          <Pressable style={[styles.use, inside ? null : styles.useOff]} disabled={!inside} testID="film-use" onPress={() => setStep('ask')}>
            <Bar w={150} h={12} color={inside ? '#fff' : '#9aa0a6'} />
          </Pressable>
        )}
        {step === 'ask' ? (
          <View style={styles.over}>
            <View style={styles.question} testID="film-question">
              <Bar w={220} h={14} color={INK} /><Bar w={250} /><Bar w={180} />
              <View style={styles.answers}>
                <View style={styles.answer}><Bar w={56} h={12} color="#9aa0a6" /></View>
                <Pressable style={styles.answer} testID="film-allow" onPress={() => asked.answer(true)}><Bar w={56} h={12} color={BLUE} /></Pressable>
              </View>
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const Tile = ({ w }: { w: number }) => <View style={styles.tile}><Icon d={FOLDER} /><Bar w={w} /></View>;

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#fff', paddingTop: 36 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 18 },
  grow: { flex: 1 },
  name: { fontSize: 17, fontWeight: '600', color: '#202124' },
  grid: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignContent: 'flex-start', gap: 12, padding: 20 },
  tile: { width: '48%', height: 60, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, borderWidth: 1, borderColor: LINE, borderRadius: 4 },
  pick: { borderColor: BLUE },
  file: { width: '100%', minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14, borderWidth: 1, borderColor: LINE, borderRadius: 4 },
  fileName: { flex: 1, fontSize: 15, color: '#202124' },
  use: { height: 56, margin: 20, borderRadius: 28, backgroundColor: BLUE, alignItems: 'center', justifyContent: 'center' },
  useOff: { backgroundColor: '#e8eaed' },
  over: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  question: { width: 320, backgroundColor: '#fff', borderRadius: 24, padding: 24, gap: 14 },
  answers: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, paddingTop: 12 },
  answer: { height: 48, minWidth: 84, alignItems: 'center', justifyContent: 'center' }
});
