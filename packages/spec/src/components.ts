// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * App components (faz-12/04a): `components/<name>.ts` declares `props` and `text`, and
 * `components/<name>.tsx` the React view. The spec reads them as text (no import), so
 * `check` works without running app code; the props object must be a literal of type strings.
 */
import { didYouMean } from './util.js';
import type { Diagnostic } from './diagnostics.js';

export const PROP_TYPES = ['string', 'number', 'boolean', 'object', 'string[]'] as const;
export type PropType = (typeof PROP_TYPES)[number];

export interface PropSpec {
  type: PropType;
  optional: boolean;
}

/** A component the app defines, as `check` reads it. */
export interface ComponentInfo {
  name: string;
  /** components/<name>.ts */
  path: string;
  props: Record<string, PropSpec>;
  /** Exports `data(props)`: the records it reads. */
  data: boolean;
  /** components/<name>.tsx exists. */
  view: boolean;
  /** `export const edits`: the field types it edits as a widget (D-324). */
  edits?: string[];
  /** `export const writes`: the objects it changes, by name or by a prop that names one (D-417). */
  writes?: string[];
  /** `export const calls`: the routes of the app it asks (D-421). */
  calls?: string[];
}

/** Field types a widget can edit; files and tables have editors of their own. */
export const EDITED_TYPES = [
  'text',
  'longtext',
  'select',
  'multiselect',
  'bool',
  'int',
  'decimal',
  'money',
  'date',
  'datetime',
  'link',
] as const;

export const COMPONENT_FILE = /(?:^|[\\/])components[\\/]([A-Za-z0-9_]+)\.(tsx?)$/;
const NAME = /^[a-z][a-z0-9_]*$/;

const lineAt = (text: string, index: number) => text.slice(0, index).split('\n').length;

function exported(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(
    /^export\s+(?:async\s+)?(?:function\s*\*?|const|let)\s+([A-Za-z_][A-Za-z0-9_]*)/gm,
  ))
    out.add(m[1]!);
  return out;
}

/** The `export const props = {...}` literal: `name: 'type'` entries, one level deep. */
function propsOf(
  text: string,
): { props: Record<string, PropSpec> } | { error: string; line: number } {
  const m = /^export\s+const\s+props\s*(?::[^=]+)?=\s*\{/m.exec(text);
  if (!m) return { error: "no 'export const props = {...}'", line: 1 };
  const start = m.index + m[0].length;
  const end = text.indexOf('}', start);
  const line = lineAt(text, m.index);
  if (end < 0) return { error: 'props has no closing brace', line };
  const body = text
    .slice(start, end)
    .replace(/\/\/[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  const props: Record<string, PropSpec> = {};
  for (const raw of body.split(/[,\n]/)) {
    const entry = raw.trim();
    if (!entry) continue;
    const e = /^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(['"])([^'"]+)\2$/.exec(entry);
    if (!e) return { error: `props entry '${entry}' is not name: 'type'`, line };
    const optional = e[3]!.endsWith('?');
    const type = optional ? e[3]!.slice(0, -1) : e[3]!;
    if (!(PROP_TYPES as readonly string[]).includes(type))
      return {
        error: `prop '${e[1]}' has unknown type '${e[3]}'; it can be ${PROP_TYPES.join(', ')}, with ? when optional`,
        line,
      };
    props[e[1]!] = { type: type as PropType, optional };
  }
  return { props };
}

/** The `export const edits = [...]` literal; undefined when there is none. */
function editsOf(text: string): { edits?: string[] } | { error: string; line: number } {
  const m = /^export\s+const\s+edits\b[^=\n]*=\s*/m.exec(text);
  if (!m) return {};
  const line = lineAt(text, m.index);
  const list = /^\[([^\]]*)\]/.exec(text.slice(m.index + m[0].length));
  const items = list?.[1]!
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  if (!items?.length || items.some((x) => !/^(['"])\w+\1$/.test(x)))
    return { error: "edits is not a list of field types, e.g. ['text']", line };
  const edits = items.map((x) => x.slice(1, -1));
  const wrong = edits.find((x) => !(EDITED_TYPES as readonly string[]).includes(x));
  return wrong === undefined
    ? { edits }
    : { error: `edits names '${wrong}'; it can be ${EDITED_TYPES.join(', ')}`, line };
}

/** The literal of `export const writes|calls = [...]`; undefined when there is none. */
function namesOf<K extends 'writes' | 'calls'>(
  text: string,
  key: K,
  what: string,
): { [P in K]?: string[] } | { error: string; line: number } {
  const m = new RegExp(`^export\\s+const\\s+${key}\\b[^=\\n]*=\\s*`, 'm').exec(text);
  if (!m) return {};
  const list = /^\[([^\]]*)\]/.exec(text.slice(m.index + m[0].length));
  const items = list?.[1]!
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  return !items?.length || items.some((x) => !/^(['"])\w+\1$/.test(x))
    ? { error: `${key} is not a list of ${what}`, line: lineAt(text, m.index) }
    : ({ [key]: items.map((x) => x.slice(1, -1)) } as { [P in K]?: string[] });
}

/** Components of an app from its components/ files, with CM002 for broken ones. */
export function readComponents(sources: readonly { path: string; text: string }[]): {
  components: Map<string, ComponentInfo>;
  diagnostics: Diagnostic[];
} {
  const components = new Map<string, ComponentInfo>();
  const diagnostics: Diagnostic[] = [];
  const bad = (file: string, line: number, message: string, hint: string) =>
    diagnostics.push({ file, line, col: 1, code: 'CM002', message, hint });
  const files = sources
    .map((s) => ({ ...s, m: COMPONENT_FILE.exec(s.path) }))
    .filter((s) => s.m !== null);
  const views = new Set(files.filter((f) => f.m![2] === 'tsx').map((f) => f.m![1]!));
  for (const f of files) {
    const name = f.m![1]!;
    if (f.m![2] === 'tsx') {
      if (!files.some((g) => g.m![1] === name && g.m![2] === 'ts'))
        bad(
          f.path,
          1,
          `component '${name}' has a view but no components/${name}.ts`,
          'add components/<name>.ts with props and text (the text form of every screen)',
        );
      continue;
    }
    if (!NAME.test(name)) {
      bad(
        f.path,
        1,
        `component name '${name}' is not snake_case`,
        'rename the file, e.g. order_steps.ts',
      );
      continue;
    }
    const names = exported(f.text);
    if (!names.has('text')) {
      bad(
        f.path,
        1,
        `component '${name}' does not export text`,
        'export function text(props, data, ctx): string — what render --text prints',
      );
      continue;
    }
    const p = propsOf(f.text);
    if ('error' in p) {
      bad(
        f.path,
        p.line,
        p.error,
        "e.g. export const props = { object: 'object', limit: 'number?' }",
      );
      continue;
    }
    const e = editsOf(f.text);
    if ('error' in e) {
      bad(f.path, e.line, e.error, "e.g. export const edits = ['text'] as const");
      continue;
    }
    const w = namesOf(f.text, 'writes', "objects, e.g. ['order']");
    if ('error' in w) {
      bad(f.path, w.line, w.error, "e.g. export const writes = ['order'] as const");
      continue;
    }
    const c = namesOf(f.text, 'calls', "routes, e.g. ['free_rooms']");
    if ('error' in c) {
      bad(f.path, c.line, c.error, "e.g. export const calls = ['free_rooms'] as const");
      continue;
    }
    components.set(name, {
      name,
      path: f.path,
      props: p.props,
      data: names.has('data'),
      view: views.has(name),
      ...e,
      ...w,
      ...c,
    });
  }
  return { components, diagnostics };
}

/** SG001 for signals a component names that the app does not have (D-332). */
export function checkAsked(
  sources: readonly { path: string; text: string }[],
  signals: readonly string[],
): Diagnostic[] {
  return sources.flatMap(({ path: file, text }) =>
    text.split('\n').flatMap((row, i) =>
      /^\s*(\/\/|\/?\*)/.test(row)
        ? []
        : [...row.matchAll(/\b(?:useSignal\(\s*|signal:\s*)(['"])(\w+)\1/g)]
            .filter((m) => !signals.includes(m[2]!))
            .map((m) => ({
              file,
              line: i + 1,
              col: m.index + 1,
              code: 'SG001' as const,
              message: `unknown signal '${m[2]!}'`,
              hint:
                didYouMean(m[2]!, signals) ??
                (signals.length
                  ? `signals: ${signals.join(', ')}`
                  : 'app.yaml has no `signals` yet'),
            })),
    ),
  );
}

/** CM005 for objects and routes a component reaches by a name the app does not have (D-417, D-421). */
export function checkReached(
  sources: readonly { path: string; text: string }[],
  components: ReadonlyMap<string, ComponentInfo>,
  objects: readonly string[],
  /** Method by name. */
  routes: ReadonlyMap<string, 'get' | 'post'> = new Map(),
): Diagnostic[] {
  const out: Diagnostic[] = [];
  const routeHint = (name: string) =>
    didYouMean(name, [...routes.keys()]) ??
    (routes.size ? `routes: ${[...routes.keys()].join(', ')}` : 'app.yaml has no `routes` yet');
  const list = (of: readonly string[] = [], name: string) =>
    `[${[...of, name].map((x) => `'${x}'`).join(', ')}] as const`;
  for (const { path: file, text } of sources) {
    const comp = components.get(COMPONENT_FILE.exec(file)?.[1] ?? '');
    const tell = (index: number, message: string, hint: string) => {
      const line = lineAt(text, index);
      const col = index - text.lastIndexOf('\n', index - 1);
      out.push({ file, line, col, code: 'CM005', message, hint });
    };
    const known = (name: string) =>
      didYouMean(name, objects) ?? `objects: ${objects.join(', ') || 'none'}`;
    if (comp && file === comp.path)
      for (const name of comp.writes ?? [])
        if (!objects.includes(name) && comp.props[name]?.type !== 'object')
          tell(
            text.search(/^export\s+const\s+writes\b/m),
            `writes names '${name}', no object`,
            known(name),
          );
    if (comp && file === comp.path)
      for (const name of comp.calls ?? [])
        if (!routes.has(name))
          tell(
            text.search(/^export\s+const\s+calls\b/m),
            `calls names '${name}', no route`,
            routeHint(name),
          );
    const comment = (index: number) =>
      /^\s*(\/\/|\/?\*)/.test(text.slice(text.lastIndexOf('\n', index - 1) + 1, index + 1));
    for (const m of text.matchAll(/\b(useRoute|useCall)(?:<[^()]*>)?\(\s*(['"])(\w+)\2/g)) {
      if (comment(m.index)) continue;
      const name = m[3]!;
      const method = routes.get(name);
      const other = m[1] === 'useRoute' ? 'useCall' : 'useRoute';
      if (!method) tell(m.index, `unknown route '${name}'`, routeHint(name));
      else if ((method === 'get') !== (m[1] === 'useRoute'))
        tell(
          m.index,
          `route ${name} has method: ${method}, which ${m[1]!} does not ask`,
          `${other}('${name}')`,
        );
      else if (comp && !comp.calls?.includes(name))
        tell(
          m.index,
          `component '${comp.name}' calls ${name} and does not say so`,
          `export const calls = ${list(comp.calls, name)}; in components/${comp.name}.ts`,
        );
    }
    for (const m of text.matchAll(
      /\b(useRecords|useRecord|useActions)\(\s*(['"])(\w+)\2|<Steps\b[^>]*?\bobject=(['"])(\w+)\4/g,
    )) {
      if (comment(m.index)) continue;
      const name = m[3] ?? m[5]!;
      if (!objects.includes(name)) tell(m.index, `unknown object '${name}'`, known(name));
      else if (comp && (m[1] === 'useActions' || !m[1]) && !comp.writes?.includes(name))
        tell(
          m.index,
          `component '${comp.name}' changes ${name} and does not say so`,
          `export const writes = ${list(comp.writes, name)}; in components/${comp.name}.ts`,
        );
    }
  }
  return out;
}

/** Problems of block props against a component's declaration: [prop or '', message]. */
export function checkProps(
  spec: Record<string, PropSpec>,
  props: Record<string, unknown>,
  objects: { has(name: string): boolean },
): [string, string][] {
  const out: [string, string][] = [];
  for (const [k, v] of Object.entries(props)) {
    const s = spec[k];
    if (!s) {
      out.push([k, `unknown prop '${k}'; props: ${Object.keys(spec).join(', ') || 'none'}`]);
      continue;
    }
    const ok =
      s.type === 'string[]'
        ? Array.isArray(v) && v.every((x) => typeof x === 'string')
        : s.type === 'object'
          ? typeof v === 'string'
          : typeof v === s.type;
    if (!ok)
      out.push([k, `prop '${k}' must be ${s.type === 'object' ? 'an object name' : s.type}`]);
    else if (s.type === 'object' && !objects.has(v as string))
      out.push([k, `unknown object '${String(v)}' in prop '${k}'`]);
  }
  for (const [k, s] of Object.entries(spec))
    if (!s.optional && !(k in props)) out.push(['', `missing prop '${k}' (${s.type})`]);
  return out;
}
