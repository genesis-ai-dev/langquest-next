// The organization's content templates (TPL-1): its own, what others share, and what each language uses
// (screens/content.tsx TemplatesHome).
import { OrgLine } from '../verified/VerifiedSeal';
import { languageLabel } from '../reference/languages';
import type { LibraryItemView, TemplateDoc } from '@langquest-next/core';
import { sharedTemplateShown } from '../breakup/model';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import { choiceLine, choiceName, docLevels, libraryChoices, STARTER_TEMPLATE, templateLine } from './contentTemplatesModel';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { Card, Disclosure, GhostBtn, Group, Header, Ico, Row, Screen, SectionLabel, SmallBtn, Sheet, ShowMore, Toggle } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { useOpenDetail } from '../ui/useLayout';
import { HelpRow } from '../helpMode/helpBadge';
import { sourceLine, sourceOrg, type SharedItem } from '../library/model';
import { useLibrary, useLibraryDocs, useLibraryUpdates, useSharedItems } from '../library/useLibrary';
import { useLabels } from '../library/useLabels';
import { itemName } from '../library/labelsModel';
import { C, space, tile, TINT } from '../ui/theme';
import { useRunner, type Lib } from './useRunner';
import { isOpenLanguage, joinNames, orgNameOf, pendingUpdate, splitArchived, usersOf } from './model';
import { MoveItem, MoveSheet } from '../moves/MoveItem';
import { MoveOffers } from '../moves/MoveOffers';
import { useLibraryMoves } from '../moves/useLibraryMoves';
import { LevelsLine, LoadingLine, SharedOffline } from './templateParts';

/** A template's line with the language its names are in, when it says (decision 84). */
const withLanguage = (line: string, doc: TemplateDoc | null | undefined) => [line, doc?.language ? languageLabel(doc.language) : null].filter(Boolean).join(' · ');

/** The organization: its templates, what others share, and what each language uses (TPL-1). */
export function TemplateLibraryView({ ctx }: { ctx: Ctx }) {
  const state = ctx.language.state;
  const lib = useLibrary(ctx);
  const library = ctx.org.state?.library;
  // The organization's library is written at organization scope (library/model.ts `mayWriteLibrary`).
  const canManage = lib.canWrite('template');
  const all = lib.items('template');
  const { active, archived } = splitArchived(all);
  const shared = useSharedItems('template', lib.orgId);
  // LangQuest's ways once each (English numbering here), not its older templates or the same ways in every numbering (decision 107).
  const labels = useLabels();
  const others = useMemo(() => libraryChoices(library ?? {}, [], shared.rows.filter((r) => sharedTemplateShown(r, 'eng')), STARTER_TEMPLATE.name, labels), [library, shared.rows, labels]);
  const { updates } = useLibraryUpdates(lib.orgId);
  const [limit, setLimit] = useState(8);
  const [sharedLimit, setSharedLimit] = useState(5);
  const [languageLimit, setLanguageLimit] = useState(8);
  const [options, setOptions] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const moves = useLibraryMoves(ctx, canManage);
  const [browsing, setBrowsing] = useState<SharedItem | null>(null);
  const beside = useOpenDetail();
  const docs = useLibraryDocs(lib.orgId, [...all.map((i) => i.current), ...others.slice(0, sharedLimit).map((c) => c.hash)]);
  const archivedOpen = ctx.details('templates:archived');
  const languages = ctx.languages;
  const scopeName = orgNameOf(ctx.org.state);
  const optionsItem = options ? lib.item(options) : null;
  const movingItem = moving ? lib.item(moving) : null;

  const itemCard = (it: LibraryItemView) => {
    const doc = docs.get<TemplateDoc>(it.current);
    const users = usersOf(state, ctx.org.state, ctx.language.languageId, it.itemId);
    const update = it.source === 'subscription' ? pendingUpdate(it, updates) : undefined;
    return (
      <HelpRow key={it.itemId} of="content.template">
        <Card current={beside?.screen === 'template_editor' && beside.params['itemId'] === it.itemId}>
          <View style={styles.head}>
            <View style={styles.tile}><Ico name={doc?.structure === 'outline' ? 'folder' : 'book'} size={22} color={C.primary} /></View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={txt.h3}>{itemName(labels, it)}</Text>
              <OrgLine text={withLanguage(sourceLine(it), doc)} orgName={sourceOrg(it)?.name} orgId={sourceOrg(it)?.id} style={[txt.sm, { fontWeight: '600', color: C.primary }]} />
              {it.description ? <Text style={[txt.smMuted, { marginTop: 2 }]}>{it.description}</Text> : null}
            </View>
          </View>
          {doc ? <LevelsLine levels={docLevels(doc)} explain /> : <LoadingLine />}
          <Text style={[txt.sm, { fontWeight: '600', color: users.length ? C.primary : C.muted }]}>
            {users.length ? t('content.library.usedBy', { names: joinNames(users) }) : t('content.library.notUsedHere')}
          </Text>
          {update ? <Text style={[txt.sm, { color: TINT.amberText }]}>{t('content.newerVersion', { org: it.subscription!.sourceOrgName })}</Text> : null}
          <View style={styles.cardActions}>
            {canManage ? <SmallBtn label={t('content.library.options')} icon="settings" onPress={() => setOptions(it.itemId)}
              help={it.subscription ? t('content.library.optionsFollowedHelp') : t('content.library.optionsHelp')} /> : null}
            <View style={{ flex: 1 }} />
            <SmallBtn label={canManage && it.source !== 'subscription' ? t('common.edit') : t('content.library.view')} icon="right" onPress={() => ctx.go('template_editor', { itemId: it.itemId })}
              help={canManage && it.source !== 'subscription' ? t('content.library.editHelp') : t('content.library.viewHelp')} />
          </View>
        </Card>
      </HelpRow>
    );
  };

  return (
    <Screen header={<Header title={t('content.library.title')} sub={scopeName} onBack={ctx.back}
      action={canManage ? <SmallBtn label={t('content.library.addTemplate')} icon="plus" tone="primary" onPress={() => ctx.go('template_editor', { new: '1' })}
        help={t('content.library.addTemplateHelp')} /> : undefined} />}>
      <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{t('content.library.intro')}</Text>
      <MoveOffers ctx={ctx} kinds={['template', 'versification']} canManage={canManage} />

      <SectionLabel label={t('content.sections.yourOrganization')} />
      {active.length === 0 ? (
        <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>
          {canManage ? t('content.library.emptyManage') : t('content.library.empty')}
        </Text>
      ) : active.slice(0, limit).map(itemCard)}
      <ShowMore remaining={active.length - limit} step={8} onMore={() => setLimit((l) => l + 8)} />
      {archived.length > 0 ? (
        <Disclosure icon="history" title={t('content.library.archived')} summary={t('content.library.archivedSummary', { count: archived.length })}
          open={archivedOpen.open} onToggle={archivedOpen.onToggle} {...(archivedOpen.open ? {} : { help: t('content.library.archivedHelp') })}>
          {archived.map((it, i) => (
            <HelpRow key={it.itemId} of="content.archivedTemplate">
              <Row icon="template" iconColor={C.muted} iconBg={C.bg} label={itemName(labels, it)} sub={sourceLine(it)} muted
                help={canManage ? t('content.library.archivedRowHelp') : t('content.library.viewHelp')}
                onPress={canManage ? () => setOptions(it.itemId) : () => ctx.go('template_editor', { itemId: it.itemId })} last={i === archived.length - 1} />
            </HelpRow>
          ))}
        </Disclosure>
      ) : null}

      <SectionLabel label={t('content.sections.fromOthers')} />
      <SharedOffline error={shared.error} empty={shared.rows.length === 0} />
      {shared.loaded && others.length === 0 && !shared.error ? (
        <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{t('content.library.nothingShared')}</Text>
      ) : null}
      {others.slice(0, sharedLimit).map((c) => {
        if (c.source !== 'shared') return null;
        const doc = docs.get<TemplateDoc>(c.hash);
        return (
          <HelpRow key={c.key} of="content.sharedTemplate">
            <Card onPress={() => setBrowsing(c.shared)} accessibilityLabel={t('content.library.sharedLabel', { name: choiceName(c), org: c.shared.org_name })}
              help={canManage ? t('content.library.sharedHelp') : t('content.library.sharedViewHelp')}>
              <View style={styles.head}>
                <View style={styles.tile}><Ico name={doc?.structure === 'outline' ? 'folder' : 'book'} size={22} color={C.primary} /></View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={txt.h3}>{choiceName(c)}</Text>
                  <OrgLine text={withLanguage(choiceLine(c, sourceLine), doc)} orgName={c.shared.org_name} orgId={c.shared.org_id} style={[txt.sm, { color: C.muted }]} />
                  {c.shared.description ? <Text style={[txt.smMuted, { marginTop: 2 }]}>{c.shared.description}</Text> : null}
                </View>
                <Ico name="right" size={22} color={C.muted} />
              </View>
              {doc ? <LevelsLine levels={docLevels(doc)} /> : null}
            </Card>
          </HelpRow>
        );
      })}
      <ShowMore remaining={others.length - sharedLimit} step={5} onMore={() => setSharedLimit((l) => l + 5)} />

      <SectionLabel label={t('content.library.byLanguage')} />
      {languages.length === 0 ? (
        <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{t('content.library.noLanguages')}</Text>
      ) : (
        <>
          <Group>
            {languages.slice(0, languageLimit).map((l, i, shown) => (
              <HelpRow key={l.languageId} of="content.language">
                <Row icon="globe" iconColor={C.muted} iconBg={C.bg} label={l.name}
                  sub={state && isOpenLanguage(ctx.language.languageId, l.languageId) ? templateLine(state, lib.item) : t('content.library.openToSee')} help={t('content.library.languageHelp')}
                  onPress={() => ctx.go('templates_home', { level: 'language', languageId: l.languageId })} last={i === shown.length - 1} />
              </HelpRow>
            ))}
          </Group>
          <ShowMore remaining={languages.length - languageLimit} step={8} onMore={() => setLanguageLimit((l) => l + 8)} />
        </>
      )}

      {optionsItem ? (
        <ItemOptions ctx={ctx} lib={lib} item={optionsItem} update={updates[optionsItem.itemId]} onClose={() => setOptions(null)}
          onMove={() => { setOptions(null); setMoving(optionsItem.itemId); }} />
      ) : null}
      {movingItem ? <MoveSheet visible ctx={ctx} it={movingItem} moves={moves} onClose={() => setMoving(null)} /> : null}
      {browsing ? <SharedTemplateSheet ctx={ctx} lib={lib} shared={browsing} canManage={canManage} onClose={() => setBrowsing(null)} /> : null}
    </Screen>
  );
}

/**
 * What an admin can do with one of the organization's templates: share it
 * (and let others follow it), archive it, or, for one it follows, how it
 * takes updates, take one, stop following, or copy it to change it.
 */
function ItemOptions(props: { ctx: Ctx; lib: Lib; item: LibraryItemView; update?: string; onClose: () => void; onMove: () => void }) {
  const { ctx, lib, item: it, onClose } = props;
  const { busy, run } = useRunner(ctx);
  const sub = it.subscription;

  const setSharing = (shared: boolean, subscribable: boolean, message: string) => run('template sharing', async () => { // i18n-ignore: log label
    await lib.setSharing(it, shared, subscribable);
    ctx.toast(message);
  });

  if (sub) {
    return (
      <Sheet visible title={it.name} sub={sourceLine(it)} onClose={onClose}>
        {sub.active ? (
          <Group>
            <Row label={t('content.options.autoUpdate')} sub={t('content.options.autoUpdateSub', { org: sub.sourceOrgName })} last
              right={<Toggle on={sub.autoUpdate} disabled={busy} label={t('content.options.autoUpdate')} help={t('content.options.autoUpdateSub', { org: sub.sourceOrgName })}
                onToggle={() => void run('template updates', async () => { // i18n-ignore: log label
                  const auto = !sub.autoUpdate;
                  await lib.follow(it.itemId, { autoUpdate: auto });
                  ctx.toast(auto ? t('content.options.autoOn', { name: it.name }) : t('content.options.autoOff', { name: it.name }));
                })} />} />
          </Group>
        ) : null}
        {props.update ? (
          <GhostBtn label={t('content.options.takeUpdate')} icon="download" disabled={busy} help={t('content.options.takeUpdateHelp')} onPress={() => void run('take template update', async () => { // i18n-ignore: log label
            await lib.takeUpdate(it, props.update!);
            onClose();
            ctx.toast(t('content.options.updated', { name: it.name }));
          })} />
        ) : null}
        {sub.active ? (
          <GhostBtn label={t('content.options.stopFollowing')} icon="close" disabled={busy} help={t('content.options.stopFollowingHelp')} onPress={() => void run('stop following template', async () => { // i18n-ignore: log label
            await lib.follow(it.itemId, { active: false });
            onClose();
            ctx.toast(t('content.options.stoppedFollowing', { name: it.name }));
          })} />
        ) : (
          // The way back from Stop following stays here, as in the library's settings (decision 134).
          <GhostBtn label={t('config.library.followAgain')} disabled={busy} help={t('config.library.followAgainHelp')} onPress={() => void run('follow template again', async () => { // i18n-ignore: log label
            await lib.follow(it.itemId, { active: true });
            onClose();
            ctx.toast(t('config.library.followingAgain', { org: sub.sourceOrgName }));
          })} />
        )}
        <GhostBtn label={t('content.options.copyToChange')} icon="edit" disabled={busy} help={t('content.options.copyToChangeHelp')} onPress={() => void run('copy template', async () => { // i18n-ignore: log label
          await lib.copyFollowed(it);
          onClose();
          ctx.toast(t('content.copied', { name: it.name }));
        })} />
      </Sheet>
    );
  }

  return (
    <Sheet visible title={it.name} sub={sourceLine(it)} onClose={onClose}>
      <Group>
        <Row label={t('content.options.share')} sub={t('content.options.shareSub')} last={!it.shared}
          right={<Toggle on={it.shared} disabled={busy} label={t('content.options.share')} help={t('content.options.shareSub')}
            onToggle={() => void setSharing(!it.shared, it.subscribable, it.shared ? t('content.options.unshared', { name: it.name }) : t('content.options.shared', { name: it.name }))} />} />
        {it.shared ? (
          <Row label={t('content.options.letFollow')} sub={t('content.options.letFollowSub')} last
            right={<Toggle on={it.subscribable} disabled={busy} label={t('content.options.letFollow')} help={t('content.options.letFollowSub')}
              onToggle={() => void setSharing(true, !it.subscribable, it.subscribable ? t('content.options.followOff') : t('content.options.followOn'))} />} />
        ) : null}
      </Group>
      <GhostBtn label={it.archived ? t('content.options.unarchive') : t('content.options.archive')} icon="history" disabled={busy}
        help={it.archived ? t('content.options.unarchiveHelp') : t('content.options.archiveHelp')} onPress={() => void run('archive template', async () => { // i18n-ignore: log label
        const archived = !it.archived;
        await lib.archive(it, archived);
        onClose();
        ctx.toast(archived ? t('content.options.archivedToast', { name: it.name }) : t('content.options.unarchivedToast', { name: it.name }));
      })} />
      <MoveItem ctx={ctx} it={it} canManage onMove={props.onMove} />
    </Sheet>
  );
}

/** Another organization's template: follow it (automatic updates or not), or copy it to make it ours. */
function SharedTemplateSheet(props: { ctx: Ctx; lib: Lib; shared: SharedItem; canManage: boolean; onClose: () => void }) {
  const { ctx, lib, shared: s, onClose } = props;
  const { busy, run } = useRunner(ctx);
  const [following, setFollowing] = useState(false);
  const follow = (auto: boolean) => run('follow template', async () => { // i18n-ignore: log label
    await lib.subscribe(s, auto);
    onClose();
    ctx.toast(t('content.shared.followingToast', { name: s.name, org: s.org_name }));
  });
  return (
    <Sheet visible title={s.name} sub={t('content.fromOrgVersions', { org: s.org_name, count: s.version_count })} onClose={onClose}>
      {s.description ? <Text style={txt.body}>{s.description}</Text> : null}
      {!props.canManage ? (
        <Text style={txt.smMuted}>{t('content.shared.whoever')}</Text>
      ) : following ? (
        <Group>
          <Row icon="download" label={t('content.options.autoUpdate')} sub={t('content.shared.autoSub')} onPress={busy ? undefined : () => void follow(true)} />
          <Row icon="notif" label={t('content.shared.takeMyself')} sub={t('content.shared.takeMyselfSub')} onPress={busy ? undefined : () => void follow(false)} last />
        </Group>
      ) : (
        <Group>
          {s.subscribable ? (
            <Row icon="history" label={t('content.shared.follow')} sub={t('content.shared.followSub', { org: s.org_name })} onPress={() => setFollowing(true)} />
          ) : null}
          <Row icon="edit" label={t('content.shared.copy')} sub={t('content.shared.copySub')} last onPress={busy ? undefined : () => void run('copy template', async () => { // i18n-ignore: log label
            await lib.copy(s);
            onClose();
            ctx.toast(t('content.copied', { name: s.name }));
          })} />
        </Group>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  tile: { width: tile.sm, height: tile.sm, borderRadius: 14, backgroundColor: C.light, alignItems: 'center', justifyContent: 'center' },
  cardActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm }
});
