// An outline language's map put in order (LAN-239): its folders and lessons in
// one scroll, as the template editor shows them, each tapped to rename it,
// move it up or down or into another folder, or remove it. Nothing changes
// until Save, which writes one new version for this language only
// (useMapTemplateEdit.ts); what was removed is asked about first, and what was
// recorded for it is kept (`v1.UnitHidden`).
import { canonicalJson, type LanguageState, type OutlineNode } from '@langquest-next/core';
import { useState } from 'react';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { ConfirmDelete } from '../ui/ConfirmDelete';
import { Banner, EmptyState, GhostBtn, Group, Header, PrimaryBtn, Row, Screen, SectionLabel } from '../ui/kit';
import { useHardwareBack } from '../ui/useHardwareBack';
import { HelpRow } from '../helpMode/helpBadge';
import { findNode, moveNode, removeNode, renameNode, siblingsOf } from '../templates/contentTemplatesModel';
import { NodeSheet, OutlineScroll } from '../templates/OutlineScroll';
import { movedInto, moveTargets, removedNodes, shownOutline } from './outlineEditModel';
import { useMapTemplateEdit } from './useMapTemplateEdit';

/** How many of the removed the question names. */
const NAMED = 8;

export function ArrangeOutline(props: { ctx: Ctx; state: LanguageState; language: string; onClose: () => void }) {
  const { state } = props;
  const edit = useMapTemplateEdit(props.ctx);
  const doc = edit.doc;
  // The outline as changed here, with the one it was changed from; none until something changes, so it follows the map.
  const [draft, setDraft] = useState<{ was: OutlineNode[]; now: OutlineNode[] } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const [asking, setAsking] = useState<'remove' | 'leave' | null>(null);
  const here = doc ? shownOutline(state, doc) : [];
  const outline = draft?.now ?? here;
  const changed = !!draft && canonicalJson(draft.now) !== canonicalJson(draft.was);
  const close = () => (changed ? setAsking('leave') : props.onClose());
  useHardwareBack(true, close);
  if (!edit.ready || !doc) return <Screen header={<Header title={t('map.edit.arrange')} sub={props.language} onBack={props.onClose} />}><EmptyState icon="map" title={t('common.loading')} /></Screen>;

  const set = (now: OutlineNode[]) => setDraft((d) => ({ was: d?.was ?? here, now }));
  const removed = draft ? removedNodes(draft.was, draft.now) : [];
  const node = open ? findNode(outline, open) : undefined;
  const siblings = open ? siblingsOf(outline, open) : [];
  const targets = open ? moveTargets(outline, open) : [];
  const closeNode = () => { setOpen(null); setMoving(false); };
  const save = async () => {
    setAsking(null);
    if (await edit.saveOutline(outline, t('map.edit.noteArranged'), t('map.edit.arranged'))) props.onClose();
  };
  return (
    <Screen header={<Header title={t('map.edit.arrange')} sub={props.language} onBack={close} />}
      footer={<PrimaryBtn label={t('common.save')} icon="check" disabled={!changed || edit.busy} busy={edit.busy} help={t('map.edit.saveHelp')} onPress={() => (removed.length ? setAsking('remove') : void save())} />}>
      {draft && canonicalJson(draft.was) !== canonicalJson(here) && !edit.busy ? <Banner icon="history" tone="amber" title={t('map.edit.newer')} /> : null}
      <OutlineScroll outline={outline} levels={doc.levels} readOnly={edit.busy} onChange={(now, added) => { set(now); if (added) setOpen(added); }} onEdit={setOpen} />
      {node ? (
        <NodeSheet key={node.id} node={node} index={siblings.findIndex((s) => s.id === node.id)} count={siblings.length} removeNote={t('map.edit.removeNote')} onClose={closeNode}
          onRename={(title) => set(renameNode(outline, node.id, title))}
          onMove={(by) => set(moveNode(outline, node.id, by))}
          onRemove={() => { set(removeNode(outline, node.id)); closeNode(); }}>
          {targets.length === 0 ? null : moving ? (
            <>
              <SectionLabel label={t('map.edit.moveTo')} />
              <Group>
                {targets.map((to, i) => (
                  <HelpRow key={to.id ?? ''} of="map.edit.moveTarget">
                    <Row icon={to.id ? 'folder' : 'map'} label={to.id ? to.title : t('map.edit.top')} help={t('map.edit.moveToHelp')} last={i === targets.length - 1}
                      onPress={() => { set(movedInto(outline, node.id, to.id)); setMoving(false); }} />
                  </HelpRow>
                ))}
              </Group>
            </>
          ) : <GhostBtn label={t('map.edit.moveTo')} icon="folder" help={t('map.edit.moveToHelp')} onPress={() => setMoving(true)} />}
        </NodeSheet>
      ) : null}
      <ConfirmDelete visible={asking === 'remove'} name="" title={t('map.edit.removeAsk')} sub={t('map.edit.removeNote')} confirmLabel={t('common.remove')} busy={edit.busy}
        onConfirm={() => void save()} onClose={() => setAsking(null)}>
        <Group>
          {removed.slice(0, NAMED).map((n, i, shown) => <Row key={n.id} icon={n.children ? 'folder' : 'media'} label={n.title} last={i === shown.length - 1 && removed.length <= NAMED} />)}
          {removed.length > NAMED ? <Row label={t('map.edit.andMore', { n: removed.length - NAMED })} last /> : null}
        </Group>
      </ConfirmDelete>
      <ConfirmDelete visible={asking === 'leave'} name="" title={t('map.edit.leaveAsk')} confirmLabel={t('map.edit.leave')} onConfirm={props.onClose} onClose={() => setAsking(null)} />
    </Screen>
  );
}
