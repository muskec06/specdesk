// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * hooks/_types.d.ts: what the records of an app hold, for the compiler and the editor of who writes
 * hooks (faz-38/03, D-368). The server never reads it, so an app runs the same without it.
 */
import { AMEND_FIELDS } from './filter.js';
import type { Field, SpecModel } from './model.js';

/** Where it lies in an app folder. */
export const HOOK_TYPES = 'hooks/_types.d.ts';

const NOTE = `/**
 * What the records of this app hold. Written by \`specdesk types\`; do not edit.
 * Decimals and money are text ("12.50"), dates too; links are ids.
 */`;

/** Names this file uses for something else. */
const TAKEN = ['Objects', 'Routes', 'HookRecord', 'HookRow', 'FileRef'];

/** The whole file. */
export function hookTypes(model: SpecModel): string {
  const names = new Set(TAKEN);
  const nameOf = (of: string): string => {
    let n = of.replace(/(?:^|_)+([a-z0-9]|$)/g, (_, c: string) => c.toUpperCase());
    while (names.has(n)) n += '_';
    names.add(n);
    return n;
  };
  const objects = new Map(model.objects.map((o) => [o.name, nameOf(o.name)]));
  const imports = new Set<string>();
  const out: string[] = [];

  const typeOf = (f: Field, table: string | undefined): string => {
    switch (f.type) {
      case 'int':
        return 'number';
      case 'bool':
        return 'boolean';
      case 'select':
      case 'multiselect': {
        const one = f.options?.map((o) => JSON.stringify(o.value)).join(' | ') || 'string';
        return f.type === 'select' ? one : `(${one})[]`;
      }
      case 'attachment':
        imports.add('FileRef');
        return f.multiple ? 'FileRef[]' : 'FileRef';
      case 'table':
        return `${table}[]`;
      default:
        return 'string';
    }
  };
  const declare = (
    name: string,
    base: string,
    path: string,
    fields: readonly Field[],
    also: string[] = [],
    steps: readonly string[] = [],
  ): void => {
    imports.add(base);
    const known = steps.length ? `<${steps.map((s) => JSON.stringify(s)).join(' | ')}>` : '';
    const lines = [`export interface ${name} extends ${base}${known} {`, ...also];
    const tables: [string, string, readonly Field[]][] = [];
    for (const f of fields) {
      const table = f.type === 'table' ? nameOf(`${path}_${f.name}`) : undefined;
      if (table !== undefined) tables.push([table, `${path}_${f.name}`, f.fields ?? []]);
      // The platform works these out; what a hook sets there is lost.
      const own = f.computed !== undefined || f.rollup || f.live ? 'readonly ' : '';
      const none = f.required || f.type === 'table' ? '' : ' | null';
      lines.push(`  ${own}${f.name}: ${typeOf(f, table)}${none};`);
    }
    out.push([...lines, '}'].join('\n'));
    for (const [n, p, inner] of tables) declare(n, 'HookRow', p, inner);
  };
  for (const o of model.objects) {
    const also = o.workflow?.amend
      ? AMEND_FIELDS.map((f) => `  readonly ${f}: string | null;`)
      : [];
    const steps = o.workflow?.transitions.map((t) => t.name);
    declare(objects.get(o.name)!, 'HookRecord', o.name, o.fields, also, steps);
  }
  /**
   * What a function gets and gives: a value that may be missing is null there. Who calls it may leave
   * out what has a default.
   */
  const routes = (model.app.routes ?? []).map((r) => {
    const one = (of: 'takes' | 'gives' | 'sends', fields: readonly Field[]): string => {
      const gives = of === 'gives';
      const name = nameOf(`${r.name}_${of}`);
      const lines = fields.map((f) => {
        const must =
          of === 'sends'
            ? f.required && f.default === undefined
            : f.required || (!gives && f.default !== undefined);
        const type = typeOf(f, undefined);
        // An exact number is text; one worked out may be given as it is.
        const t = gives && (f.type === 'decimal' || f.type === 'money') ? 'string | number' : type;
        return `  ${f.name}${of !== 'takes' && !must ? '?' : ''}: ${t}${must ? '' : ' | null'};`;
      });
      out.push([`export interface ${name} {`, ...lines, '}'].join('\n'));
      return name;
    };
    const [takes, sends] = [one('takes', r.takes), one('sends', r.takes)];
    return `  ${r.name}: { takes: ${takes}; sends: ${sends}; gives: ${one('gives', r.gives)}${r.many ? '[]' : ''} };`;
  });
  return [
    `import type { ${[...imports].sort().join(', ')} } from '@specdesk/core';\n`,
    NOTE,
    [
      'export interface Objects {',
      ...[...objects].map(([name, type]) => `  ${name}: ${type};`),
      '}\n',
    ].join('\n'),
    ...(routes.length
      ? [
          [
            '/** What the functions of hooks/_routes.ts take and give, and what a view sends. */',
            'export interface Routes {',
            ...routes,
            '}\n',
          ].join('\n'),
        ]
      : []),
    ...out.map((x) => `${x}\n`),
  ].join('\n');
}

/** Whether a file says what the spec says; how it is laid out and its `//` lines do not count. */
export function sameTypes(a: string, b: string): boolean {
  const bare = (s: string) =>
    s
      .replace(/^\/\/.*$/gm, '')
      .replaceAll("'", '"')
      .replace(/([:=(])\s*\|/g, '$1')
      .replace(/[\s;]+/g, '');
  return bare(a) === bare(b);
}
