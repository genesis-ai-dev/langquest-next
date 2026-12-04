// A removed organization's banner and Switch Organization's Removed load only
// when an organization is removed (a removed language's banner and Manage's
// Removed only when a language is, docs/decisions/2026-12-03-an-admin-removes-a-language.md), and the bin on its cards when an admin's card shows, not with every first visit
// (src/shell/lazyScreens.tsx keeps the web app's first visit inside its
// budget, decision 123; docs/decisions/2026-12-03-an-admin-removes-an-organization.md).
// Until the module is here nothing shows; a phone has it in its one bundle already.
import { Suspense, type ComponentProps } from 'react';
import { View } from 'react-native';
import { target } from '../ui/theme';
import { languageRemoval, orgRemoval, removedLanguages } from '@langquest-next/core';
import { readModule, registerLoader } from '../shell/lazyModules';
import type * as Banner from './OrgRemovedBanner';
import type * as Removed from '../account/RemovedOrgs';
import type * as Card from '../account/RemoveOrgCard';
import type * as LangBanner from './LanguageRemovedBanner';
import type * as LangRemoved from './RemovedLanguages';

const loadBanner = () => import('./OrgRemovedBanner');
registerLoader(loadBanner);
const loadRemoved = () => import('../account/RemovedOrgs');
registerLoader(loadRemoved);
const loadCard = () => import('../account/RemoveOrgCard');
registerLoader(loadCard);
const loadLangBanner = () => import('./LanguageRemovedBanner');
registerLoader(loadLangBanner);
const loadLangRemoved = () => import('./RemovedLanguages');
registerLoader(loadLangRemoved);

function LoadedBanner(props: ComponentProps<typeof Banner.OrgRemovedBanner>) {
  const Shown = readModule(loadBanner).OrgRemovedBanner;
  return <Shown {...props} />;
}

function LoadedRemoved(props: ComponentProps<typeof Removed.RemovedOrgs>) {
  const Shown = readModule(loadRemoved).RemovedOrgs;
  return <Shown {...props} />;
}

function LoadedCard(props: ComponentProps<typeof Card.RemoveOrgCard>) {
  const Shown = readModule(loadCard).RemoveOrgCard;
  return <Shown {...props} />;
}

function LoadedLangBanner(props: ComponentProps<typeof LangBanner.LanguageRemovedBanner>) {
  const Shown = readModule(loadLangBanner).LanguageRemovedBanner;
  return <Shown {...props} />;
}

function LoadedLangRemoved(props: ComponentProps<typeof LangRemoved.RemovedLanguages>) {
  const Shown = readModule(loadLangRemoved).RemovedLanguages;
  return <Shown {...props} />;
}

/** The open language is removed (docs/decisions/2026-12-03-an-admin-removes-a-language.md). */
export function LanguageRemovedBanner(props: ComponentProps<typeof LangBanner.LanguageRemovedBanner>) {
  if (!props.languageId || !languageRemoval(props.org.state, props.languageId)) return null;
  return <Suspense fallback={null}><LoadedLangBanner {...props} /></Suspense>;
}

/** Manage's Removed, while any language is removed. */
export function RemovedLanguages(props: ComponentProps<typeof LangRemoved.RemovedLanguages>) {
  if (!removedLanguages(props.org.state).length) return null;
  return <Suspense fallback={null}><LoadedLangRemoved {...props} /></Suspense>;
}

export function OrgRemovedBanner(props: ComponentProps<typeof Banner.OrgRemovedBanner>) {
  if (!orgRemoval(props.org.state)) return null;
  return <Suspense fallback={null}><LoadedBanner {...props} /></Suspense>;
}

export function RemovedOrgs(props: ComponentProps<typeof Removed.RemovedOrgs>) {
  if (!props.rows.length) return null;
  return <Suspense fallback={null}><LoadedRemoved {...props} /></Suspense>;
}

/** Until its module is here, the bin's room is kept, so the card's name does not move. */
export function RemoveOrgCard(props: ComponentProps<typeof Card.RemoveOrgCard>) {
  return <Suspense fallback={<View style={{ width: target.min, height: target.min }} />}><LoadedCard {...props} /></Suspense>;
}
