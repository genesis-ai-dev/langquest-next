// Bibles from the Digital Bible Library with the organization's own key
// (docs/decisions/2026-12-04-an-organization-brings-in-dbl-bibles-with-its-own-key.md),
// from Reference Material, beside the importers of decisions.md 174. An admin
// gives the key once; LangQuest checks it with DBL and keeps it. Then the
// admin ticks Bibles the key opens, LangQuest builds them on its server, and
// the admin publishes them into the organization's own library. They are
// never shared with other organizations: the licence is this organization's.
// Ports no demo screen: it is the import sheet (ImportSheet.tsx) with a key
// and a list of Bibles in place of languages.
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { CheckRow } from '../admin/admin';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { Banner, EmptyState, Field, Group, LinkBtn, PrimaryBtn, SearchField, SectionLabel, Sheet, ShowMore } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space } from '../ui/theme';
import { bibleLine, DBL_MAX, DBL_PAGE, dblEntries, findBibles, picksOf, recordingsFor, sheetBibles, type DblBible } from './dblModel';
import { dblBibles, saveDblKey, type BiblesAnswer, type KeyAnswer } from './dblServer';
import { isOpen, type Importer, type ImportRun } from './model';
import { RunBuilding, RunReady } from './RunParts';
import type { PublishAnswer, StartAnswer } from './useImports';

export interface DblActions {
  start: (entries: string[]) => Promise<StartAnswer>;
  stop: (runId: string) => Promise<boolean>;
  publish: (run: ImportRun, share: boolean) => Promise<PublishAnswer>;
  removeKey: () => Promise<boolean>;
  /** After the key is saved: the importer is on now. */
  refresh: () => Promise<void>;
  has: (itemId: string) => boolean;
}

function problemText(answer: StartAnswer | PublishAnswer | KeyAnswer | BiblesAnswer | 'stop' | 'remove'): string {
  const reason = typeof answer === 'object' ? (answer.ok ? '' : answer.reason) : answer;
  switch (reason) {
    case 'refused': return t('imports.dbl.refused');
    case 'bad_key': return t('imports.dbl.badKey');
    case 'no_key': case 'no_importer': return t('imports.dbl.noKey');
    case 'running': return t('imports.problem.running');
    case 'not_allowed': return t('imports.problem.notAllowed');
    case 'not_ready': return t('imports.problem.notReady');
    default: return t('imports.problem.offline');
  }
}

export function DblSheet(props: { visible: boolean; onClose: () => void; orgId: string; orgName: string; importer: Importer | null; run: ImportRun | null; actions: DblActions }) {
  const { importer, run, actions } = props;
  const [changing, setChanging] = useState(false);
  const [token, setToken] = useState('');
  const [secret, setSecret] = useState('');
  const [bibles, setBibles] = useState<DblBible[] | null>(null);
  const [recordings, setRecordings] = useState<DblBible[]>([]);
  const [listProblem, setListProblem] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(DBL_PAGE);
  // A Bible DBL has a newer release of comes ticked.
  const newer = Object.keys(importer?.found ?? {});
  const [picked, setPicked] = useState<Set<string>>(() => picksOf(newer).picked);
  // The recording joined to a ticked text Bible, by the text's id.
  const [joined, setJoined] = useState<Map<string, string>>(() => picksOf(newer).joined);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [published, setPublished] = useState<number | null>(null);

  const stage = !importer || changing ? 'key' : run?.state === 'ready' ? 'ready' : isOpen(run) ? 'building' : 'choose';

  useEffect(() => { if (props.visible) { setProblem(null); setPublished(null); setSaved(null); } }, [props.visible]);

  // The list is asked for when the sheet shows it, and again after a new key.
  useEffect(() => {
    if (!props.visible || stage !== 'choose' || bibles) return;
    let live = true;
    void dblBibles(props.orgId).then((answer) => {
      if (!live) return;
      if (answer.ok) { setBibles(sheetBibles(answer.bibles, answer.recordings)); setRecordings(answer.recordings); setListProblem(null); } else setListProblem(problemText(answer));
    });
    return () => { live = false; };
  }, [props.visible, stage, bibles, props.orgId]);

  const found = useMemo(() => findBibles(bibles ?? [], query), [bibles, query]);
  const nameOf = (part: string) => bibles?.find((b) => b.uid === part.split('-')[0])?.name ?? null;

  async function saveKey() {
    setBusy(true); setProblem(null);
    try {
      const answer = await saveDblKey(props.orgId, token.trim(), secret.trim());
      if (!answer.ok) { setProblem(problemText(answer)); return; }
      setToken(''); setSecret(''); setChanging(false); setBibles(null); setListProblem(null);
      setSaved(answer.keyEnd);
      await actions.refresh();
    } finally { setBusy(false); }
  }

  async function removeKey() {
    setBusy(true); setProblem(null);
    try {
      if (!await actions.removeKey()) setProblem(problemText('remove'));
      else { setBibles(null); setPicked(new Set()); setJoined(new Map()); setSaved(null); }
    } finally { setBusy(false); }
  }

  async function start() {
    setBusy(true); setProblem(null); setPublished(null);
    try {
      const answer = await actions.start(dblEntries(picked, joined));
      if (answer !== 'started') setProblem(problemText(answer)); else { setPicked(new Set()); setJoined(new Map()); }
    } finally { setBusy(false); }
  }

  async function stop() {
    if (!run) return;
    setBusy(true); setProblem(null);
    try { if (!await actions.stop(run.id)) setProblem(problemText('stop')); } finally { setBusy(false); }
  }

  async function publish() {
    if (!run) return;
    setBusy(true); setProblem(null);
    try {
      const count = run.manifest.length;
      // Never shared: the licence is the organization's own.
      const answer = await actions.publish(run, false);
      if (answer === 'published') setPublished(count); else setProblem(problemText(answer));
    } finally { setBusy(false); }
  }

  const toggle = (uid: string) => setPicked((p) => {
    const next = new Set(p);
    if (next.has(uid)) next.delete(uid); else if (next.size < DBL_MAX) next.add(uid);
    return next;
  });
  // One recording goes with a text Bible: ticking another replaces it.
  const join = (text: string, audio: string) => setJoined((j) => {
    const next = new Map(j);
    if (next.get(text) === audio) next.delete(text); else next.set(text, audio);
    return next;
  });

  const footer = stage === 'key'
    ? <PrimaryBtn label={t('imports.dbl.saveKey')} icon="check" busy={busy} disabled={!token.trim() || !secret.trim()} help={t('imports.dbl.saveKeyHelp')} onPress={() => void saveKey()} />
    : stage === 'choose'
      ? <PrimaryBtn label={picked.size ? t('imports.dbl.start', { count: picked.size }) : t('imports.dbl.pickOne')} icon="download" busy={busy}
          disabled={!picked.size} help={t('imports.dbl.startHelp')} onPress={() => void start()} />
      : stage === 'ready'
        ? <PrimaryBtn label={t('imports.ready.publish', { count: run!.manifest.length })} icon="check" busy={busy} help={t('imports.dbl.publishHelp')} onPress={() => void publish()} />
        : undefined;

  return (
    <Sheet visible={props.visible} title={t('imports.dbl.name')} sub={props.orgName} onClose={props.onClose} footer={footer}>
      {published !== null ? <Banner icon="check" tone="green" title={t('imports.done.title', { count: published })} body={t('imports.done.body')} /> : null}
      {saved ? <Banner icon="check" tone="green" title={t('imports.dbl.savedTitle')} body={t('imports.dbl.keyLine', { end: saved })} /> : null}

      {stage === 'key' ? (
        <View style={{ gap: space.md }}>
          <Text style={txt.body}>{t('imports.dbl.keyIntro', { org: props.orgName })}</Text>
          <Text style={txt.smMuted}>{t('imports.dbl.keyWhere')}</Text>
          <Field label={t('imports.dbl.token')} value={token} onChangeText={(v) => { setToken(v); setProblem(null); }} secure autoCapitalize="none" testID="dbl-token" help={t('imports.dbl.tokenHelp')} />
          <Field label={t('imports.dbl.secret')} value={secret} onChangeText={(v) => { setSecret(v); setProblem(null); }} secure autoCapitalize="none" testID="dbl-secret" help={t('imports.dbl.secretHelp')}
            onSubmit={() => { if (token.trim() && secret.trim()) void saveKey(); }} />
          {changing ? <LinkBtn label={t('imports.dbl.keepKey')} help={t('imports.dbl.keepKeyHelp')} color={C.muted} onPress={() => setChanging(false)} /> : null}
        </View>
      ) : null}

      {stage === 'choose' ? (
        <View style={{ gap: space.md }}>
          {run?.state === 'failed' ? <Banner icon="flag" tone="amber" title={t('imports.failed.title')} body={run.failure ?? t('imports.failed.body')} /> : null}
          {newer.length ? <Banner icon="sparkle" tone="green" title={t('imports.dbl.newsLine', { count: newer.length })} body={t('imports.dbl.newsBody')} /> : null}
          <Text style={txt.body}>{t('imports.dbl.intro', { org: props.orgName })}</Text>
          {listProblem ? <Banner icon="flag" tone="amber" title={listProblem} /> : null}
          {!bibles && !listProblem ? <EmptyState busy title={t('imports.dbl.loading')} /> : null}
          {bibles && !bibles.length ? <EmptyState icon="book" title={t('imports.dbl.none')} sub={t('imports.dbl.noneSub')} /> : null}
          {bibles?.length ? (
            <>
              <SearchField value={query} onChangeText={(v) => { setQuery(v); setShown(DBL_PAGE); }} placeholder={t('imports.dbl.search')} testID="dbl-search" help={t('imports.dbl.searchHelp')} />
              <SectionLabel label={t('imports.dbl.chosen', { count: picked.size, max: DBL_MAX })} />
              <Group>
                {found.slice(0, shown).map((b, i, list) => (
                  <View key={b.uid}>
                    <HelpRow of="imports.dblBible">
                      <CheckRow label={b.name} sub={bibleLine(b)} checked={picked.has(b.uid)} last={i === list.length - 1 && !picked.has(b.uid)} highlight={query}
                        disabled={!picked.has(b.uid) && picked.size >= DBL_MAX}
                        detail={props.actions.has(`dbl.${b.language}.${b.uid}`) ? t('imports.dbl.updateHelp') : b.audio ? t('imports.dbl.audioAloneHelp') : t('imports.dbl.bibleHelp')}
                        onToggle={() => toggle(b.uid)} />
                    </HelpRow>
                    {picked.has(b.uid) ? recordingsFor(recordings, b).map((r, j, rs) => (
                      <HelpRow key={r.uid} of="imports.dblAudio">
                        <View style={{ paddingLeft: space.xl }} testID={`dbl-audio-${r.uid}`}>
                          <CheckRow label={t('imports.dbl.addAudio', { name: r.name })} sub={bibleLine(r)} checked={joined.get(b.uid) === r.uid}
                            last={i === list.length - 1 && j === rs.length - 1} detail={t('imports.dbl.audioHelp')} onToggle={() => join(b.uid, r.uid)} />
                        </View>
                      </HelpRow>
                    )) : null}
                  </View>
                ))}
              </Group>
              <ShowMore remaining={found.length - shown} step={DBL_PAGE} onMore={() => setShown((n) => n + DBL_PAGE)} />
            </>
          ) : null}
          <LinkBtn label={t('imports.dbl.changeKey')} help={t('imports.dbl.changeKeyHelp')} onPress={() => setChanging(true)} />
          <LinkBtn label={t('imports.dbl.removeKey')} help={t('imports.dbl.removeKeyHelp')} color={C.red} onPress={() => void removeKey()} />
        </View>
      ) : null}

      {stage === 'building' && run ? (
        <RunBuilding run={run} body={t('imports.dbl.buildingBody')} total={run.total ?? run.options.entries?.length ?? 1}
          progress={t('imports.dbl.progress', { done: run.done, total: run.total ?? run.options.entries?.length ?? 1 })}
          names={(run.options.entries ?? []).map(nameOf).filter((n): n is string => !!n).join(', ')} onStop={() => void stop()} />
      ) : null}

      {stage === 'ready' && run ? <RunReady run={run} has={actions.has} share={null} onShare={() => undefined} onSetAside={() => void stop()} /> : null}

      {problem ? <Text accessibilityRole="alert" style={[txt.sm, { color: C.red, fontWeight: '700' }]}>{problem}</Text> : null}
    </Sheet>
  );
}

