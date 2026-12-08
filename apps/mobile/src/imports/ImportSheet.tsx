// Importing the organization's own material (decisions.md 174), from
// Reference Material: an admin chooses what to bring in from where the
// organization keeps it, LangQuest builds it on its server, and the admin
// publishes what it made, shared for other organizations to follow.
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { CheckRow } from '../admin/admin';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { Banner, Group, PrimaryBtn, SectionLabel, Sheet } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space } from '../ui/theme';
import { RunBuilding, RunReady } from './RunParts';
import { importedItemId, importerName, importerTexts, importLanguageName, isOpen, languageChoices, newsIn, newsTexts, sourceNews, type Importer, type ImportRun } from './model';
import type { PublishAnswer, StartAnswer } from './useImports';

export interface ImportActions {
  start: (importer: string, languages: string[]) => Promise<StartAnswer>;
  stop: (runId: string) => Promise<boolean>;
  publish: (run: ImportRun, share: boolean) => Promise<PublishAnswer>;
  /** Whether the organization already has an item, so a run's item reads as an update. */
  has: (itemId: string) => boolean;
}

function problemText(answer: StartAnswer | PublishAnswer | 'stop'): string {
  switch (answer) {
    case 'running': return t('imports.problem.running');
    case 'no_importer': return t('imports.problem.noImporter');
    case 'not_allowed': return t('imports.problem.notAllowed');
    case 'not_ready': return t('imports.problem.notReady');
    default: return t('imports.problem.offline');
  }
}

export function ImportSheet(props: { visible: boolean; onClose: () => void; orgName: string; importer: Importer; run: ImportRun | null; actions: ImportActions }) {
  const { importer, run, actions } = props;
  const name = importerName(importer.importer);
  const choices = useMemo(() => languageChoices(importer.importer), [importer.importer]);
  const texts = importerTexts(importer.importer, props.orgName);
  const news = sourceNews(importer);
  // What is new at the source comes ticked; else English.
  const [picked, setPicked] = useState<Set<string>>(() => new Set(news.languages.length ? news.languages : ['eng']));
  const [share, setShare] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [published, setPublished] = useState<number | null>(null);

  useEffect(() => { if (props.visible) { setProblem(null); setPublished(null); } }, [props.visible]);

  const stage = run?.state === 'ready' ? 'ready' : isOpen(run) ? 'building' : 'choose';

  async function start() {
    setBusy(true); setProblem(null); setPublished(null);
    try {
      const answer = await actions.start(importer.importer, [...picked]);
      if (answer !== 'started') setProblem(problemText(answer));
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
      const answer = await actions.publish(run, share);
      if (answer === 'published') setPublished(count); else setProblem(problemText(answer));
    } finally { setBusy(false); }
  }

  const toggle = (code: string) => setPicked((p) => {
    const next = new Set(p);
    if (next.has(code)) next.delete(code); else next.add(code);
    return next;
  });

  const footer = stage === 'choose'
    ? <PrimaryBtn label={picked.size ? t('imports.choose.start', { count: picked.size }) : t('imports.choose.pickOne')} icon="download" busy={busy}
        disabled={!picked.size} help={texts.startHelp} onPress={() => void start()} />
    : stage === 'ready'
      ? <PrimaryBtn label={t('imports.ready.publish', { count: run!.manifest.length })} icon="check" busy={busy} help={t('imports.ready.publishHelp')} onPress={() => void publish()} />
      : undefined;

  return (
    <Sheet visible={props.visible} title={t('imports.title', { name })} sub={props.orgName} onClose={props.onClose} footer={footer}>
      {published !== null ? <Banner icon="check" tone="green" title={t('imports.done.title', { count: published })} body={t('imports.done.body')} /> : null}

      {stage === 'choose' ? (
        <View style={{ gap: space.md }}>
          {run?.state === 'failed' ? <Banner icon="flag" tone="amber" title={t('imports.failed.title')} body={t('imports.failed.body')} /> : null}
          {run?.state === 'failed' && run.failure ? <Text style={txt.smMuted}>{run.failure}</Text> : null}
          {news.count ? <Banner icon="sparkle" tone="green" title={newsTexts(importer).title} body={t('imports.news.body')} /> : null}
          <Text style={txt.body}>{texts.intro}</Text>
          <Text style={txt.smMuted}>{t('imports.fia.from', { source: `github.com/${importer.source}` })}</Text>
          <SectionLabel label={t('imports.choose.languages', { count: picked.size })} />
          <Group>
            {choices.map((c, i) => (
              <HelpRow key={c.code} of="imports.language">
                <CheckRow label={c.name} checked={picked.has(c.code)} last={i === choices.length - 1}
                  {...(actions.has(importedItemId(importer.importer, c.code)) ? { sub: newsIn(importer, c.code) ? newsTexts(importer, c.code).line : t('imports.choose.inLibrary') } : {})}
                  detail={actions.has(importedItemId(importer.importer, c.code)) ? texts.updateHelp : texts.languageHelp} onToggle={() => toggle(c.code)} />
              </HelpRow>
            ))}
          </Group>
        </View>
      ) : null}

      {stage === 'building' && run ? (
        <RunBuilding run={run} body={texts.buildingBody} total={run.total ?? run.options.languages?.length ?? 1}
          progress={t('imports.building.progress', { done: run.done, total: run.total ?? run.options.languages?.length ?? 1 })}
          names={(run.options.languages ?? []).map(importLanguageName).join(', ')} onStop={() => void stop()} />
      ) : null}

      {stage === 'ready' && run ? (
        <RunReady run={run} has={actions.has} share={share} onShare={() => setShare(!share)} onSetAside={() => void stop()} />
      ) : null}

      {problem ? <Text accessibilityRole="alert" style={[txt.sm, { color: C.red, fontWeight: '700' }]}>{problem}</Text> : null}
    </Sheet>
  );
}
