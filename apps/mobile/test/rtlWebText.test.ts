// Where the web app in Arabic puts words in Latin letters (src/ui/text.tsx, LAN-674). What a browser draws from it is
// read in e2e/ui: NAV-012 and REV-011.
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { TextProps } from 'react-native';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => {
  const flat = (style: unknown): object => (Array.isArray(style) ? Object.assign({}, ...style.map(flat)) as object : { ...(style || {}) as object });
  // A text as the browser gets it: its direction, whether it is a box of its own, and the direction it takes.
  const Text = (p: { dir?: string; style?: unknown; numberOfLines?: number; children?: ReactNode }) => {
    const { display, writingDirection } = flat(p.style) as { display?: string; writingDirection?: string };
    return createElement('p', { dir: p.dir, title: [display, writingDirection, p.numberOfLines].filter(Boolean).join(' ') || undefined }, p.children);
  };
  return { Platform: { OS: 'web' }, StyleSheet: { flatten: flat }, Text };
});

import { showLanguage } from '../src/i18n';
import { Text } from '../src/ui/text';

const drawn = (children: ReactNode, props: TextProps = {}) => renderToStaticMarkup(createElement(Text, props, children));

describe('words in Latin letters in the web app', () => {
  beforeEach(() => showLanguage('ar'));

  it('get a box as wide as they are in Arabic, placed by the part that holds them', () => {
    // Why: a browser started "Luke 13:31–35" at the far left of its row, away from the Arabic line under it.
    expect(drawn('Luke 13:31–35')).toBe('<p title="inherit"><p dir="auto" title="inline-block">Luke 13:31–35</p></p>');
  });

  it('are still cut off after the lines they may take', () => {
    expect(drawn('Luke 13', { numberOfLines: 1 })).toBe('<p title="inherit 1"><p dir="auto" title="inline-block 1">Luke 13</p></p>');
    expect(drawn('Luke 13', { numberOfLines: 2 })).toBe('<p title="inherit"><p dir="auto" title="-webkit-inline-box 2">Luke 13</p></p>');
  });

  it('get one box for the whole text, so a bold word in it wraps with the rest', () => {
    expect(drawn([createElement(Text, { key: 'b' }, 'Luke'), ' 13'])).toBe('<p title="inherit"><p dir="auto" title="inline-block"><p>Luke</p> 13</p></p>');
  });

  it('get none inside an Arabic text, nor in a language written from the left', () => {
    expect(drawn('عملي')).toBe('<p>عملي</p>');
    expect(drawn(['سجّلها ', createElement(Text, { key: 'b' }, 'Tom')])).toBe('<p>سجّلها <p>Tom</p></p>');
    showLanguage('en');
    expect(drawn('Luke 13:31–35')).toBe('<p>Luke 13:31–35</p>');
  });
});
