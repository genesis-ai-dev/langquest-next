// A piece of reference material's copyright and licence (LAN-2,
// docs/decisions/2026-12-15-one-licence-name-and-short-credit-per-source.md):
// the licence by its one name, what it lets the team do in plain words, a
// link to the licence, who owns it, where it came from, and the full notice
// as the publisher wrote it. A list shows the licence's name alone
// (`LicenceLink`), the Record screen a © beside the Bible's name
// (`CopyrightButton`); a tap opens this sheet. Add a Bible shows it in its
// own sheet (`LicenceDetails`).
import type { SourceCredit } from '@langquest-next/core';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import { t } from '../i18n';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge } from '../helpMode/helpBadge';
import { LinkBtn, Sheet } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { C, radius, space, target } from '../ui/theme';
import { openContentLink } from '../ui/share';
import { licenceName, licenceUrl, licenceWords, ownersText } from './licence';

/** The licence, what it lets the team do, who owns it and the full notice: the sheet's body, and Add a Bible's. */
export function LicenceDetails(props: { credit: SourceCredit }) {
  const { credit } = props;
  const [full, setFull] = useState(false);
  const l = credit.licence;
  const words = l ? licenceWords(l) : null;
  const url = l ? licenceUrl(l) : null;
  const owners = ownersText(credit);
  const notice = [credit.notice.text, credit.notice.audio].filter(Boolean);
  return (
    <View style={{ gap: space.xs }}>
      {l && words ? (
        <View style={styles.licence}>
          <Text style={[txt.body, { fontWeight: '700' }]}>{licenceName(l)}</Text>
          <Text style={[txt.sm, { fontWeight: '700' }]}>{words.short}</Text>
          <Text style={txt.sm}>{words.means}</Text>
          {url ? <LinkBtn label={l.kind === 'bible-brain' ? t('sources.reader.terms') : t('sources.licence.read')} style={{ alignSelf: 'flex-start' }}
            help={t('sources.licence.readHelp')} onPress={() => openContentLink(url)} /> : null}
        </View>
      ) : null}
      {owners ? <Text style={txt.sm}>{owners}</Text> : null}
      {credit.from ? <LinkBtn label={credit.from.label} style={{ alignSelf: 'flex-start' }} help={t('sources.licence.fromHelp')}
        onPress={() => openContentLink(credit.from!.url)} /> : null}
      {notice.length && notice.join('\n') !== owners ? (
        <>
          <LinkBtn label={full ? t('sources.licence.hideNotice') : t('sources.licence.fullNotice')} expanded={full} style={{ alignSelf: 'flex-start' }}
            help={t('sources.licence.fullNoticeHelp')} onPress={() => setFull(!full)} />
          {full ? (
            <View style={{ gap: space.sm }}>
              {credit.notice.text && credit.notice.audio ? (
                <>
                  <Text style={txt.xs}>{t('sources.licence.textOwner', { owner: credit.notice.text })}</Text>
                  <Text style={txt.xs}>{t('sources.licence.audioOwner', { owner: credit.notice.audio })}</Text>
                </>
              ) : <Text style={txt.xs}>{notice[0]}</Text>}
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

/** The details in a sheet of their own, over a list or the Record screen. */
export function LicenceSheet(props: { visible: boolean; name: string; credit: SourceCredit; onClose: () => void }) {
  return (
    <Sheet visible={props.visible} title={props.name} sub={t('sources.licence.title')} onClose={props.onClose}>
      <LicenceDetails credit={props.credit} />
    </Sheet>
  );
}

/** In a list, under an item's name: its licence's name alone ("CC BY-SA 4.0"); a tap opens the details. Nothing when no licence is known. */
export function LicenceLink(props: { name: string; credit: SourceCredit | null }) {
  const [open, setOpen] = useState(false);
  const l = props.credit?.licence;
  const label = l ? licenceName(l) : '';
  const spot = useHelpSpot(label, t('sources.licence.openHelp'), () => setOpen(true));
  if (!props.credit || !l) return null;
  return (
    <>
      <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={t('sources.licence.openLabel', { name: props.name, licence: label })}
        hitSlop={8} style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
        <Text style={[txt.sm, styles.linkText]} numberOfLines={1}>{label}</Text>
        <HelpBadge spot={spot} />
      </Pressable>
      <LicenceSheet visible={open} name={props.name} credit={props.credit} onClose={() => setOpen(false)} />
    </>
  );
}

/** Beside the Bible's name on the Record screen: a small © that opens the details, so the credit takes no line of its own there. */
export function CopyrightButton(props: { name: string; credit: SourceCredit | null }) {
  const [open, setOpen] = useState(false);
  const spot = useHelpSpot(t('sources.licence.title'), t('sources.licence.openHelp'), () => setOpen(true));
  if (!props.credit || (!props.credit.licence && !ownersText(props.credit))) return null;
  return (
    <>
      <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={t('sources.licence.openLabel', { name: props.name, licence: t('sources.licence.title') })}
        hitSlop={8} style={({ pressed }) => [styles.copyright, pressed && styles.pressed]}>
        {/* i18n-ignore: the copyright sign, the same in every language */}
        <Text style={[txt.sm, { fontWeight: '700', color: C.muted }]}>©</Text>
        <HelpBadge spot={spot} />
      </Pressable>
      <LicenceSheet visible={open} name={props.name} credit={props.credit} onClose={() => setOpen(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  licence: { gap: 4, padding: space.md, borderRadius: radius.md, backgroundColor: C.light },
  // 32 pt drawn, 48 pt with its slop: a list row stays its height.
  link: { alignSelf: 'flex-start', minHeight: target.min - 16, justifyContent: 'center', flexDirection: 'row', alignItems: 'center' },
  linkText: { color: C.primary, fontWeight: '700', textDecorationLine: 'underline' },
  copyright: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 }
});

/**
 * At the end of a sheet of notes, pictures, words or a guide: who it is
 * from, then its licence by its one name, which opens the details in place
 * (a sheet does not open over a sheet).
 */
export function LicenceLine(props: { credit: SourceCredit | null; fallback?: string }) {
  const [open, setOpen] = useState(false);
  const c = props.credit;
  if (!c) return props.fallback ? <Text style={txt.xs}>{props.fallback}</Text> : null;
  const owners = ownersText(c);
  return (
    <View style={{ gap: 2 }}>
      {owners ? <Text style={txt.xs}>{owners}</Text> : null}
      {c.licence ? <LinkBtn label={licenceName(c.licence)} expanded={open} style={{ alignSelf: 'flex-start' }} help={t('sources.licence.openHelp')}
        accessibilityLabel={t('sources.licence.openLabel', { name: owners || t('sources.licence.title'), licence: licenceName(c.licence) })} onPress={() => setOpen(!open)} /> : null}
      {open ? <LicenceDetails credit={c} /> : null}
    </View>
  );
}
