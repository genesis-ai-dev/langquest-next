import { ContentMineRow } from './ContentMineRow';
import { languageName } from '@langquest-next/core';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import type { InstallItem } from '../nearby/carriedApkModel';
import { Card, LinkBtn } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { t } from '../i18n';
import { C, onColor, space, TINT } from '../ui/theme';
import { KeptList } from './KeptList';
import { Block } from './offline';
import { installBlock } from './syncScreenModel';
import { isOffline } from './uploadsModel';

/**
 * Inside Sync's Ready for offline fold (decisions.md 61, docs/decisions/2026-11-18-sync-and-offline-one-screen.md):
 * what the fold's own line cannot say (syncScreenModel.ts `readyLine` says how many kept passages are here, how much is
 * still to download and what to do about it). The recordings no device can download yet (`notSent`). Which passages
 * are kept, with the size of each (KeptList.tsx), and the room all of it takes, by organization and language. What the person's own passages take along. The install file, for someone who can let a new person in (`installFileItem`):
 * never got, too old, downloaded but not chosen, or ready, with the next step (`installBlock`),
 * and, while online, a line when the kept copy is behind this phone's app.
 * Then what always works offline and what needs a connection, folded, since it never changes.
 */
export function ReadyForOffline(props: { ctx: Ctx; notSent: number; install: InstallItem | null; installKeeps: boolean; installBehind: boolean;
  /** The room everything here takes, by organization and language (offlineSpace/SpaceList.tsx): `onRemoved` after offline content was removed. */ space: (onRemoved: () => void) => ReactNode }) {
  const { ctx, notSent } = props;
  const [always, setAlways] = useState(false);
  // The kept list keeps the rows of passages let go while it shows: what was removed leaves it at once.
  const [removals, setRemovals] = useState(0);
  const install = props.install ? installBlock(props.install, props.installKeeps, isOffline(ctx.language.online), props.installBehind) : null;
  const language = ctx.languageId ? languageName(ctx.org.state, ctx.languageId) : t('offline.card.thisLanguage');
  return (
    <View style={styles.list}>
      {notSent > 0 ? <Text style={txt.xs}>{t('offline.card.notSent', { count: notSent })}</Text> : null}
      <KeptList key={removals} ctx={ctx} />
      {props.space(() => setRemovals((n) => n + 1))}
      {/* What a person's own passages take along, and the next download's list starts from (docs/offline-content-plan.md section 2). */}
      <ContentMineRow ctx={ctx} />
      {install ? (
        <>
          <Block icon={install.good ? 'check' : 'warning'} tint={install.good ? onColor.green : TINT.amberText} bg={install.good ? TINT.green : TINT.amber}
            title={t('nearby.installFile.title')} body={install.body} />
          {install.way === 'offline' ? <Text style={[txt.xs, { color: TINT.amberText }]}>{t('nearby.letIn.getOffline')}</Text>
            : install.way !== null ? (
              <LinkBtn label={install.way === 'choose' ? t('nearby.letIn.choose') : t('screens.get_install_file')} help={t('nearby.installFile.linkHelp')}
                onPress={() => ctx.go('get_install_file')} style={{ alignSelf: 'flex-start' }} />
            ) : null}
        </>
      ) : null}
      <LinkBtn label={t('offline.card.worksOffline')} help={t('offline.card.worksOfflineHelp')} expanded={always}
        onPress={() => setAlways((o) => !o)} style={{ alignSelf: 'flex-start' }} />
      {always ? (
        <>
          <Block icon="check" tint={onColor.green} bg={TINT.green} title={t('offline.card.alwaysTitle')}
            body={t('offline.card.alwaysBodyStudy', { language })} />
          <Block icon="cloud" tint={TINT.amberText} bg={TINT.amber} title={t('offline.card.needsTitle')}
            body={[
              t('offline.card.needsNotDownloadedStudy'),
              t('offline.card.needsFinished'),
              t('offline.card.needsFilms'),
              t('offline.card.needsReports'),
              t('offline.card.needsOtherLanguages')
            ].map((l) => t('offline.card.bullet', { line: l })).join('\n')} />
        </>
      ) : null}
    </View>
  );
}

/**
 * In Ready for offline's place in a browser, which cannot open the web app without a connection (decisions.md 58): what to
 * do when it drops, and that a phone is for working offline. Amber once it has dropped.
 */
export function NoConnectionCard(props: { offline: boolean }) {
  return (
    <Card>
      <Block icon="notOnPhone" tint={props.offline ? TINT.amberText : C.primary} bg={props.offline ? TINT.amber : C.light}
        title={t('offline.web.title')} body={t('offline.web.body')} />
    </Card>
  );
}

const styles = StyleSheet.create({
  list: { padding: space.lg, gap: space.md }
});
