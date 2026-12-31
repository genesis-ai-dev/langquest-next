// Which words help mode can say: the catalog keys that can reach a help tooltip's name or explanation (`useHelpSpot`,
// `useHelpInfo`, `tell`, and the props `help`, `label`, `title`... of a part that has help). The weekly recording job
// (scripts/help-recordings.ts, docs/localization.md "Help audio") records those only: every string of the app would be
// about twice as much for each phone to download.
//
// It asks TypeScript what each part of the app gives its help, and walks back from there: from a hook's argument to the
// prop that holds it, to each place that writes that prop, until it meets a `t('some.key')`. Where the walk cannot
// follow (a key put together from pieces), a key whose own name says help counts too (saidByName).
import path from 'node:path';
import ts from 'typescript';
import type { Tree } from './help-audio';

const PLURAL = /_(zero|one|two|few|many|other)$/;
/** A key without its plural form: one form that help can say means that all of a language's forms are recorded. */
export const baseKey = (key: string) => key.replace(PLURAL, '');
/** `helps` holds the long help pages (screens/help), which a person reads: no play button says them. */
const saidByName = (key: string) => /help/i.test(key) && !/(^|\.)helps(\.|$)/.test(key);
/** The props that hold a part's help, and those that name the part beside them. */
const HELP_PROP = /^help$|Help$|^detail$/;
const SAID_PROP = /^help$|Help$|^detail$|^label$|Label$|^title$|^name$/;

/** May help say this key? `traced` is what helpKeys found. */
export const canSay = (traced: ReadonlySet<string>) => (key: string) => traced.has(baseKey(key)) || saidByName(key);

/** The keys, without plural forms, that can reach a help tooltip in the TypeScript project at `from`. `catalog` is the English one. */
export function helpKeys(from: string, catalog: Tree): Set<string> {
  const root = path.resolve(from);
  const config = ts.parseJsonConfigFileContent(ts.readConfigFile(path.join(root, 'tsconfig.json'), ts.sys.readFile).config, ts.sys, root);
  const program = ts.createProgram(config.fileNames, config.options);
  const checker = program.getTypeChecker();
  const files = program.getSourceFiles().filter((f) => f.fileName.startsWith(`${root}/`) && !f.fileName.includes('/node_modules/') && !f.isDeclarationFile && !/\.test\.tsx?$/.test(f.fileName));

  // ---- Every write: a prop, a parameter or a variable (its declaration), and the expressions written to it ----
  const writes = new Map<ts.Node, ts.Expression[]>();
  const written = (node: ts.Node) => writes.get(node) ?? [];
  const wrote = (node: ts.Node, value: ts.Expression) => { const list = writes.get(node); if (list) list.push(value); else writes.set(node, [value]); };
  const real = (s: ts.Symbol | undefined) => (s && s.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s);
  const wroteTo = (s: ts.Symbol | undefined, value: ts.Expression) => { for (const d of real(s)?.declarations ?? []) wrote(d, value); };
  const props = (type: ts.Type | undefined, name: string): ts.Symbol[] => {
    if (!type) return [];
    if (type.isUnionOrIntersection()) return type.types.flatMap((t) => props(t, name));
    const p = type.getProperty(name);
    return p ? [p] : [];
  };
  const valueOf = (a: ts.JsxAttribute): ts.Expression | undefined => (a.initializer && ts.isJsxExpression(a.initializer) ? a.initializer.expression : a.initializer as ts.Expression | undefined);
  const nameOf = (n: ts.Node) => n.getText().replace(/['"]/g, '');

  /** Where the walk starts: what each hook is given, and the help and the name of each part that has help. */
  const starts: ts.Expression[] = [];
  const visit = (n: ts.Node): void => {
    if (ts.isJsxAttribute(n)) {
      const value = valueOf(n);
      if (value) for (const p of props(checker.getContextualType(n.parent), nameOf(n.name))) wroteTo(p, value);
    }
    if (ts.isObjectLiteralExpression(n)) {
      const type = checker.getContextualType(n);
      for (const p of n.properties) {
        if (ts.isPropertyAssignment(p)) {
          for (const s of props(type, nameOf(p.name))) wroteTo(s, p.initializer);
          wroteTo(checker.getSymbolAtLocation(p.name), p.initializer);
        } else if (ts.isShorthandPropertyAssignment(p)) for (const s of props(type, p.name.text)) wroteTo(s, p.name);
      }
    }
    if (ts.isJsxAttributes(n) || ts.isObjectLiteralExpression(n)) {
      const given: [string, ts.Expression][] = [];
      for (const p of n.properties) {
        const value = ts.isJsxAttribute(p) ? valueOf(p) : ts.isPropertyAssignment(p) ? p.initializer : undefined;
        if (value && p.name) given.push([nameOf(p.name), value]);
      }
      if (given.some(([k]) => HELP_PROP.test(k))) for (const [k, v] of given) if (SAID_PROP.test(k)) starts.push(v);
    }
    if (ts.isVariableDeclaration(n) && n.initializer) wroteTo(checker.getSymbolAtLocation(n.name), n.initializer);
    if (ts.isCallExpression(n) || ts.isNewExpression(n)) {
      const to = checker.getResolvedSignature(n)?.declaration;
      const args = [...(n.arguments ?? [])];
      if (to && 'parameters' in to) args.forEach((a, i) => { const p = to.parameters[i]; if (p) wrote(p, a); });
      const called = n.expression.getText();
      if (/^(useHelpSpot|useHelpInfo)$/.test(called)) starts.push(...args.slice(0, 2));
      if (/(^|[.?])tell$/.test(called) && to?.getSourceFile().fileName.includes('/helpMode/')) starts.push(...args);
    }
    ts.forEachChild(n, visit);
  };
  files.forEach(visit);

  // ---- The walk back ----
  const keys = new Set<string>();
  const at = (key: string) => key.split('.').reduce<string | Tree | undefined>((t, k) => (typeof t === 'object' ? t[k] : undefined), catalog);
  /** A key itself, every key under it, or its plural forms. */
  const add = (key: string): void => {
    const here = at(key);
    if (typeof here === 'object') for (const k of Object.keys(here)) add(`${key}.${k}`);
    else keys.add(baseKey(key));
  };
  const literals = (t: ts.Type): string[] => (t.isUnion() ? t.types.flatMap(literals) : t.isStringLiteral() ? [t.value] : []);
  const returned = (f: ts.Node): ts.Expression[] => {
    const body = (f as { body?: ts.Node }).body;
    if (!body) return [];
    if (!ts.isBlock(body)) return [body as ts.Expression];
    const out: ts.Expression[] = [];
    const look = (x: ts.Node): void => {
      if (ts.isReturnStatement(x) && x.expression) out.push(x.expression);
      if (!ts.isFunctionLike(x)) ts.forEachChild(x, look);
    };
    look(body);
    return out;
  };
  const seen = new Set<ts.Node>();
  const walk = (e: ts.Node | undefined): void => {
    if (!e || seen.has(e)) return;
    seen.add(e);
    if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e) || ts.isSatisfiesExpression(e)) return walk(e.expression);
    if (ts.isConditionalExpression(e)) { walk(e.whenTrue); return walk(e.whenFalse); }
    if (ts.isBinaryExpression(e)) { walk(e.left); return walk(e.right); }
    if (ts.isArrowFunction(e) || ts.isFunctionExpression(e)) return returned(e).forEach(walk);
    if (ts.isCallExpression(e)) {
      if (/^(t|i18n\.t|tr)$/.test(e.expression.getText())) {
        if (e.arguments[0]) literals(checker.getTypeAtLocation(e.arguments[0])).forEach(add);
        return;
      }
      const to = checker.getResolvedSignature(e)?.declaration;
      if (to && !to.getSourceFile().isDeclarationFile) returned(to).forEach(walk);
      return;
    }
    if (ts.isElementAccessExpression(e)) {
      const held = checker.getSymbolAtLocation(ts.isPropertyAccessExpression(e.expression) ? e.expression.name : e.expression);
      for (const d of held?.declarations ?? []) for (const w of written(d)) if (ts.isObjectLiteralExpression(w)) for (const p of w.properties) if (ts.isPropertyAssignment(p)) walk(p.initializer);
      return;
    }
    if (!ts.isPropertyAccessExpression(e) && !ts.isIdentifier(e)) return;
    for (const d of real(checker.getSymbolAtLocation(ts.isPropertyAccessExpression(e) ? e.name : e))?.declarations ?? []) {
      if (ts.isBindingElement(d)) {
        for (const p of props(checker.getTypeAtLocation(d.parent), (d.propertyName ?? d.name).getText())) for (const pd of p.declarations ?? []) written(pd).forEach(walk);
        walk(d.initializer);
      }
      if (ts.isShorthandPropertyAssignment(d)) for (const v of checker.getShorthandAssignmentValueSymbol(d)?.declarations ?? []) written(v).forEach(walk);
      if (ts.isPropertyAssignment(d)) walk(d.initializer);
      written(d).forEach(walk);
    }
  };
  starts.forEach(walk);
  return keys;
}
