// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * HK005 (faz-39/01, D-374): compiles hooks/*.ts in memory against the fields of the spec, so that a
 * name or a value the app does not have is told where it is written. It needs no tsconfig, no install and
 * no types file: a hook without types gets those of its object, and is told of wrong names only.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { didYouMean, HOOK_TYPES, hookTypes, type Diagnostic, type SpecModel } from '@specdesk/spec';
import ts from 'typescript';

const CORE = '@specdesk/core';
/** `Objects` in a file that does not import them. */
const typesOf = (object: string | undefined) => {
  const [m, o] = object === undefined ? ['Any', 'keyof M & string'] : ['Objects', `'${object}'`];
  return `import type { Objects } from './_types.d.ts';
import type * as C from '${CORE}/real';
export * from '${CORE}/real';
type Any = Record<string, C.Doc>;
export type HookContext<M = ${m}, O extends keyof M & string = ${o}> = string extends keyof M
  ? Omit<C.HookContext, 'records'> & { records: C.HookRecords<Objects> }
  : C.HookContext<M, O>;
export type HookDoc<M = ${m}, O extends keyof M & string = ${o}> = C.HookDoc<M, O>;
export type JobContext<M = Objects> = C.JobContext<M>;
export type RouteContext<M = Objects> = C.RouteContext<M>;
export type AskContext<M = Objects> = C.AskContext<M>;
export type HookRecords<M = Objects> = C.HookRecords<M>;
`;
};

const OPTIONS: ts.CompilerOptions = {
  noEmit: true,
  strict: true,
  target: ts.ScriptTarget.ES2023,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  allowImportingTsExtensions: true,
  skipLibCheck: true,
  // `fetch` and `URL` of a job; nothing of the machine is installed here.
  lib: ['lib.es2023.d.ts', 'lib.dom.d.ts'],
  types: [],
};

/** What only a hook that names the types is told: empty values, wrong kinds, missing types. */
const NAMES = new Set([2339, 2551, 2353, 2561, 2820, 2367, 2678, 2345, 7053, 2322, 2769]);
/** Modules and globals of Node.js, which are not here. */
const NOT_HERE = new Set([2307, 2580, 2591, 7016, 1259, 1192]);

/** The hook files of an app, without its types and tests. */
const hookFiles = (dir: string, overrides: Record<string, string>): string[] => {
  const at = join(dir, 'hooks');
  const names = existsSync(at) ? readdirSync(at) : [];
  const all = new Set([...names.map((n) => join(at, n)), ...Object.keys(overrides)]);
  return [...all].filter(
    (f) => dirname(f) === at && f.endsWith('.ts') && !/\.(?:d|test|spec)\.ts$/.test(f),
  );
};

/** Files read once: the library does not change while the program runs. */
const parsed = new Map<string, ts.SourceFile | undefined>();

export function checkHookNames(
  dir: string,
  model: SpecModel,
  overrides: Record<string, string> = {},
): Diagnostic[] {
  const files = hookFiles(dir, overrides);
  if (!files.length) return [];
  const hooks = resolve(dir, 'hooks');
  const own = new Map<string, string>([[resolve(dir, HOOK_TYPES), hookTypes(model)]]);
  for (const f of files) own.set(resolve(f), overrides[f] ?? readFileSync(f, 'utf8'));
  const names = new Set(model.objects.map((o) => o.name));
  const core = coreTypes();
  if (core === undefined) return [];
  const shim = (file: string) => {
    const object = basename(file, '.ts');
    const at = join(hooks, names.has(object) ? `_core_${object}.d.ts` : '_core.d.ts');
    if (!own.has(at)) own.set(at, typesOf(names.has(object) ? object : undefined));
    return at;
  };

  const host = ts.createCompilerHost(OPTIONS);
  const read = host.getSourceFile.bind(host);
  host.fileExists = (f) => own.has(resolve(f)) || ts.sys.fileExists(f);
  host.readFile = (f) => own.get(resolve(f)) ?? ts.sys.readFile(f);
  host.getSourceFile = (f, lang) => {
    const text = own.get(resolve(f));
    if (text !== undefined) return ts.createSourceFile(f, text, lang, true);
    if (resolve(f).startsWith(hooks + sep)) return read(f, lang);
    if (!parsed.has(f)) parsed.set(f, read(f, lang));
    return parsed.get(f);
  };
  host.resolveModuleNameLiterals = (literals, from) =>
    literals.map(({ text }) => {
      let to: string | undefined;
      if (text === CORE && dirname(resolve(from)) === hooks) to = shim(from);
      else if (text === `${CORE}/real` || text === CORE) to = core.core;
      else if (text === '@specdesk/spec') to = core.spec;
      else if (text.startsWith('.')) {
        const at = resolve(dirname(from), text);
        to = [at.replace(/\.js$/, '.d.ts'), at, `${at}.ts`].find((x) => host.fileExists(x));
      }
      return {
        resolvedModule:
          to === undefined
            ? undefined
            : {
                resolvedFileName: to,
                extension: to.endsWith('.d.ts') ? ts.Extension.Dts : ts.Extension.Ts,
              },
      };
    });

  const program = ts.createProgram({ rootNames: files, options: OPTIONS, host });
  const out: Diagnostic[] = [];
  for (const file of files) {
    const source = program.getSourceFile(file);
    if (!source) continue;
    out.push(...oneLanguage(source, file, model.app.languages ?? []));
    const typed = /\bfrom\s*['"]\.\/_types\b/.test(source.text);
    for (const d of program.getSemanticDiagnostics(source)) {
      if (d.start === undefined || NOT_HERE.has(d.code)) continue;
      const text = ts.flattenDiagnosticMessageText(d.messageText, '\n');
      const said = say(text, model);
      if (!typed && !(NAMES.has(d.code) && said.named)) continue;
      const at = source.getLineAndCharacterOfPosition(d.start);
      out.push({
        file,
        line: at.line + 1,
        col: at.character + 1,
        code: 'HK005',
        message: said.message,
        ...(said.hint ? { hint: said.hint } : {}),
      });
    }
  }
  return out;
}

/** IN001 for what a hook says to people in some languages of the app only (faz-39/02b). */
function oneLanguage(source: ts.SourceFile, file: string, langs: readonly string[]): Diagnostic[] {
  const out: Diagnostic[] = [];
  if (langs.length < 2) return out;
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const call = node.expression.name.text;
      const text = node.arguments[call === 'fail' ? 2 : call === 'notify' ? 1 : -1];
      const said =
        text && ts.isObjectLiteralExpression(text)
          ? text.properties.every((p) => ts.isPropertyAssignment(p))
            ? text.properties.map((p) => p.name!.getText(source).replace(/['"]/g, ''))
            : langs
          : text && (ts.isStringLiteralLike(text) || ts.isTemplateExpression(text))
            ? langs.slice(0, 1)
            : langs;
      const missing = langs.filter((l) => !said.includes(l));
      if (missing.length) {
        const at = source.getLineAndCharacterOfPosition(text!.getStart(source));
        out.push({
          file,
          line: at.line + 1,
          col: at.character + 1,
          code: 'IN001',
          message: `the text of ctx.${call} has no '${missing.join("', '")}' text`,
          hint: `write one for each language: { ${langs.map((l) => `${l}: '...'`).join(', ')} }`,
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

/** Where the types of the platform lie: beside the code this command line runs. */
function coreTypes(): { core: string; spec: string } | undefined {
  const require = createRequire(import.meta.url);
  const of = (name: string) => require.resolve(name).replace(/\.js$/, '.d.ts');
  const at = { core: of(CORE), spec: of('@specdesk/spec') };
  return existsSync(at.core) ? at : undefined;
}

/** Texts of a union as the compiler prints it: `"open" | "paid"`. */
const texts = (type: string): string[] => [...type.matchAll(/"([^"]*)"/g)].map((m) => m[1]!);
const listed = (all: readonly string[]) =>
  all.length > 8 ? `${all.slice(0, 8).join(', ')}, ...` : all.join(', ');

/** The words of the compiler in ours; `named` when a name or a value is one the app does not have. */
function say(text: string, model: SpecModel): { message: string; hint?: string; named: boolean } {
  const first = text.split('\n')[0]!;
  const wrong = (name: string, all: readonly string[], what: string) => {
    const near = didYouMean(name, all);
    return { message: `'${name}' is not ${what}`, named: true, ...(near ? { hint: near } : {}) };
  };
  // `Loan`, `Draft<Loan>`, `HookInput<LoanLines>`: by the interfaces of the types file.
  const fieldsOf = (type: string): { of: string; fields: string[] } | undefined => {
    for (const o of model.objects)
      for (const [of, fields] of [
        [o.name, o.fields] as const,
        ...o.fields.flatMap((f) =>
          f.type === 'table' ? [[`${o.name}.${f.name}`, f.fields ?? []] as const] : [],
        ),
      ]) {
        const name = of.replace(/(?:^|[_.])+([a-z0-9])/g, (_, c: string) => c.toUpperCase());
        if (new RegExp(`\\b${name}_?\\b`).test(type))
          return { of, fields: fields.map((f) => f.name) };
      }
    return undefined;
  };
  const missing =
    /^Property '([^']+)' does not exist on type '(.+?)'\.(?: Did|$)/.exec(first) ??
    /'"([^"]+)"' can't be used to index type '(.+)'/.exec(first) ??
    /'([^']+)' does not exist in type '(.+?)'\.?(?: Did|$)/.exec(first);
  if (missing) {
    const o = fieldsOf(missing[2]!);
    if (o) return wrong(missing[1]!, o.fields, `a field of ${o.of}`);
    // `{ filter: { nme: .. } }`: the type spells out every field.
    const keys = [...missing[2]!.matchAll(/(\w+)\??:/g)].map((m) => m[1]!);
    const guess = model.objects.find((x) => x.fields.some((f) => keys.includes(f.name)));
    if (guess)
      return wrong(
        missing[1]!,
        guess.fields.map((f) => f.name),
        `a field of ${guess.name}`,
      );
  }
  // Every line: the first of an overload or of a nested value says only that something is wrong.
  for (const line of text.split('\n')) {
    const m =
      /(?:Argument of type|Type) '"([^"]+)"' is not assignable to (?:parameter of )?type '(.+?)'\.?(?: Did|$)/.exec(
        line,
      );
    const all = m ? texts(m[2]!) : [];
    if (m && all.length) return wrong(m[1]!, all, `one of ${listed(all)}`);
  }
  // The types of `ctx` name the objects or the fields by a name of their own.
  const by = /Argument of type '"([^"]+)"' is not assignable to parameter of type '(.+)'/.exec(
    first,
  );
  if (by) {
    // Only the name of a step has no value left, where the object has no workflow.
    if (by[2] === 'never')
      return { message: `'${by[1]!}' is not a step: the object has no workflow`, named: true };
    const o = fieldsOf(by[2]!);
    if (/^FieldPath</.test(by[2]!) && o) return wrong(by[1]!, o.fields, `a field of ${o.of}`);
    if (/^(?:Name<|keyof )/.test(by[2]!))
      return wrong(
        by[1]!,
        model.objects.map((x) => x.name),
        'an object of the app',
      );
  }
  const never = /because the types '(.+)' and '(.+)' have no overlap/.exec(first);
  if (never) {
    const [a, b] = [texts(never[1]!), texts(never[2]!)];
    const [one, all] = b.length === 1 ? [b[0]!, a] : [a[0], b];
    if (one !== undefined && all.length) return wrong(one, all, `one of ${listed(all)}`);
  }
  const case_ = /^Type '"([^"]+)"' is not comparable to type '(.+)'/.exec(first);
  if (case_) {
    const all = texts(case_[2]!);
    if (all.length) return wrong(case_[1]!, all, `one of ${listed(all)}`);
  }
  return { message: first.slice(0, 200).replace(/\.$/, ''), named: false };
}
