// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Routes an app adds to its API (D-420): app.yaml says who may call one, what it takes and what it
 * gives; its function stands in hooks/_routes.ts. What they take and give are fields of the spec.
 */
import { parseFields, type ParsedField, type ParsedObject } from './load-fields.js';
import type { Diagnostic } from './diagnostics.js';
import type { AppInput, FieldInput, RouteInput } from './schema.js';
import type { SourceFile } from './source.js';
import { didYouMean, isPlainObject } from './util.js';

/** Where they are, after /api/v1: never the name of an object or of a route of the platform. */
export const ROUTE_PREFIX = '/_app';
/** Rows one answer of a route with `many` may have. */
export const ROUTE_ROWS = 5000;

export const ROUTE_TYPES = [
  'text',
  'longtext',
  'int',
  'decimal',
  'money',
  'bool',
  'date',
  'datetime',
  'select',
  'multiselect',
  'link',
] as const;
/** What says how a value looks; the rest is about storing and showing it. */
const VALUE_KEYS = [
  'type',
  'label',
  'description',
  'required',
  'default',
  'max_length',
  'pattern',
  'pattern_message',
  'format',
  'min',
  'max',
  'gt',
  'lt',
  'precision',
  'scale',
  'options',
  'to',
];

export interface ParsedRoute {
  name: string;
  def: RouteInput;
  takes: ParsedField[];
  gives: ParsedField[];
}

/** RT001: no function; RT002: a function no route names; RT003: what it takes or gives. */
export function parseRoutes(
  { src, def }: { src: SourceFile; def: AppInput },
  objects: readonly ParsedObject[],
  exportsByFile: ReadonlyMap<string, ReadonlySet<string>>,
  file: { path: string; text: string } | undefined,
): { routes: ParsedRoute[]; diagnostics: Diagnostic[] } {
  const own = exportsByFile.get(':_routes') ?? new Set<string>();
  const known = new Set([...own, ...(exportsByFile.get(':_shared') ?? [])]);
  const targets = [...objects.map((o) => o.def.object), 'user'];
  const fields = (route: string, key: 'takes' | 'gives', raw: Record<string, unknown>) => {
    const good: Record<string, unknown> = {};
    for (const [n, v] of Object.entries(raw)) {
      const at = ['routes', route, key, n];
      const type = typeof v === 'string' ? v : isPlainObject(v) ? v['type'] : undefined;
      const extraKey = isPlainObject(v)
        ? Object.keys(v).find((k) => !VALUE_KEYS.includes(k))
        : undefined;
      if (type === 'table' || type === 'attachment')
        src.diag('RT003', at, `a route ${key} no ${type}`, {
          hint:
            type === 'table'
              ? 'several rows: many: true on the route, or write them with its object'
              : 'files go to a record: POST /api/v1/<object>/<id>/files/<field>',
        });
      else if (extraKey !== undefined && typeof type === 'string')
        src.diag('RT003', [...at, extraKey], `'${extraKey}' says nothing in a route`, {
          key: true,
          hint: didYouMean(extraKey, VALUE_KEYS) ?? `keys: ${VALUE_KEYS.join(', ')}`,
        });
      else if (isPlainObject(v) && typeof v['default'] === 'string' && v['default'].startsWith('='))
        src.diag('RT003', [...at, 'default'], 'a route takes no default that is worked out', {
          hint: 'give a value, or work it out in the function',
        });
      else if (isPlainObject(v) && key === 'gives' && v['default'] !== undefined)
        src.diag('RT003', [...at, 'default'], 'what a route gives has no default', { key: true });
      else good[n] = v;
    }
    const parsed = parseFields(src, good, ['routes', route, key], true, true);
    for (const f of parsed) {
      const { to } = f.def as FieldInput & { to?: string };
      if (to !== undefined && !targets.includes(to))
        src.diag('RT003', [...f.path, 'to'], `there is no object '${to}'`, {
          hint: didYouMean(to, targets),
        });
    }
    return parsed;
  };
  // Also of one that is not read because something else is wrong with it.
  const raw = isPlainObject(src.data) ? src.data['routes'] : undefined;
  const used = new Set(
    Object.entries(isPlainObject(raw) ? raw : {}).map(([name, r]) =>
      isPlainObject(r) && typeof r['hook'] === 'string' ? r['hook'] : name,
    ),
  );
  const routes = Object.entries(def.routes ?? {}).map(([name, r]): ParsedRoute => {
    const hook = r.hook ?? name;
    if (!known.has(hook))
      src.diag(
        'RT001',
        r.hook === undefined ? ['routes', name] : ['routes', name, 'hook'],
        `function '${hook}' is not exported by hooks/_routes.ts or hooks/_shared.ts`,
        {
          key: r.hook === undefined,
          hint:
            didYouMean(hook, known) ??
            `add 'export async function ${hook}(ctx, takes) {...}' to hooks/_routes.ts`,
        },
      );
    r.roles.forEach((role, i) => {
      if (def.roles && !def.roles.includes(role))
        src.diag(
          'SD036',
          ['routes', name, 'roles', i],
          `role '${role}' is not declared in app.yaml`,
          {
            hint: didYouMean(role, def.roles) ?? `roles: ${def.roles.join(', ')}`,
          },
        );
    });
    return {
      name,
      def: r,
      takes: fields(name, 'takes', r.takes ?? {}),
      gives: fields(name, 'gives', r.gives ?? {}),
    };
  });
  const diagnostics = [...own]
    .filter((fn) => !used.has(fn))
    .map((fn): Diagnostic => {
      const lines = (file?.text ?? '').split('\n');
      const at = lines.findIndex((l) => new RegExp(`^export\\b.*\\b${fn}\\b`).test(l));
      return {
        file: file?.path ?? 'hooks/_routes.ts',
        line: at + 1 || 1,
        col: 1,
        code: 'RT002',
        message: `'${fn}' is exported, but no route of app.yaml names it`,
        hint: `add it to routes: in app.yaml, or write it without 'export'`,
      };
    });
  return { routes, diagnostics };
}
