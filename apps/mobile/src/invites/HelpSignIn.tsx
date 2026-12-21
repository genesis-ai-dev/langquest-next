import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Text } from '../ui/text';
import QRCode from 'react-native-qrcode-svg';
import { t } from '../i18n';
import { canHelpSignIn, helpSignInName, issueSignInCode } from './invites';
import { APP_URL } from '../web/appUrl';
import { signInUri } from './inviteCode';
import { Banner, Card, Group, Ico, PrimaryBtn, Row, Sheet, Toggle } from '../ui/kit';
import { firstName } from '../ui/people';
import { txt } from '../ui/textStyles';
import { noteExpected } from '../diagnostics/report';
import { signInFailure } from '../org/model';
import { C, space } from '../ui/theme';

/**
 * Help a member without email back in on a new phone (flow F, decisions.md
 * 59): anyone who may invite them where they are shows a one-time code, and
 * they scan it from Sign In and are in, with nothing to type. "Their old
 * phone is lost" makes the code sign that phone out. Shown only when the
 * server says this session may help this person, at the top of their page so
 * a new invite (a second account) is not the first thing a helper reaches for.
 * It is a row that opens a sheet (UI audit, finding 99): Save stays the page's
 * one filled button, and no live code shows from one stray tap. The row also says their sign-in
 * name, which they sign in with when they have set a password (a backup's, or Edit Profile's) and
 * may never have been shown (decisions.md 59, amended 2026-12-18).
 */
const HELP_ROW = { flexDirection: 'row', alignItems: 'center', gap: space.md } as const;

export function HelpSignIn(props: { memberId: string; who: string }) {
  const [may, setMay] = useState(false);
  const [signIn, setSignIn] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [lost, setLost] = useState(false);
  const [key, setKey] = useState<{ code: string; signInName: string; lost: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void canHelpSignIn(props.memberId).then((ok) => { if (active) setMay(ok); });
    void helpSignInName(props.memberId).then((name) => { if (active) setSignIn(name); });
    return () => { active = false; };
  }, [props.memberId]);
  if (!may) return null;
  const first = firstName(props.who) || props.who;
  async function make() {
    setBusy(true);
    setError('');
    try { setKey({ ...(await issueSignInCode(props.memberId, lost)), lost }); setOpen(false); }
    catch (e) { noteExpected('sign-in code', e); setError(signInFailure(e)); }
    finally { setBusy(false); }
  }
  return (
    <>
      {key ? (
        <Card style={{ alignItems: 'center' }}>
          <QRCode value={signInUri(key.code, APP_URL)} size={200} backgroundColor={C.white} color={C.dark} />
          <Text style={txt.h3}>{t('org.signIn.codeFor', { name: props.who })}</Text>
          <Text style={[txt.smMuted, { textAlign: 'center' }]}>
            {key.lost ? t('org.signIn.howToLost', { name: first }) : t('org.signIn.howTo', { name: first })}
          </Text>
          <Text style={[txt.xs, { textAlign: 'center' }]}>{t('org.signIn.willSee', { name: first })}</Text>
        </Card>
      ) : (
        <Group>
          <Row icon="qr" label={t('org.signIn.row', { name: first })} sub={signIn ? t('org.signIn.name', { name: signIn }) : undefined}
            help={t('org.signIn.rowHelp')} onPress={() => setOpen(true)} last />
        </Group>
      )}
      <Sheet visible={open} title={t('org.signIn.row', { name: first })} onClose={() => setOpen(false)}
        problem={error ? <Banner icon="flag" tone="amber" title={t('org.noCode')} body={error} /> : undefined}
        footer={<PrimaryBtn label={t('org.signIn.help')} icon="qr" busy={busy} disabled={busy} help={t('org.signIn.showCodeHelp')} onPress={() => void make()} />}>
        <View style={HELP_ROW}>
          <Ico name="lock" size={22} color={C.primary} />
          <Text style={[txt.body, { flex: 1 }]}>{t('org.signIn.noEmail', { name: first })}</Text>
        </View>
        <View style={HELP_ROW}>
          <Text style={[txt.sm, { flex: 1 }]}>{t('org.signIn.lostSignOut')}</Text>
          <Toggle on={lost} onToggle={() => setLost(!lost)} label={t('org.signIn.lost')} help={lost ? t('org.signIn.lostOnHelp') : t('org.signIn.lostOffHelp')} />
        </View>
      </Sheet>
    </>
  );
}
