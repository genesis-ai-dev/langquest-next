// A reader for a passage's sources (docs/reference-material.md), as the
// explore screen shows a Bible (screens/sources.tsx). It shows the
// passage's verses (a bridge is one row) in the chosen version, Play
// passage (only the passage, across chapter files), the verse playing
// highlighted, a tap on a verse to play on from there, ±10 seconds, and
// the source's copyright. States are honest: no audio says so, nothing is
// simulated, and the built-in text says it is a last resort.
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { IconBtn, LinkBtn } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { openContentLink } from '../ui/share';
import { C, radius, space, target, type as T } from '../ui/theme';
import { emptyBibleText, type SourceOption, type VerseRow } from './model';
import { PlayError } from './player';
import { usePassagePlayer } from './usePassagePlayer';
import { usePassageSource, type PassageSources } from './useSources';
import { creditText, DBP_TERMS, optionCredit } from './licence';
import { a11yState } from '../ui/a11yModel';


/** The explore screen's reader: one Bible, which may not be chosen yet, for a passage. */
export function SourceView(props: {
  ctx: Ctx;
  languageId: string;
  passage: PassageSources;
  option: SourceOption | undefined;
}) {
  const { ctx, passage, option } = props;
  const src = usePassageSource(ctx, option, passage);
  const signature = `${option?.itemId ?? ''}:${passage.ref}:${src?.plan?.parts.length ?? 0}`;
  const player = usePassagePlayer({
    plan: src?.plan ?? null, rows: src?.rows ?? null, signature,
    resolve: (i) => {
      const part = src?.plan?.parts[i];
      const ch = src?.chapters.find((c) => c.chapter === part?.chapter);
      if (!ch) return Promise.reject(new PlayError(t('sources.reader.noAudioForChapter'), 'no_audio'));
      return ch.resolve();
    },
    local: (i) => !!src?.chapters.find((c) => c.chapter === src.plan?.parts[i]?.chapter)?.local,
    language: { orgId: ctx.language.orgId, languageId: props.languageId }
  });

  const canManage = ctx.session.can('manage_reference');
  const abbr = option?.abbreviation ?? '';
  const plan = src?.plan ?? null;
  const timed = !!plan && plan.parts.some((p) => p.timing);

  if (!passage.range) {
    return (
      <View style={styles.card}>
        <Text style={txt.smMuted}>{t('sources.reader.noVerses')}</Text>
      </View>
    );
  }

  const playerBar = option ? (
    <View style={styles.card}>
      {plan ? (
        <View style={styles.playerRow}>
          <IconBtn name="restart" label={t('common.backTenSeconds')} help={t('recording.player.back10Help')} size={target.min} bg={C.light} color={C.primary} disabled={!player.started} onPress={() => player.skip(-10)} />
          <IconBtn name={player.playing ? 'pause' : 'play'} size={target.primary} bg={C.light} color={C.primary}
            label={player.playing ? t('common.pause') : t('sources.reader.playIn', { abbr })} help={t('recording.player.playHelp')} onPress={player.toggle} />
          <IconBtn name="skip" label={t('sources.reader.forwardTen')} help={t('sources.reader.forwardHelp')} size={target.min} bg={C.light} color={C.primary} disabled={!player.started} onPress={() => player.skip(10)} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[txt.sm, { fontWeight: '700' }]}>
              {player.loading ? t('common.loading') : player.playing ? (player.current ? t('sources.reader.playingVerse', { verse: player.current.key }) : t('sources.reader.playing'))
                : player.started ? t('sources.reader.paused') : t('sources.reader.playPassage')}
            </Text>
            <Text style={txt.xs}>{src?.chapters.some((c) => c.local) ? t('sources.reader.onDevice', { abbr }) : abbr}</Text>
          </View>
        </View>
      ) : (
        <View style={{ gap: space.xs }}>
          <Text style={[txt.sm, { fontWeight: '700' }]}>{src?.loading ? t('common.loading') : t('sources.reader.noAudioIn', { abbr })}</Text>
          {!src?.loading && canManage ? <Text style={txt.xs}>{t('sources.reader.giveAudio')}</Text> : null}
        </View>
      )}
      {plan && plan.wholeChapters ? <Text style={txt.xs}>{t('sources.reader.wholeChapter')}</Text>
        : plan && !timed ? <Text style={txt.xs}>{t('sources.reader.noTimings')}</Text> : null}
      {plan && plan.missing.length > 0 ? (
        <Text style={txt.xs}>{t('sources.reader.missingChapters', { count: plan.missing.length, chapters: plan.missing.map((c) => formatNumber(c)).join(t('sources.listSeparator')), abbr })}</Text>
      ) : null}
      {player.error ? <Text accessibilityRole="alert" style={txt.error}>{player.error}</Text> : null}
    </View>
  ) : null;

  const verses = !option ? (
    <View style={styles.card}>
      <Text style={txt.smMuted}>{emptyBibleText({ loading: passage.loading, notOnDevice: passage.notOnDevice }, t('sources.reader.noBible'))}</Text>
    </View>
  ) : (
    <View style={styles.textCard}>
      {src?.rows ? src.rows.map((row) => (
        <HelpRow key={row.key} of="source.verse">
          <VerseRowView row={row} here={player.current?.key === row.key && player.started} timed={timed}
            onPress={() => { if (timed) player.playFrom(row); }} />
        </HelpRow>
      )) : (
        <Text style={[txt.smMuted, { padding: space.md }]}>{src?.loading || !src ? t('common.loading') : src.textProblem}</Text>
      )}
    </View>
  );

  // One short credit, its licence by its one name (LAN-2); the full notice is in the © sheet.
  const credit = option && src && option.kind !== 'builtin' ? creditText(optionCredit(option, src.copyright)) : '';
  const copyright = option && src ? (
    <View style={{ gap: 2, paddingHorizontal: space.xs }}>
      {option.kind === 'builtin' ? (
        <Text style={txt.xs}>{t('sources.reader.builtIn')}</Text>
      ) : option.sharedBy ? <Text style={txt.xs}>{t('sources.reader.sharedBy', { org: option.sharedBy })}</Text> : null}
      {credit ? <Text style={txt.xs}>{t('sources.reader.copyright', { abbr: option.abbreviation, line: credit })}</Text> : null}
      {src.bibleBrain ? <LinkBtn label={t('sources.reader.terms')} style={{ alignSelf: 'flex-start' }} accessibilityLabel={t('sources.reader.termsLabel')} help={t('sources.reader.termsHelp')} onPress={() => openContentLink(DBP_TERMS)} /> : null}
    </View>
  ) : null;

  return (
    <View style={{ gap: space.sm }}>
      {playerBar}
      {verses}
      {copyright}
    </View>
  );
}

/** One verse: a tap plays on from it when the audio is timed, and only then is it a part help explains. */
function VerseRowView(props: { row: VerseRow; here: boolean; timed: boolean; onPress: () => void }) {
  const { row } = props;
  const spot = useHelpSpot(t('reference.bible.verse', { verse: row.key }), props.timed ? t('sources.reader.verseHelpPlays') : undefined, props.timed ? props.onPress : undefined);
  return (
    <Pressable onPress={spot.id ? spot.onPress : props.onPress} accessibilityRole="button" {...a11yState({ selected: props.here }, 'button')}
      accessibilityLabel={t('sources.reader.verseLabel', { verse: row.key, text: row.text })} accessibilityHint={props.timed ? t('sources.reader.playsFromVerse') : undefined}
      style={({ pressed }) => [styles.verse, props.here && styles.playing, pressed && styles.pressed]}>
      <Text style={[styles.verseNum, props.here && { color: C.primary }]}>{row.key}</Text>
      <Text style={[styles.verseText, { flex: 1 }]}>{row.text}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.7 },
  card: { backgroundColor: C.card, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, padding: space.md, gap: space.sm },
  playerRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  textCard: { backgroundColor: C.card, borderRadius: radius.xl, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, paddingVertical: space.xs },
  verse: { flexDirection: 'row', gap: space.sm, borderRadius: radius.md, marginHorizontal: space.xs, paddingHorizontal: space.sm, paddingVertical: 6, minHeight: target.min },
  playing: { backgroundColor: C.light },
  verseNum: { minWidth: 34, textAlign: 'right', paddingTop: 4, fontSize: T.xs, fontWeight: '700', color: C.muted, fontVariant: ['tabular-nums'] },
  verseText: { fontSize: T.base, lineHeight: 28, color: C.dark }
});
