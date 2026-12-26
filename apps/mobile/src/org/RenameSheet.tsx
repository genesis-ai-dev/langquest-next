import { useState } from 'react';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { Banner, Field, PrimaryBtn, Sheet } from '../ui/kit';
import { useFreshStart } from '../ui/useFreshStart';
import { failureMessage } from '../diagnostics/report';

/**
 * The rename sheet the pencil beside a big title opens: the organization's
 * and a language's names. Names identify nothing (decision 76), so a rename
 * is how two alike are told apart. `warn` says what the new name repeats.
 * Everyone sees the name, so it keeps its Save.
 */
export function RenameSheet(props: {
  ctx: Ctx; visible: boolean; onClose: () => void; current: string; title: string; sub: string; what: string;
  warn?: (name: string) => string | null; save: (name: string) => Promise<void>;
}) {
  const { ctx, current, visible } = props;
  const [name, setName] = useState(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // A name that arrives from a teammate while this is open leaves what is typed alone.
  useFreshStart(visible, () => { setName(current); setError(''); });
  const next = name.trim();
  const warning = next && next !== current ? props.warn?.(next) ?? null : null;
  async function save() {
    if (!next || next === current) return;
    setBusy(true);
    setError('');
    try {
      await props.save(next);
      props.onClose();
      ctx.toast(t('org.rename.done', { name: next }));
    } catch (e) {
      setError(failureMessage(props.what, e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet visible={visible} title={props.title} sub={props.sub} onClose={props.onClose}
      problem={warning || error ? <>
        {warning ? <Banner icon="flag" tone="amber" title={t('org.rename.taken')} body={warning} /> : null}
        {error ? <Banner icon="flag" tone="amber" title={t('org.rename.failed')} body={error} /> : null}
      </> : undefined}
      footer={<PrimaryBtn help={t('help.stock.saveName')} label={t('org.rename.save')} icon="check" busy={busy} disabled={!next || next === current} onPress={() => void save()} />}>
      <Field help={t('help.stock.newName')} label={t('org.itsName')} value={name} onChangeText={setName} placeholder={current} autoCapitalize="words" />
    </Sheet>
  );
}
