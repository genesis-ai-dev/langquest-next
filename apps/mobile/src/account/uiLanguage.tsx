// Me → Language, and the same choice on the sign-in screen (LAN-42): the
// language LangQuest speaks to you in. Each language is named in itself, so
// someone who reads only that language finds it, with its name in the
// language showing under it. A draft (not yet approved, i18n/languages.ts)
// says so. Picking one restarts the app in it; picking the one showing
// saves the choice and closes the sheet. A phone that holds the help audio of
// another language asks first whether to remove it (Caleb, 2026-12-31).
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import { languageInfo, t, UI_LANGUAGES, currentLanguage, type UiLanguage } from '../i18n';
import { formatBytes } from '../i18n/format';
import { pickLanguage } from '../i18n/languages';
import { chooseLanguage, chosenLanguage, deviceTags, phoneLanguage } from '../i18n/start';
import { helpAudioNotIn, removeHelpAudio, type KeptHelpAudio } from '../helpMode/helpAudio';
import { HelpBadge } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { GhostBtn, Ico, PrimaryBtn, Row, Sheet } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { C, radius, space, target } from '../ui/theme';
import { choiceChangesLanguage } from '../i18n/uiLanguageChoice';
import { waitForSaves } from '../storage/savesBeforeRestart';
import { isRecording } from '../recording/recorderState';

/** The language's name in the language showing: "Arabic", "Árabe", "阿拉伯语". */
function nameHere(code: UiLanguage): string {
  switch (code) {
    case 'en': return t('uiLanguage.names.en');
    case 'es': return t('uiLanguage.names.es');
    case 'pt': return t('uiLanguage.names.pt');
    case 'fr': return t('uiLanguage.names.fr');
    case 'ar': return t('uiLanguage.names.ar');
    case 'sw': return t('uiLanguage.names.sw');
    case 'ha': return t('uiLanguage.names.ha');
    case 'am': return t('uiLanguage.names.am');
    case 'hi': return t('uiLanguage.names.hi');
    case 'bn': return t('uiLanguage.names.bn');
    case 'ne': return t('uiLanguage.names.ne');
    case 'id': return t('uiLanguage.names.id');
    case 'zh-Hans': return t('uiLanguage.names.zhHans');
    case 'th': return t('uiLanguage.names.th');
    case 'my': return t('uiLanguage.names.my');
    case 'tl': return t('uiLanguage.names.tl');
  }
}

function LanguageSheet(props: { visible: boolean; onClose: () => void }) {
  const [changing, setChanging] = useState(false);
  /** The language picked, while the sheet asks about the help audio this phone holds in the others. */
  const [asking, setAsking] = useState<{ code: UiLanguage | null; old: KeptHelpAudio[] } | null>(null);
  const chosen = chosenLanguage();
  const phone = phoneLanguage();
  const pick = (code: UiLanguage | null) => {
    // The language already showing: the choice is saved, nothing restarts, so the sheet just closes.
    if (!choiceChangesLanguage(code, currentLanguage(), deviceTags())) {
      chooseLanguage(code);
      props.onClose();
      return;
    }
    const old = helpAudioNotIn(pickLanguage(code, deviceTags()));
    if (old.length > 0) setAsking({ code, old });
    else change(code, []);
  };
  const change = (code: UiLanguage | null, remove: readonly KeptHelpAudio[]) => {
    setAsking(null);
    setChanging(true);
    // Let the sheet say so before the app restarts, and keep each tap the screens already show (LAN-458).
    setTimeout(() => void restartIn(code, remove), 50);
  };
  /** A recording begun during the wait stops the change, or the restart cuts it off (LAN-729): the language is picked again later. */
  const restartIn = async (code: UiLanguage | null, remove: readonly KeptHelpAudio[]) => {
    await waitForSaves();
    if (!isRecording()) await removeHelpAudio(remove.map((k) => k.language));
    // Removing takes a moment too: nothing may come between this look and the restart.
    if (isRecording()) setChanging(false);
    else chooseLanguage(code);
  };
  const follow = Platform.OS === 'web' ? t('uiLanguage.browserLanguage') : t('uiLanguage.phoneLanguage');
  if (asking) {
    const size = formatBytes(asking.old.reduce((sum, k) => sum + k.bytes, 0));
    return (
      <Sheet visible={props.visible} title={t('uiLanguage.oldAudio.ask')} onBack={() => setAsking(null)}
        onClose={() => { setAsking(null); props.onClose(); }}
        footer={(
          <>
            <PrimaryBtn label={t('offline.space.confirm', { size })} icon="trash" tone="red" help={t('uiLanguage.oldAudio.remove')} onPress={() => change(asking.code, asking.old)} />
            <GhostBtn label={t('uiLanguage.oldAudio.keep')} help={t('uiLanguage.oldAudio.keepHelp')} onPress={() => change(asking.code, [])} />
          </>
        )}>
        {asking.old.map((k) => (
          <Text key={k.language} style={txt.h3}>{`${languageInfo(k.language as UiLanguage).name} · ${formatBytes(k.bytes)}`}</Text>
        ))}
        <Text style={txt.body}>{t('uiLanguage.oldAudio.note')}</Text>
      </Sheet>
    );
  }
  return (
    <Sheet visible={props.visible} title={t('uiLanguage.title')} sub={t('uiLanguage.help')} onClose={props.onClose}>
      {changing ? <Text style={txt.body} accessibilityRole="alert">{t('uiLanguage.restarting')}</Text> : (
        <View style={styles.list}>
          <Row label={follow} sub={t('uiLanguage.phoneLanguageSub', { language: languageInfo(phone ?? 'en').name })}
            role="radio" selected={!chosen} onPress={() => pick(null)}
            right={!chosen ? <Ico name="check" size={22} color={C.primary} /> : <View style={styles.noMark} />} />
          {/* help-each: each row picks a different language */}
          {UI_LANGUAGES.map((l, i) => (
            <Row key={l.code} label={l.name} sub={l.code === currentLanguage() ? undefined : nameHere(l.code)}
              role="radio" selected={chosen === l.code} onPress={() => pick(l.code)}
              {...(l.approved ? {} : { badge: t('uiLanguage.draftBadge'), badgeTone: 'amber' as const })}
              right={chosen === l.code ? <Ico name="check" size={22} color={C.primary} /> : <View style={styles.noMark} />}
              last={i === UI_LANGUAGES.length - 1} />
          ))}
        </View>
      )}
      {UI_LANGUAGES.some((l) => !l.approved) ? <Text style={txt.xs}>{t('uiLanguage.draftNote')}</Text> : null}
    </Sheet>
  );
}

/** Me's row: the language showing, by its own name. */
export function LanguageRow(props: { last?: boolean }) {
  const [open, setOpen] = useState(false);
  const info = languageInfo(currentLanguage());
  return (
    <>
      <Row icon="globe" label={t('uiLanguage.row')} sub={info.approved ? info.name : t('uiLanguage.draftSub', { language: info.name })}
        onPress={() => setOpen(true)} {...(props.last ? { last: true } : {})} />
      <LanguageSheet visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

/** A small globe and the language's name, for screens before sign-in. */
export function LanguageChip() {
  const [open, setOpen] = useState(false);
  const info = languageInfo(currentLanguage());
  const spot = useHelpSpot(info.name, t('uiLanguage.help'), () => setOpen(true));
  return (
    <>
      <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={t('uiLanguage.chipLabel', { language: info.name })}
        style={({ pressed }) => [styles.chip, pressed && { opacity: 0.7 }]}>
        <Ico name="globe" size={18} color={C.primary} />
        <Text style={styles.chipText}>{info.name}</Text>
        <Ico name="down" size={16} color={C.muted} />
        <HelpBadge spot={spot} />
      </Pressable>
      <LanguageSheet visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  list: { backgroundColor: C.card, borderRadius: radius.lg, overflow: 'hidden', borderWidth: 1, borderColor: C.border },
  chip: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: target.min, paddingHorizontal: space.md, borderRadius: radius.full },
  chipText: { fontSize: 15, fontWeight: '700', color: C.primary },
  // A choice, not a way somewhere: no chevron, the same width as the check.
  noMark: { width: 22 }
});
