// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Specs nobody wrote by hand, for tests of the migration (faz-38/04, D-369): a few objects and
 * fields with names from small pools, so that two of them share some and differ in others. The names
 * are chosen to be awkward together: `a` with `b_x` and `a_b` with `x` ask for the same index name.
 */
import { loadSpec, type SpecModel } from '@specdesk/spec';
import * as fc from 'fast-check';

const OBJECTS = ['a', 'b', 'a_b', 'a_record'];
const FIELDS = ['x', 'y', 'b_x', 'name'];
/** Types two of which can be unique together. */
const TOGETHER = new Set(['text', 'int', 'decimal', 'bool', 'date', 'datetime', 'select', 'link']);
const STATES = ['s1', 's2', 's3'];

export interface AnyField {
  name: string;
  renamed_from?: string;
  /** What stands in the YAML besides `renamed_from`; a link has the number of an object. */
  def: Record<string, unknown>;
  link?: number;
  rows?: AnyField[];
}
export interface AnyObject {
  name: string;
  renamed_from?: string;
  fields: AnyField[];
  together: boolean;
  workflow?: { states: string[]; amend: boolean };
}
export type AnySpec = AnyObject[];

/** Keys only where they say something, so that a small spec is also short to read. */
const flags = (...names: string[]) =>
  fc
    .tuple(...names.map((n) => fc.constantFrom({}, { [n]: true })))
    .map((all) => Object.assign({}, ...all) as Record<string, unknown>);
const maybe = (o: Record<string, unknown>) => fc.constantFrom({}, o);

const one = (...parts: fc.Arbitrary<Record<string, unknown>>[]) =>
  fc.tuple(...parts).map((all) => Object.assign({}, ...all) as Record<string, unknown>);
const kind = (type: string, ...more: fc.Arbitrary<Record<string, unknown>>[]) =>
  one(flags('required'), ...more).map((def) => ({ def: { type, ...def } }));

const options = fc.constantFrom(['o1'], ['o1', 'o2'], ["it's", 'o1']).map((o) => ({ options: o }));

const plain: fc.Arbitrary<Omit<AnyField, 'name'>> = fc.oneof(
  kind('text', flags('unique'), maybe({ max_length: 20 })),
  kind('longtext'),
  kind('int', flags('unique'), maybe({ min: 1 }), maybe({ default: 3 })),
  kind('decimal', fc.constantFrom({}, { precision: 10, scale: 2 }, { precision: 20, scale: 8 })),
  kind('money', maybe({ gt: 0 })),
  kind('bool', maybe({ default: true })),
  kind('date', flags('unique'), maybe({ default: 'today' })),
  kind('datetime', maybe({ default: 'now' })),
  kind('select', options),
  kind('multiselect', options),
  kind('attachment', flags('multiple')),
  fc
    .tuple(kind('link', flags('unique')), fc.nat({ max: OBJECTS.length }))
    .map(([k, link]): Omit<AnyField, 'name'> => ({ ...k, link })),
);

const named = <T extends object>(
  pool: string[],
  what: fc.Arbitrary<T>,
  size: { minLength: number; maxLength: number },
) =>
  fc
    .uniqueArray(
      fc.record({
        name: fc.constantFrom(...pool),
        renamed_from: fc.option(fc.constantFrom(...pool), { nil: undefined, freq: 2 }),
        what,
      }),
      { ...size, selector: (x) => x.name },
    )
    .map((list) =>
      list.map(({ name, renamed_from, what: w }) => ({
        name,
        ...(renamed_from === undefined || renamed_from === name ? {} : { renamed_from }),
        ...w,
      })),
    );

const field: fc.Arbitrary<Omit<AnyField, 'name'>> = fc.oneof(
  { weight: 8, arbitrary: plain },
  {
    weight: 1,
    arbitrary: named(FIELDS, plain, { minLength: 1, maxLength: 2 }).map((rows) => ({
      def: { type: 'table' },
      rows,
    })),
  },
);

export const anySpec: fc.Arbitrary<AnySpec> = named(
  OBJECTS,
  fc.record(
    {
      fields: named(FIELDS, field, { minLength: 1, maxLength: 4 }),
      together: fc.boolean(),
      workflow: fc.record({
        states: fc.subarray(STATES, { minLength: 2 }),
        amend: fc.boolean(),
      }),
    },
    { requiredKeys: ['fields', 'together'] },
  ),
  { minLength: 1, maxLength: 3 },
);

/** The files of a spec, as somebody would write them. */
export function specFiles(spec: AnySpec): { path: string; text: string }[] {
  const names = spec.map((o) => o.name);
  const line = (f: AnyField): string => {
    const def = {
      ...f.def,
      ...(f.link === undefined ? {} : { to: [...names, 'user'][f.link % (names.length + 1)] }),
      ...(f.renamed_from === undefined ? {} : { renamed_from: f.renamed_from }),
      ...(f.rows ? { fields: '@' } : {}),
    };
    const rows = f.rows?.map(line).join(', ');
    return `${f.name}: ${JSON.stringify(def).replace('"@"', () => `{ ${rows} }`)}`;
  };
  return [
    { path: 'app.yaml', text: 'app: any\nroles: [boss]\ncurrency: EUR\n' },
    ...spec.map((o) => {
      const both = o.fields
        .filter((f) => TOGETHER.has(f.def['type'] as string) && !f.def['unique'])
        .map((f) => f.name);
      const states = o.workflow?.states ?? [];
      const steps = states.slice(1).map((s, i) => `go_${s}: { from: ${states[i]}, to: ${s} }`);
      return {
        path: `objects/${o.name}.yaml`,
        text: [
          `object: ${o.name}`,
          ...(o.renamed_from === undefined ? [] : [`renamed_from: ${o.renamed_from}`]),
          'fields:',
          ...o.fields.map((f) => `  ${line(f)}`),
          ...(o.workflow
            ? [
                `  state: { type: select, readonly: true, options: [${o.workflow.states.join(', ')}] }`,
                'workflow:',
                '  field: state',
                `  initial: ${states[0]}`,
                `  transitions: { ${steps.join(', ')} }`,
                ...(o.workflow.amend ? ['  amend: {}'] : []),
              ]
            : []),
          ...(o.together && both.length > 1 ? [`unique: [[${both.slice(0, 2).join(', ')}]]`] : []),
          'permissions: { boss: all }',
          '',
        ].join('\n'),
      };
    }),
  ];
}

export const specText = (spec: AnySpec): string =>
  specFiles(spec)
    .slice(1)
    .map((f) => f.text)
    .join('---\n')
    .trimEnd();

/** The model of a spec; throws when `specdesk check` would refuse it. */
export function modelOf(spec: AnySpec): SpecModel {
  const r = loadSpec(specFiles(spec));
  if (!r.model)
    throw new Error(
      `not a valid spec: ${r.diagnostics.map((d) => `${d.file}:${d.line} ${d.code} ${d.message}`).join('; ')}`,
    );
  return r.model;
}
