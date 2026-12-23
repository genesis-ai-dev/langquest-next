import { CONTENT_TYPES } from '@langquest-next/core';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { GhostBtn, Group, MovingBar, PrimaryBtn, ProgressBar, Row, Sheet } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space, TINT } from '../ui/theme';
import { contentTypeName } from '../i18n/contentTypeNames';
import { partsTotal, type DownloadParts, type DownloadState, type PartCount } from './bookDownloadModel';

/**
 * A book's download as one thing to watch (docs/book-download-plan.md, Carl, 2026-12-01): a sheet over the Map that
 * says how many of the book's files are here, of which kind, and what to do meanwhile, and ends with a result in large
 * words and one way on. Hide leaves it running; the book's progress bar, where its Download button was, says where it
 * stands and opens the sheet again (`GroupProgress`), so no row of its own moves the chapters. Stop asks first, since it lets go of what the download kept. The words are its source's: the server's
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

/**
 * The team's recordings and each type of the download's list, here of all, and what cannot come now: so the person
 * sees what is still coming, by the rows the sheet that asked showed (KeepSheet, sync/offline.tsx). A type with no
 * file to come is left out.
 */
function PartsList(props: { parts: DownloadParts }) {
  const { parts } = props;
  // A recording its own device has not uploaded cannot come yet either: the count over this list leaves both out.
  const cannot = parts.cannot + parts.notUploaded;
  const rows: [key: string, label: string, count: PartCount][] = [
    ['recordings', t('offline.group.keepWhat', { count: parts.count }), parts.recordings],
    ...CONTENT_TYPES.map((c): [string, string, PartCount] => [c.id, contentTypeName(c.id), parts.types[c.id]])
  ];
  const shown = rows.filter(([, , p]) => p.total > 0);
  if (shown.length === 0 && cannot === 0) return null;
  return (
    <Group>
      {shown.map(([key, label, p], i) => (
        <Row key={key} testID={`download-part-${key}`} label={label} sub={t('offline.bookDownload.parts.count', { here: p.here, total: p.total })}
          last={i === shown.length - 1 && cannot === 0} />
      ))}
      {cannot > 0 ? (
        <Row testID="download-part-cannot" label={t('offline.bookDownload.cannot', { count: cannot })} sub={t('offline.bookDownload.cannotSub')} last />
      ) : null}
    </Group>
  );
}

const styles = StyleSheet.create({
  result: { ...txt.h2, fontWeight: '700' },
  count: { fontSize: 28, lineHeight: 34, fontWeight: '800' }
});
