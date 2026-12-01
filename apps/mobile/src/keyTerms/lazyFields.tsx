// A key word's fields and the Key word fields screen load the first time one
// shows (FieldParts.tsx), not with the word's page, its sheet or Reference
// material, so the web app's first visit does not carry them (decision 123,
// src/shell/lazyScreens.tsx). Until the module is here nothing shows; a
// phone has it in its one bundle already.
import { Suspense, type ComponentProps } from 'react';
import { readModule, registerLoader } from '../shell/lazyModules';
import type * as Parts from './FieldParts';

const loadParts = () => import('./FieldParts');
registerLoader(loadParts);

function LoadedFields(props: ComponentProps<typeof Parts.WordFields>) {
  const Part = readModule(loadParts).WordFields;
  return <Part {...props} />;
}

function LoadedEditor(props: ComponentProps<typeof Parts.FieldEditor>) {
  const Part = readModule(loadParts).FieldEditor;
  return <Part {...props} />;
}

function LoadedHistory(props: ComponentProps<typeof Parts.FieldHistory>) {
  const Part = readModule(loadParts).FieldHistory;
  return <Part {...props} />;
}

function LoadedPage(props: ComponentProps<typeof Parts.KeyWordFieldsPage>) {
  const Part = readModule(loadParts).KeyWordFieldsPage;
  return <Part {...props} />;
}

export function WordFields(props: ComponentProps<typeof Parts.WordFields>) {
  return <Suspense fallback={null}><LoadedFields {...props} /></Suspense>;
}

export function FieldEditor(props: ComponentProps<typeof Parts.FieldEditor>) {
  return <Suspense fallback={null}><LoadedEditor {...props} /></Suspense>;
}

export function FieldHistory(props: ComponentProps<typeof Parts.FieldHistory>) {
  return <Suspense fallback={null}><LoadedHistory {...props} /></Suspense>;
}

export function KeyWordFieldsPage(props: ComponentProps<typeof Parts.KeyWordFieldsPage>) {
  return <Suspense fallback={null}><LoadedPage {...props} /></Suspense>;
}
