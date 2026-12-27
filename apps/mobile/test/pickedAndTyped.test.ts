import { describe, expect, it, vi } from 'vitest';

/**
 * What a person picked or typed is theirs until they change it: a teammate's change that syncs in the
 * meantime does not pick another role for them (ui/useMadeHere.ts) or empty an open sheet
 * (ui/useFreshStart.ts).
 */
vi.mock('react', async () => (await import('./fakeReact')).fakeReact);
vi.mock('../src/ui/kit', () => ({ Banner: 'Banner', Field: 'Field', PrimaryBtn: 'PrimaryBtn', Sheet: 'Sheet' }));
vi.mock('../src/i18n', () => ({ t: (key: string) => key }));
vi.mock('../src/diagnostics/report', () => ({ failureMessage: () => 'failed' }));

import { RenameSheet } from '../src/org/RenameSheet';
import { useFreshStart } from '../src/ui/useFreshStart';
import { useMadeHere } from '../src/ui/useMadeHere';
import { drawn, findElement } from './fakeReact';

describe('the rename sheet', () => {
  const props = (current: string, visible = true) => ({
    ctx: { toast: () => undefined } as never, visible, onClose: () => undefined, current, title: '', sub: '', what: '', save: async () => undefined
  });
  const typed = (page: { result: () => unknown }) => findElement(page.result(), 'Field')!.props as { value: string; onChangeText: (v: string) => void };

  it('keeps what is typed when a teammate\'s new name arrives, and starts from that name when it opens again', () => {
    const page = drawn(RenameSheet, props('Kabwa'));
    expect(typed(page).value).toBe('Kabwa');
    typed(page).onChangeText('Kabwa of Mara');
    page.props(props('Kabwa (KE)'));
    expect(typed(page).value).toBe('Kabwa of Mara');
    page.props(props('Kabwa (KE)', false));
    page.props(props('Kabwa (KE)'));
    expect(typed(page).value).toBe('Kabwa (KE)');
  });
});

describe('a sheet that starts afresh', () => {
  it('resets as it opens and for each thing it opens for, never while it is shut or stays open', () => {
    const reset = vi.fn();
    const page = drawn((opening: boolean | string) => useFreshStart(opening, reset), false as boolean | string);
    expect(reset).toHaveBeenCalledTimes(0);
    page.props('first');
    page.props('first');
    expect(reset).toHaveBeenCalledTimes(1);
    page.props('second');
    expect(reset).toHaveBeenCalledTimes(2);
    page.props(false);
    expect(reset).toHaveBeenCalledTimes(2);
    page.props(true);
    expect(reset).toHaveBeenCalledTimes(3);
  });
});

describe('a role made from the page that offers it', () => {
  const page = (offered: string[]) => drawn((ids: string[]) => useMadeHere<string | null>(ids, null), offered);

  it('comes back picked', () => {
    const p = page(['reviewer']);
    p.result().making('mine');
    expect(p.result().picked).toBeNull();
    p.props(['reviewer', 'mine']);
    expect(p.result()).toMatchObject({ picked: 'mine', made: true });
  });

  it('is never one that a teammate made while the editor was open and left with nothing', () => {
    const p = page(['reviewer']);
    p.result().pick('reviewer');
    p.result().making('mine');
    p.props(['reviewer', 'theirs']);
    expect(p.result()).toMatchObject({ picked: 'reviewer', made: false });
  });

  it('gives way to what the person picks next, and stays picked when they open the editor again', () => {
    const p = page(['mine', 'reviewer']);
    p.result().making('mine');
    p.result().making('another');
    expect(p.result()).toMatchObject({ picked: 'mine', made: false });
    p.result().pick('reviewer');
    p.props(['mine', 'reviewer', 'another']);
    expect(p.result().picked).toBe('reviewer');
  });
});
