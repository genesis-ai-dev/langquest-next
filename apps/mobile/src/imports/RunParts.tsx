// The parts of an import sheet that every importer shares (decisions.md 174):
// a run being built, with how far it has got and a way to stop it; and a run
// that is ready, with what it made and a way to set it aside. FIA's and
// Aquifer's sheet (ImportSheet.tsx) and the Digital Bible Library's
// (DblSheet.tsx) both show them.
import { View } from 'react-native';
import { t } from '../i18n';
import { Banner, Group, LinkBtn, ProgressBar, Row } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space } from '../ui/theme';
import { importedLine, type ImportRun } from './model';

/** A run waiting or importing: what it is building, how far it has got, and Stop. */
export function RunBuilding(props: { run: ImportRun; body: string; progress: string; total: number; names: string; onStop: () => void }) {
  const { run } = props;
  return (
    <View style={{ gap: space.md }}>
      <Banner icon="clock" tone="brand" title={run.state === 'waiting' ? t('imports.building.waiting') : t('imports.building.importing')} body={props.body} />
      <View style={{ gap: space.xs }}>
        <Text style={txt.sm}>{props.progress}</Text>
        <ProgressBar value={props.total ? (run.done / props.total) * 100 : 0} label={props.progress} />
      </View>
      {props.names ? <Text style={txt.smMuted}>{props.names}</Text> : null}
      <LinkBtn label={t('imports.building.stop')} help={t('imports.building.stopHelp')} onPress={props.onStop} />
    </View>
  );
}

/**
 * A run that is ready: each item it made, new or an update, then the
 * "Share with other organizations" switch when the importer allows sharing
 * (`share` null hides it), and "Don't publish this import".
 */
export function RunReady(props: { run: ImportRun; has: (itemId: string) => boolean; share: boolean | null; onShare: () => void; onSetAside: () => void }) {
  const { run } = props;
  return (
    <View style={{ gap: space.md }}>
      <Text style={txt.body}>{t('imports.ready.intro')}</Text>
      <Group>
        {run.manifest.map((it, i) => (
          <Row key={it.itemId} icon="sparkle" label={it.name} last={i === run.manifest.length - 1}
            sub={importedLine(it)}
            badge={props.has(it.itemId) ? t('imports.ready.update') : t('imports.ready.new')} badgeTone={props.has(it.itemId) ? 'amber' : 'green'} />
        ))}
      </Group>
      {props.share !== null ? (
        <Group>
          <Row label={t('imports.ready.share')} sub={t('imports.ready.shareSub')} role="switch" checked={props.share} onPress={props.onShare} last />
        </Group>
      ) : null}
      <LinkBtn label={t('imports.ready.setAside')} help={t('imports.ready.setAsideHelp')} color={C.muted} onPress={props.onSetAside} />
    </View>
  );
}
