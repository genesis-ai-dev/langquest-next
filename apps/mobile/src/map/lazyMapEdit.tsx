// What changes a language's map (LAN-239) and translates its titles (LAN-48)
// loads for whoever may do it, not with every first visit
// (src/shell/lazyScreens.tsx keeps the web app's first visit inside its
// budget, decision 123). Until the module is here the map shows as it does
// to everyone; a phone has it in its one bundle already.
import { Suspense, type ComponentProps } from 'react';
import { View } from 'react-native';
import { readModule, registerLoader } from '../ui/lazyModules';
import { C } from '../ui/theme';
import { OutlineFolders } from './OutlineMap';
import type * as MapEdit from './mapEdit';

const load = () => import('./mapEdit');
registerLoader(load);

function LoadedOutline(props: ComponentProps<typeof MapEdit.EditableOutline>) {
  const Shown = readModule(load).EditableOutline;
  return <Shown {...props} />;
}

function LoadedAddBook(props: ComponentProps<typeof MapEdit.AddBook>) {
  const Shown = readModule(load).AddBook;
  return <Shown {...props} />;
}

function LoadedArrange(props: ComponentProps<typeof MapEdit.ArrangeOutline>) {
  const Shown = readModule(load).ArrangeOutline;
  return <Shown {...props} />;
}

function LoadedTitles(props: ComponentProps<typeof MapEdit.TranslateTitles>) {
  const Shown = readModule(load).TranslateTitles;
  return <Shown {...props} />;
}

const page = <View style={{ flex: 1, backgroundColor: C.bg }} />;

export function EditableOutline(props: ComponentProps<typeof MapEdit.EditableOutline>) {
  return <Suspense fallback={<OutlineFolders {...props} />}><LoadedOutline {...props} /></Suspense>;
}

export function AddBook(props: ComponentProps<typeof MapEdit.AddBook>) {
  return <Suspense fallback={null}><LoadedAddBook {...props} /></Suspense>;
}

export function ArrangeOutline(props: ComponentProps<typeof MapEdit.ArrangeOutline>) {
  return <Suspense fallback={page}><LoadedArrange {...props} /></Suspense>;
}

export function TranslateTitles(props: ComponentProps<typeof MapEdit.TranslateTitles>) {
  return <Suspense fallback={page}><LoadedTitles {...props} /></Suspense>;
}
