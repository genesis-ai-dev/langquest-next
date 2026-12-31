// The words for what a check makes, as headings and toasts of its workspace say them. Pure.
import { DEFAULT_KINDS, type KindDef } from '@langquest-next/core';
import { currentLocale } from '../i18n';
import { localKind } from '../i18n/coreText';

/**
 * Whether this is the shipped back translation in its shipped words (in the
 * language showing): its heading and toast are then whole catalog strings.
 */
export function shippedBackTranslation(kind: KindDef): boolean {
  if (kind.id !== 'bt') return false;
  const shipped = DEFAULT_KINDS.find((k) => k.id === 'bt');
  return !!shipped && localKind(shipped).produces?.what === kind.produces?.what;
}

/** An organization's own word for what its kind makes (library content), as a heading: its first letter capitalised. */
export function capitalize(s: string): string {
  return s ? s.charAt(0).toLocaleUpperCase(currentLocale()) + s.slice(1) : s;
}
