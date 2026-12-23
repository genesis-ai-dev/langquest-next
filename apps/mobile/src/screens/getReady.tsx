// Get ‹language› ready (decision 71; demo ADR-039, SIMPLE-12; the
// prototype's simple/admin.tsx AdminStart, RecordWhat, ListenTo, WhoChecks,
// InviteNow, PickTemplate and Helps). An admin who knows nothing about the
// app's model gets a language ready with four plain questions, each with the
// likely answer already picked:
//   1 What will they record?   the language's content template (as New Language and its Content template page apply it)
//   2 What will help them?     Bibles, study guides and key words offered to its team (the recommendations reference_bibles/guides write),
//                              searched from a bar at the top, and what goes with what (FIA's guides and key words, decision 172)
//   3 Who checks the recordings? its review flow (chosen as flows_home chooses it; "I'll choose the steps" opens the flow editor)
//   4 Invite your translators  a group code to scan (the invite RPC Invite by QR uses)
// Params: `languageId` (opens that language) and `step`: none for the
// checklist, '1'..'4' for the questions (Next walks on through the rest),
// 'template', 'helps' and 'flow' for a ready language's three picks (decision 138). `only: '1'` opens
// question 1 alone, as "What to translate" from a ready language's page.
import { newCommandId, commands, CUSTOM_FLOW, deriveFlow, languageName, templateBooks, type EventSpec } from '@langquest-next/core';
import * as Crypto from 'expo-crypto';
import { ConfirmDelete } from '../ui/ConfirmDelete';
import { useMemo, useState } from 'react';
import { Text } from '../ui/text';
import { deriveKinds } from '../i18n/coreText';
import type { Ctx } from '../shell/ctx';
import { useHelpMode } from '../helpMode/useHelpMode';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { formatClock, formatNumber } from '../i18n/format';
import { indexesFor } from '../sync/indexes';
import { Banner, Chip, EmptyState, Header, PrimaryBtn, QuietLinks, Screen, SectionLabel, BigTop, ChoiceCard, DashedRow, NumberedSteps, Pills, Question, QuietLink } from '../ui/kit';
import { useHardwareBack } from '../ui/useHardwareBack';
import { txt } from '../ui/textStyles';
import { booksInScope, LANGUAGE_SCOPES, languageScopeLabel, mayGrantAt, type LanguageScope } from '../org/orgAdmin';
import { teamLanguages } from '../reference/languages';
import { failureMessage } from '../diagnostics/report';
import { contractsFor } from '../shell/screenContracts';
import { newRoleId } from '../config/configCommands';
import { useMadeHere } from '../ui/useMadeHere';
import { HelpsPage, HelpsStep } from '../reference/HelpsStep';
import { space } from '../ui/theme';
import { InviteCode } from '../invites/InviteScanCode';
import { useGroupInvite } from '../admin/useGroupInvite';
import { QUESTIONS, questionLabel, recordSummary, scopeOfBooks } from '../admin/adminModel';
import { sameChecks, flowSub, flowTitle, flowWho } from '../flows/kindsModel';
import { plainRoleHelp, type PlainRoleId } from '../roles/model';
import { shareInvite } from '../invites/shareInvite';
import { ReadyChecklist, StepBack, type StepProps } from '../admin/ready';
import { howItWorks } from '../admin/readyText';
import { usePlainRoles, useReadySummary } from '../admin/useReadySummary';
import { useCheckChoices, type FlowEntry } from '../admin/useChoices';
import { TranslateQuestion } from '../breakup/TranslateStep';
import { useTranslate } from '../breakup/useTranslate';
import { RedoSheet } from '../breakup/parts';
import { ContentTemplatePage } from '../templates/ContentTemplatePage';
import { BookNamesPage } from '../templates/BookNamesPage';
import { ReviewFlowPage } from '../checks/ReviewFlowPage';

const PAD = { paddingHorizontal: 20, gap: 14 } as const;

export function GetReady(ctx: Ctx) {
  const step = ctx.params['step'];
  if (!ctx.language.state || !ctx.org.state) {
    return <Screen header={<Header title={t('getReady.loading.title')} onBack={ctx.back} close />}><EmptyState icon="cloud" title={t('getReady.loading.empty')} sub={t('getReady.loading.sub')} /></Screen>;
  }
  // A ready language's three picks (decision 138): what it uses, its other options, and the organization's shelf.
  if (step === 'template') return <ContentTemplatePage ctx={ctx} />;
  // What the language calls the books (decision 193), from its content template's page.
  if (step === 'names') return <BookNamesPage ctx={ctx} />;
  if (step === 'helps') return <HelpsPage ctx={ctx} />;
  if (step === 'flow') return <ReviewFlowPage ctx={ctx} />;
  const n = Number(step);
  if (n >= 1 && n <= 4) return <Questions ctx={ctx} start={n} only={ctx.params['only'] === '1'} />;
  return <Overview ctx={ctx} />;
}

// ---- the checklist -----------------------------------------------------------------------

function Overview({ ctx }: { ctx: Ctx }) {
  const s = useReadySummary(ctx);
  const help = useHelpMode();
  const next = s.readiness.current;
  return (
    <Screen header={<BigTop onBack={ctx.back} over={s.name} title={t('getReady.title', { language: s.name })} />} bodyStyle={{ gap: space.md }}
      footer={next >= 0
        ? <PrimaryBtn label={questionLabel(QUESTIONS[next]!.id)} icon="right" help={t('getReady.nextQuestionHelp')}
            onPress={() => ctx.go('get_ready', { languageId: s.languageId, step: String(next + 1) })} />
        : <PrimaryBtn label={t('common.done')} icon="check" help={t('help.details.done')} onPress={ctx.back} />}>
      <ReadyChecklist ctx={ctx} s={s} />
      {help ? <QuietLink icon="playSolid" label={t('admin.howItWorks.link', { length: formatClock(40_000) })} detail={t('admin.howItWorks.detail')}
        onPress={() => { help.setOn(true); help.tell(t('admin.howItWorks.title'), howItWorks(s.name)); }} /> : null}
    </Screen>
  );
}

// ---- the questions, one per screen ----------------------------------------------------------

function Questions({ ctx, start, only }: { ctx: Ctx; start: number; only: boolean }) {
  const [n, setN] = useState(start);
  const lang = languageName(ctx.org.state, ctx.language.languageId);
  const header = only
    ? <Header title={n === 2 ? t('org.languages.row') : t('getReady.whatToTranslate')} sub={lang} onBack={ctx.back} />
    : <Header title={t('getReady.title', { language: lang })} sub={t('getReady.stepOf', { step: formatNumber(n), total: formatNumber(4) })} onBack={ctx.back} close />;
  const next = () => (only || n >= 4 ? ctx.back() : setN(n + 1));
  // A phone's Back goes to the question before, down to the one this opened on, then leaves; ✕ leaves at once (decision 137).
  useHardwareBack(n > start, () => setN(n - 1));
  const props: StepProps = { ctx, lang, header, next, only, ...(n > start ? { back: () => setN(n - 1) } : {}) };
  switch (n) {
    case 1: return <RecordStep {...props} />;
    case 2: return <HelpsStep {...props} />;
    // Choosing the steps opens the flow editor; coming back lands here, on what was saved.
    case 3: return <ChecksStep {...props} />;
    default: return <InviteStep {...props} />;
  }
}

// ---- 1 What will they translate? (decision 74) ----------------------------------------------------

function RecordStep({ ctx, lang, header, next, only }: StepProps) {
  const state = ctx.language.state!;
  const languageId = ctx.language.languageId;
  const sel = state.template?.value;
  // Templates in the team's languages, or saying none (decision 193).
  const tq = useTranslate(ctx, languageId, teamLanguages(ctx.org.state, state, languageId));
  const lib = tq.ways.lib;
  const [scope, setScope] = useState<LanguageScope | null>(null);
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState(false);
  const doc = tq.doc;
  const inUse = tq.what === 'bible' ? !!tq.row?.inUse : tq.outline === tq.rec.current && !!tq.outline;
  const books = chosen ?? new Set(inUse ? sel?.books ?? [] : []);
  const pills: LanguageScope = scope ?? (inUse && sel ? scopeOfBooks(doc, sel.books) : 'nt');
  const wanted = doc?.bible ? booksInScope(doc, pills, books) : undefined;
  const same = (a: readonly string[] | undefined, b: readonly string[] | undefined) =>
    a === b || (!!a && !!b && a.length === b.length && a.every((x) => b.includes(x)));
  const changed = tq.ready && (!inUse || !same(wanted, sel?.books));
  const canUse = ctx.session.can('manage_templates');
  // Any work at all, published or not: a change of numbering moves it (decision 80).
  const lines = ctx.language.lines;
  const worked = useMemo(() => { for (const u of lines.worked()) if (lines.get(u).worked) return true; return false; }, [lines]);
  const [warn, setWarn] = useState(false);
  // A phone's Back goes back a page of the question, as the Back under it does (decision 137); from the first, it leaves.
  useHardwareBack(tq.page !== 'what', () => { tq.retreat(); });

  async function answer(confirmed = false) {
    if (busy) return;
    if (!changed) { next(); return; }
    // A new numbering changes sections that may hold work: say so first (decision 80).
    if (tq.numberingChanged && worked && !confirmed) { setWarn(true); return; }
    setWarn(false);
    if (!canUse) { ctx.toast(t('getReady.record.onlySetUp')); return; }
    if (wanted && wanted.length === 0) { ctx.toast(t('getReady.record.chooseABook')); return; }
    setBusy(true);
    try {
      const use = await tq.resolve();
      const specs = await lib.applySpecs(use.itemId, { docHash: use.docHash, ...(wanted ? { books: wanted } : {}), ...(use.unitPrefix ? { unitPrefix: use.unitPrefix } : {}) });
      try {
        await ctx.act(specs, t('getReady.record.saved', { language: lang, what: recordSummary(use.doc, wanted, use.doc.name) }));
      } catch { setBusy(false); return; }
      setBusy(false);
      next();
    } catch (e) {
      ctx.toast(failureMessage('get ready: what they translate', e), 'problem');
      setBusy(false);
    }
  }

  return (
    <Screen header={header} bodyStyle={PAD} page={tq.pageId}
      footer={<>
        {/* One question a screen: the pages before the last move on inside the question (decision 80). */}
        {!tq.last ? (
          tq.showContinue ? <PrimaryBtn label={t('common.next')} icon="right" disabled={!tq.canContinue} help={t('getReady.nextPageHelp')} onPress={() => { tq.advance(); }} /> : null
        ) : (
          <PrimaryBtn label={only ? (changed ? t('getReady.record.useThis') : t('getReady.record.keepIt')) : t('common.next')} icon={only ? 'check' : 'right'} busy={busy} disabled={!tq.ready && !only}
            help={only ? (changed ? t('getReady.record.useThisHelp') : t('getReady.record.keepItHelp')) : t('getReady.record.nextHelp')}
            onPress={() => void answer()} />
        )}
        <StepBack onPress={tq.page !== 'what' ? () => { tq.retreat(); } : undefined} />
      </>}>
      <TranslateQuestion ctx={ctx} t={tq} lang={lang} canMake={lib.canWrite('template')} onMake={(makeId) => ctx.go('template_editor', { new: '1', kind: 'outline', makeId })} />
      {doc?.bible && tq.last ? (
        <>
          <SectionLabel label={t('getReady.record.whichPart')} />
          <Pills>
            {/* help-each: each choice is a different part of the Bible */}
            {LANGUAGE_SCOPES.map((sc) => (
              <Chip key={sc} label={languageScopeLabel(sc)} on={pills === sc} help={sc === 'custom' ? t('getReady.record.chooseBooksHelp') : t('getReady.record.partHelp')}
                onPress={() => { setScope(sc); if (sc === 'custom' && !chosen) setChosen(new Set(wanted ?? templateBooks(doc).map((b) => b.book))); }} />
            ))}
          </Pills>
          {pills === 'custom' ? (
            <Pills>
              {templateBooks(doc).map((b) => (
                <HelpRow key={b.book} of="getReady.book">
                  <Chip label={b.name || b.book} on={books.has(b.book)} help={books.has(b.book) ? t('getReady.record.bookOnHelp') : t('getReady.record.bookOffHelp')}
                    onPress={() => setChosen(() => { const nextSet = new Set(books); if (nextSet.has(b.book)) nextSet.delete(b.book); else nextSet.add(b.book); return nextSet; })} />
                </HelpRow>
              ))}
            </Pills>
          ) : null}
        </>
      ) : null}
      {changed && worked && tq.last ? (
        <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{t('getReady.record.keepEarlier')}</Text>
      ) : null}
      {!canUse ? <Banner icon="lock" title={t('common.viewOnly')} body={t('getReady.record.viewOnly')} /> : null}
      <RedoSheet visible={warn} book={lang} numbering busy={busy} onClose={() => setWarn(false)} onConfirm={() => void answer(true)} />
    </Screen>
  );
}

// ---- 2 What will help them? is reference/HelpsStep.tsx, with the Reference material page -------------

// ---- 3 Who checks the recordings? -------------------------------------------------------------

function ChecksStep({ ctx, header, next, back }: StepProps) {
  const state = ctx.language.state!;
  const languageId = ctx.language.languageId;
  const kinds = useMemo(() => deriveKinds(state), [state]);
  const flow = useMemo(() => deriveFlow(state), [state]);
  const custom = flow.flowId === CUSTOM_FLOW;
  const { entries, current, starter, first, main, rest, kindsOf, titleOf, loaded } = useCheckChoices(ctx, flow.itemId, kinds, teamLanguages(ctx.org.state, state, languageId));
  const [picked, setPickedKey] = useState<string | null>(null);
  // Back from choosing the checks yourself, the checks saved there are the answer and the footer moves on (UI audit, finding 100):
  // the flow as it was when the person left to choose them, until they pick something here.
  const [leftWith, setLeftWith] = useState<typeof flow | null>(null);
  const setPicked = (k: string) => { setLeftWith(null); setPickedKey(k); };
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const chose = leftWith !== null && leftWith !== flow && custom && flow.steps.length > 0;
  const key = chose ? 'custom' : picked ?? (custom ? 'custom' : first?.c.key ?? null);
  const canUse = ctx.session.can('manage_flows');

  // Its own checks would be gone for good: it asks before a ready-made set replaces them (decision 134).
  const [replacing, setReplacing] = useState<FlowEntry | null>(null);
  async function answer() {
    if (busy) return;
    if (key === 'choose') { setLeftWith(flow); ctx.go('flow_editor', { languageId, steps: 'language', done: '1' }); return; }
    const pick = entries.find((e) => e.c.key === key);
    if (!pick || pick.c === current || key === 'custom') { next(); return; }
    if (!canUse) { ctx.toast(t('getReady.checks.onlyChoosers')); return; }
    // Checks still as a ready-made set made them can be chosen again: only the language's own are asked about.
    if (custom && flow.steps.length > 0 && !entries.some((e) => sameChecks(flow.steps, e.doc.steps))) { setReplacing(pick); return; }
    await takeFlow(pick);
  }
  async function takeFlow(pick: FlowEntry) {
    setBusy(true);
    let specs: EventSpec[];
    try {
      // A ready-made flow is copied into the language, its checks the language's own (decision 91).
      specs = commands(state, indexesFor(state)).copyFlow({ commandId: newCommandId(ctx.session.actorId, Crypto.randomUUID()), name: pick.c.name, kinds: kindsOf(pick.doc), steps: pick.doc.steps });
    } catch (e) {
      ctx.toast(t('common.notSaved', { reason: failureMessage('get ready: who checks', e) }), 'problem');
      setBusy(false);
      return;
    }
    try {
      await ctx.act(specs, t('getReady.checks.saved', { title: titleOf(pick.doc) }));
    } catch { setBusy(false); return; }
    setBusy(false);
    next();
  }

  const card = (e: FlowEntry, i: number) => {
    const on = key === e.c.key;
    const sub = e.c === current ? t('getReady.checks.inUse') : e === starter && i === 0 ? t('getReady.checks.suggested') : flowSub(e.doc.steps);
    return (
      <HelpRow key={e.c.key} of="getReady.way">
        <ChoiceCard on={on} icon="flow" title={titleOf(e.doc)} sub={sub} help={t('getReady.checks.wayHelp')} onPress={() => setPicked(e.c.key)}>
          {on && e.doc.steps.length ? <NumberedSteps items={flowWho(e.doc.steps, kindsOf(e.doc))} /> : null}
        </ChoiceCard>
      </HelpRow>
    );
  };
  return (
    <Screen header={header} bodyStyle={PAD}
      // Next waits for the ready-made list: pressed while it loads, it moved on without the suggested checks.
      footer={<>
        <PrimaryBtn label={key === 'choose' ? t('getReady.checks.chooseSteps') : t('common.next')} icon="right" busy={busy}
          {...(key === 'choose' ? {} : { help: t('getReady.checks.nextHelp') })} disabled={!loaded && key === null} onPress={() => void answer()} />
        <StepBack onPress={back} />
      </>}>
      <Question>{questionLabel('checks')}</Question>
      {/* Making your own comes first, set apart, so the ready-made list below can grow (design principle 12). */}
      {canUse ? (
        <ChoiceCard own on={key === 'choose'} icon="edit" title={t('getReady.checks.illChoose')} help={t('getReady.checks.illChooseHelp')} onPress={() => setPicked('choose')} />
      ) : null}
      {custom ? (
        <ChoiceCard on={key === 'custom'} icon="flow" title={flowTitle(flow.steps, kinds)} sub={t('getReady.checks.ownSteps')} help={t('getReady.checks.keepOwnHelp')}
          onPress={() => setPicked('custom')}>
          {key === 'custom' ? <NumberedSteps items={flowWho(flow.steps, kinds)} /> : null}
        </ChoiceCard>
      ) : null}
      {main.map(card)}
      {rest.length ? (
        more ? (
          <>
            <SectionLabel label={t('getReady.checks.otherWays')} />
            {rest.map((e, i) => card(e, i + 1))}
          </>
        ) : <QuietLink icon="down" label={t('getReady.checks.otherWaysCount', { total: formatNumber(rest.length) })} detail={t('getReady.checks.otherWaysHelp')} onPress={() => setMore(true)} />
      ) : null}
      {entries.length === 0 ? <Text style={txt.smMuted}>{loaded ? t('getReady.checks.noWays') : t('common.loading')}</Text> : null}
      <ConfirmDelete visible={!!replacing} name={replacing ? titleOf(replacing.doc) : ''} replaces
        title={t('checks.flows.replaceAsk', { language: languageName(ctx.org.state, languageId), name: replacing ? titleOf(replacing.doc) : '' })} confirmLabel={t('checks.flows.use', { name: replacing ? titleOf(replacing.doc) : '' })}
        onClose={() => setReplacing(null)} onConfirm={() => { const r = replacing; setReplacing(null); if (r) void takeFlow(r); }} />
    </Screen>
  );
}

// ---- 4 Invite your translators -------------------------------------------------------------------

function InviteStep({ ctx, lang, header, next, back }: StepProps) {
  const languageId = ctx.language.languageId;
  const scope = { level: 'language' as const, languageId };
  const roles = usePlainRoles(ctx, scope);
  // A role made from here ("Something else: make a new role") comes back chosen, its code shown, as on Invite someone.
  const role = useMadeHere(roles.others.map((r) => r.id), 'translate');
  const choice: PlainRoleId | string = role.picked;
  const [moreAsked, setMore] = useState(false);
  const more = moreAsked || roles.others.some((r) => r.id === choice);
  const setChoice = (id: string) => { if (more) setMore(true); role.pick(id); };
  const may = ctx.session.can('invite_members') && mayGrantAt(ctx.org.state, ctx.session.actorId, scope);
  const roleId = roles.choices.find((c) => c.id === choice)?.roleId ?? roles.others.find((r) => r.id === choice)?.id ?? null;
  const invite = useGroupInvite(ctx.language.orgId, may ? roleId : null, may ? scope : null, t('admin.invite.teamLabel', { name: lang }), { pull: ctx.org.sync });
  const uri = invite && 'uri' in invite ? invite.uri : null;
  function newRole() {
    const makeId = newRoleId();
    role.making(makeId);
    ctx.go('role_editor', { roleId: 'new', makeId });
  }
  return (
    <Screen header={header} bodyStyle={PAD}
      footer={<>
        <PrimaryBtn label={t('common.done')} icon="check" help={t('help.details.done')} onPress={next} />
        {uri || back ? <QuietLinks items={[
          ...(uri ? [{ label: t('admin.invite.shareLink'), icon: 'send' as const, help: t('admin.invite.shareLinkHelp'), onPress: () => shareInvite(ctx, uri) }] : []),
          ...(back ? [{ label: t('common.back'), icon: 'arrowL' as const, help: t('getReady.backHelp'), onPress: back }] : [])
        ]} /> : null}
      </>}>
      <Question>{questionLabel('invite')}</Question>
      {/* Making a new role comes first, set apart from the roles there are (design principle 12). */}
      {ctx.session.can('manage_roles') ? (
        <DashedRow icon="plus" label={t('admin.invite.newRole')} detail={t('admin.invite.newRoleHelp')} onPress={newRole} />
      ) : null}
      <Pills>
        {/* help-each: each plain role does different work */}
        {roles.choices.map((c) => <Chip key={c.id} label={c.chip} on={choice === c.id} help={plainRoleHelp(c.id)} onPress={() => setChoice(c.id)} />)}
        {more ? roles.others.map((r) => (
          <HelpRow key={r.id} of="getReady.otherRole">
            <Chip label={r.name} on={choice === r.id} help={t('admin.invite.pickRoleHelp')} onPress={() => setChoice(r.id)} />
          </HelpRow>
        )) : null}
        {!more && roles.others.length ? <Chip label={t('admin.invite.otherRoles', { total: formatNumber(roles.others.length) })} icon="down" on={false} help={t('admin.invite.otherRolesHelp')} onPress={() => setMore(true)} /> : null}
      </Pills>
      {may ? <InviteCode state={invite} /> : (
        <Banner icon="lock" title={t('getReady.invite.cannotTitle')} body={t('getReady.invite.cannotBody', { language: lang })} />
      )}
    </Screen>
  );
}

export const contracts = contractsFor('get_ready');
