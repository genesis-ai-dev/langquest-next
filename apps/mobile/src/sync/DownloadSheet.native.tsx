import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { GhostBtn, Group, MovingBar, PrimaryBtn, ProgressBar, Row, Sheet, SmallBtn } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space, TINT } from '../ui/theme';
import { partsTotal, type DownloadParts, type DownloadState } from './bookDownloadModel';

/**
 * A book's download as one thing to watch (docs/book-download-plan.md, Carl, 2026-12-01): a sheet over the Map that
 * says how many of the book's files are here, of which kind, and what to do meanwhile, and ends with a result in large
 * words and one way on. Hide leaves it running; the book's line (`DownloadRow`) says where it stands and opens the sheet
 * again. Stop asks first, since it lets go of what the download kept. The words are its source's: the server's
 * (sync/useBookDownload.ts) or a teammate's phone's (map/NearbySave.native.tsx).
 */
export interface DownloadWords {
  title: string;
  /** What to do meanwhile, or what is left and how it comes. */
  sub: string | null;
}

export function DownloadSheet(props: {
  visible: boolean; what: string; words: DownloadWords; state: DownloadState; parts: DownloadParts | 'checking';
  onHide: () => void; onStop: () => void; onContinue?: () => void; onDone: () => void; testID?: string;
}) {
  const { state, parts } = props;
  const [stopping, setStopping] = useState(false);
  // A new phase, or the sheet opened again, starts from its own buttons, not the question Stop asked.
  useEffect(() => { setStopping(false); }, [state.phase, props.visible]);
  const testID = props.testID ?? 'download-sheet';
  const close = state.running ? props.onHide : props.onDone;
  const footer = stopping ? (
    <View style={{ gap: space.sm }}>
      <PrimaryBtn label={t('offline.bookDownload.stopConfirm')} tone="red" icon="close" onPress={() => { setStopping(false); props.onStop(); }} help={t('offline.bookDownload.stopHelp')} />
      <GhostBtn label={t('offline.bookDownload.keepGoing')} onPress={() => setStopping(false)} full help={t('offline.bookDownload.keepGoingHelp')} />
    </View>
  ) : (
    <View style={{ gap: space.sm }}>
      {/* help-each: at most two buttons, each saying what it does in its own `help`. */}
      {state.buttons.map((b) => {
        switch (b) {
          case 'hide':
            return <PrimaryBtn key={b} label={t('offline.bookDownload.hide')} icon="down" onPress={props.onHide} help={t('offline.bookDownload.hideHelp')} />;
          case 'stop':
            return <GhostBtn key={b} label={t('offline.bookDownload.stop')} icon="close" full onPress={() => setStopping(true)} help={t('offline.bookDownload.stopHelp')} />;
          case 'continue':
            return props.onContinue
              ? <PrimaryBtn key={b} label={t('offline.bookDownload.continue')} icon="download" onPress={props.onContinue} help={t('offline.bookDownload.continueHelp')} />
              : null;
          case 'done':
            return state.buttons.includes('continue') && props.onContinue
              ? <GhostBtn key={b} label={t('common.done')} full onPress={props.onDone} help={t('offline.bookDownload.doneHelp')} />
              : <PrimaryBtn key={b} label={t('common.done')} onPress={props.onDone} help={t('offline.bookDownload.doneHelp')} />;
        }
      })}
    </View>
  );
  return (
    <Sheet visible={props.visible} title={props.what} onClose={close} footer={footer}>
      <View testID={testID} style={{ gap: space.md }}>
        {stopping ? (
          <>
            <Text style={styles.result}>{t('offline.bookDownload.stopTitle', { what: props.what })}</Text>
            <Text style={txt.body}>{t('offline.bookDownload.stopBody')}</Text>
          </>
        ) : (
          <>
            <Text testID={`${testID}-title`} style={[styles.result, { color: toneColor(state.tone) }]}>{props.words.title}</Text>
            {props.words.sub ? <Text style={txt.body}>{props.words.sub}</Text> : null}
            {/* A book with nothing to bring says only its result, not "0 of 0 files". */}
            {parts !== 'checking' && partsTotal(parts).total === 0 && !state.running ? null
              : <DownloadCount parts={parts} tone={state.tone} running={state.running} testID={`${testID}-count`} />}
            {parts !== 'checking' ? <PartsList parts={parts} /> : null}
          </>
        )}
      </View>
    </Sheet>
  );
}

const toneColor = (tone: DownloadState['tone']) => (tone === 'done' ? TINT.greenText : tone === 'amber' ? TINT.amberText : C.primary);

/** The large count of the book's files here, with a bar: moving while nothing is counted yet. */
function DownloadCount(props: { parts: DownloadParts | 'checking'; tone: DownloadState['tone']; running: boolean; testID: string }) {
  const { parts } = props;
  const color = toneColor(props.tone);
  if (parts === 'checking') {
    return (
      <View testID={props.testID} style={{ gap: space.xs }}>
        <Text style={[txt.body, { fontWeight: '700' }]}>{t('offline.summary.checking')}</Text>
        <MovingBar color={color} />
      </View>
    );
  }
  const { here, total } = partsTotal(parts);
  const words = t('offline.group.progressFiles', { here, count: total });
  return (
    <View testID={props.testID} accessible accessibilityRole="progressbar" accessibilityLabel={words} accessibilityValue={{ min: 0, max: total, now: here }} style={{ gap: space.xs }}>
      <Text style={[styles.count, { color }]}>{words}</Text>
      <ProgressBar value={total ? (here / total) * 100 : 100} color={color} height={10} />
    </View>
  );
}

/** Each kind of file, here of all, and what cannot come now: so the person sees what is still coming. */
function PartsList(props: { parts: DownloadParts }) {
  const { parts } = props;
  const rows = ([
    ['recordings', t('offline.bookDownload.parts.recordings'), parts.recordings],
    ['study', t('offline.bookDownload.parts.study'), parts.study],
    ['reference', t('offline.bookDownload.parts.reference'), parts.reference]
  ] as const).filter(([, , p]) => p.total > 0);
  if (rows.length === 0 && parts.cannot === 0) return null;
  return (
    <Group>
      {rows.map(([key, label, p], i) => (
        <Row key={key} testID={`download-part-${key}`} label={label} sub={t('offline.bookDownload.parts.count', { here: p.here, total: p.total })}
          last={i === rows.length - 1 && parts.cannot === 0} />
      ))}
      {parts.cannot > 0 ? (
        <Row testID="download-part-cannot" label={t('offline.bookDownload.cannot', { count: parts.cannot })} sub={t('offline.bookDownload.cannotSub')} last />
      ) : null}
    </Group>
  );
}

/**
 * The download under way, or its result, on the book's line: what the sheet's title says, the count, and a tap that opens
 * the sheet again. Close takes a result away; under way, Stop is in the sheet.
 */
export function DownloadRow(props: {
  words: DownloadWords; state: DownloadState; parts: DownloadParts | 'checking'; onOpen: () => void; onClose?: () => void; testID?: string;
}) {
  const { state, parts } = props;
  const color = toneColor(state.tone);
  const counting = parts === 'checking';
  const total = counting ? null : partsTotal(parts);
  const count = total ? t('offline.group.progressFiles', { here: total.here, count: total.total }) : t('offline.summary.checking');
  const below = state.phase === 'done' ? null : (
    <View style={{ gap: space.xs }} accessible accessibilityRole="progressbar" accessibilityLabel={count}
      {...(total ? { accessibilityValue: { min: 0, max: total.total, now: total.here } } : {})}>
      <Text style={[txt.xs, { fontWeight: '700', color }]}>{count}</Text>
      {counting || state.phase === 'waiting' ? <MovingBar color={color} /> : <ProgressBar value={total && total.total ? (total.here / total.total) * 100 : 0} color={color} />}
    </View>
  );
  return (
    <Group>
      <Row testID={props.testID ?? `download-${state.phase}`} icon="download" iconColor={color} label={props.words.title} sub={props.words.sub ?? undefined}
        help={t('offline.bookDownload.rowHelp')} below={below} onPress={props.onOpen} last
        {...(!state.running && props.onClose ? {
          action: <SmallBtn testID="download-dismiss" icon="close" label={t('common.close')} help={t('offline.bookDownload.closeHelp')} onPress={props.onClose} />
        } : {})} />
    </Group>
  );
}

const styles = StyleSheet.create({
  result: { ...txt.h2, fontWeight: '700' },
  count: { fontSize: 28, lineHeight: 34, fontWeight: '800' }
});
