// "Ask to record again" on a key word's page (docs/decisions/2026-12-02-key-word-change-flags.md;
// the agreed mock "key-word-flags" word): a coordinator picks one teammate,
// who is asked to record each passage with a key mark for the word that
// nobody was asked to record yet. A request to record is answered by the
// next version (core passage.ts).
import { newCommandId } from '@langquest-next/core';
import { useState } from 'react';
import { t } from '../i18n';
import type { Ctx } from '../shell/ctx';
import { Group, PrimaryBtn, Row, Sheet } from '../ui/kit';
import { HelpRow } from '../helpMode/helpBadge';
import { askCandidates } from '../passage/recordTextModel';
import { toAskAgain } from './keyMarksModel';
import { newId, writeKeyWordChange } from './keyMarkWrites';

/** Whether someone is asked to record the passage and has not yet. */
const askedToRecord = (ctx: Ctx, unitId: string): boolean => ctx.language.lines.get(unitId).openRequests.some((r) => r.what === 'record');

export function AskAgainButton(props: { ctx: Ctx; unitIds: readonly string[] }) {
  const { ctx } = props;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const state = ctx.language.state;
  const languageId = ctx.language.languageId;
  const may = ctx.session.can('assign_work') || ctx.session.can('send_to_reviewers');
  const units = toAskAgain(props.unitIds.map((unitId) => ({ unitId })), (u) => askedToRecord(ctx, u));
  if (!state || !languageId || !may || !units.length) return null;
  const people = open ? askCandidates(state, ctx.org.state, { languageId, what: 'record', me: ctx.session.actorId, lines: ctx.language.lines }) : [];
  const ask = async (profileId: string) => {
    setBusy(true);
    const ok = await writeKeyWordChange(ctx, (c) => units.flatMap((unitId) => c.ask({ commandId: newCommandId(ctx.session.actorId, newId()), unitId, what: 'record', profileId })),
      t('keyTerms.marks.asked', { name: ctx.name(profileId), n: units.length }));
    setBusy(false);
    if (ok) setOpen(false);
  };
  return (
    <>
      <PrimaryBtn label={t('keyTerms.marks.askAgain', { n: units.length })} icon="people" help={t('keyTerms.marks.askAgainHelp')} busy={busy} onPress={() => setOpen(true)} />
      <Sheet visible={open} title={t('keyTerms.marks.askTitle')} sub={t('keyTerms.marks.askSub', { n: units.length })} onClose={() => setOpen(false)}>
        <Group>
          {people.map((p, i) => (
            <HelpRow key={p.profileId} of="keyTerms.askAgainPerson">
              <Row label={ctx.name(p.profileId)} sub={p.sub} icon="people" help={t('keyTerms.marks.askPersonHelp')} last={i === people.length - 1}
                onPress={busy ? undefined : () => void ask(p.profileId)} />
            </HelpRow>
          ))}
        </Group>
      </Sheet>
    </>
  );
}
