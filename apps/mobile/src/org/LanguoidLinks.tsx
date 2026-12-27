// A language's link to the language list (docs/languoids.md), on its page and, unseen, on the organization's.
import { useMemo, useState } from 'react';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { Banner, Group, PrimaryBtn, Row, SearchField, Sheet, IconTile } from '../ui/kit';
import { useFreshStart } from '../ui/useFreshStart';
import { failureMessage } from '../diagnostics/report';
import { LanguoidPicker } from './languoidPicker';
import { useLanguoidName, useLanguoidSearch } from './useLanguoids';
import { useLanguoidStates, useRelinkLanguoids } from './useLanguoidStates';
import { mayBePending } from './languoidRequestModel';
import type { LanguoidHit } from './languoidModel';
import { joinAnd } from '../i18n/format';
import { linkLanguageCode } from './orgCommands';
import { teamLanguages, languageLabel } from '../reference/languages';

/**
 * Which language in the world it is: its link to the language list
 * (docs/languoids.md). One added offline, or not found there, is unlinked
 * until someone who may rename it links it here (v1.LanguageCodeSet); the
 * link also gives it the list's code. Its name stays its own.
 */
function LanguoidLinkSheet(props: { ctx: Ctx; visible: boolean; onClose: () => void; languageId: string; name: string; linked: boolean }) {
  const { ctx, visible } = props;
  const [query, setQuery] = useState(props.name);
  const [picked, setPicked] = useState<LanguoidHit | null>(null);
  const search = useLanguoidSearch(query, visible && !picked);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useFreshStart(visible, () => { setQuery(props.name); setPicked(null); setError(''); });
  async function link() {
    if (!picked) return;
    setBusy(true);
    setError('');
    try {
      await linkLanguageCode(ctx.org, props.languageId, picked);
      props.onClose();
      ctx.toast(t('org.link.done', { name: props.name, linked: picked.name }));
    } catch (e) {
      setError(failureMessage('link language', e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet visible={visible} title={props.linked ? t('org.link.titleAgain', { name: props.name }) : t('org.link.title', { name: props.name })} onClose={props.onClose}
      sub={t('org.link.sub', { name: props.name })}
        problem={error ? <Banner icon="flag" tone="amber" title={t('org.link.failed')} body={error} /> : undefined}
      footer={<PrimaryBtn help={t('help.stock.linkIt')} label={t('org.link.linkIt')} icon="check" busy={busy} disabled={!picked} onPress={() => void link()} />}>
      <SearchField value={query} onChangeText={(q) => { setQuery(q); setPicked(null); }} placeholder={t('org.link.searchPlaceholder')} />
      <LanguoidPicker search={search} picked={picked} onPick={setPicked}
        unlisted={t('org.link.unlisted')} unreachable={t('org.link.unreachable')} />
    </Sheet>
  );
}

/**
 * A language's languages, behind one row: the one they translate into (its
 * link to the language list) and the ones they understand, which their
 * Bibles and guides are in (decision 130). Each opens where it is changed.
 */
export function LanguagesRow(props: { ctx: Ctx; languageId: string; name: string; code: string; languoidId: string | null; may: boolean; last?: boolean }) {
  const { ctx, languageId } = props;
  const [open, setOpen] = useState<'menu' | 'link' | null>(null);
  const linked = !!props.languoidId;
  const linkedName = useLanguoidName(props.languoidId);
  // Linked to a language someone asked LangQuest to add, not checked yet (docs/languoids.md): marked pending.
  const asks = useMemo(() => (props.languoidId && mayBePending(props.code) ? [props.languoidId] : []), [props.languoidId, props.code]);
  const states = useLanguoidStates(asks);
  const pending = props.languoidId && states.get(props.languoidId)?.state === 'pending' ? { badge: t('languoid.pending'), badgeTone: 'amber' as const } : {};
  const understood = joinAnd(teamLanguages(ctx.org.state, ctx.language.state, languageId).map(languageLabel));
  const target = !linked ? t('org.link.notLinked')
    : linkedName ? t('org.link.linkedTo', { name: linkedName, code: props.code.toUpperCase() }) : t('org.link.linked', { code: props.code.toUpperCase() });
  const unlinked = !linked && props.may ? { badge: t('org.link.linkIt'), badgeTone: 'amber' as const } : {};
  return (
    <>
      <Row leading={<IconTile icon="globe" />} label={t('org.languages.row')} sub={t('org.languages.rowSub', { target: linkedName ?? props.name, understood })} last={props.last}
        help={t('org.languages.rowHelp')} {...unlinked} onPress={() => setOpen('menu')} />
      <Sheet visible={open === 'menu'} title={t('org.languages.row')} sub={props.name} onClose={() => setOpen(null)}>
        <Group>
          <Row icon="globe" label={t('org.languages.target')} sub={target} {...unlinked} {...pending}
            help={linked ? t('org.link.rowHelp') : t('org.link.rowLinkHelp')} {...(props.may ? { onPress: () => setOpen('link') } : {})} />
          <Row icon="book" label={t('org.languages.understood')} sub={understood} help={t('org.languages.understoodHelp')} last
            onPress={() => { setOpen(null); ctx.go('get_ready', { languageId, step: '2', only: '1', page: 'language' }); }} />
        </Group>
      </Sheet>
      <LanguoidLinkSheet ctx={ctx} visible={open === 'link'} onClose={() => setOpen(null)} languageId={languageId} name={props.name} linked={linked} />
      <RelinkLanguoids ctx={ctx} />
    </>
  );
}

/**
 * Links each language linked to one LangQuest merged into another to that
 * one, and unlinks each linked to one LangQuest declined, for whoever may
 * link it (docs/languoids.md); draws nothing.
 */
export function RelinkLanguoids(props: { ctx: Ctx }) {
  useRelinkLanguoids(props.ctx.org, props.ctx.session.actorId, props.ctx.toast);
  return null;
}
