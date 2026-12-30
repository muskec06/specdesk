// SPDX-License-Identifier: AGPL-3.0-or-later
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadSpec } from '@specdesk/spec';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import {
  condFields,
  condOps,
  conditionsText,
  isComplete,
  linkedCondFields,
  offsetOf,
  parseConditions,
  refFields,
  withOffset,
  type CondField,
  type Syntax,
} from './conditions.js';
import { objectFields } from './object-editor.js';

const EXAMPLES = resolve(import.meta.dirname, '../../../../examples');

/** Every filter, rule and condition of the example apps, with the object it stands in. */
function found(): { file: string; syntax: Syntax; text: string; fields: CondField[] }[] {
  const out: ReturnType<typeof found> = [];
  for (const app of readdirSync(EXAMPLES))
    for (const dir of ['objects', 'views']) {
      let files: string[] = [];
      try {
        files = readdirSync(join(EXAMPLES, app, dir)).filter((f) => f.endsWith('.yaml'));
      } catch {
        continue;
      }
      for (const file of files) {
        const text = readFileSync(join(EXAMPLES, app, dir, file), 'utf8');
        const fields = dir === 'objects' ? condFields(objectFields(text).rows, 'en') : [];
        const walk = (n: unknown): void => {
          if (typeof n !== 'object' || n === null) return;
          for (const [k, v] of Object.entries(n)) {
            const query = ['filter', 'goal_filter', 'show_if', 'require_if', 'where'].includes(k);
            if (typeof v === 'string' && (query || k === 'if'))
              out.push({
                file: `${app}/${file}`,
                syntax: query ? 'query' : 'expr',
                text: v,
                fields,
              });
            else walk(v);
          }
        };
        walk(parse(text));
      }
    }
  return out;
}

describe('conditions (faz-19/03c)', () => {
  it('reads every filter of the examples and writes it back unchanged', () => {
    const all = found();
    expect(all.length).toBeGreaterThan(30);
    expect(new Set(all.map((x) => x.syntax))).toEqual(new Set(['query', 'expr']));
    for (const { file, syntax, text, fields } of all) {
      const list = parseConditions(text, syntax);
      expect(list, `${file}: ${text}`).toBeDefined();
      expect(list!.every(isComplete)).toBe(true);
      expect(conditionsText(list!, syntax, fields)).toBe(text);
      // Also when every condition is written anew.
      const fresh = list!.map(({ field, op, value }) => ({ field, op, value }));
      expect(conditionsText(fresh, syntax, fields)).toBe(text);
    }
  });

  it('keeps untouched conditions as written and encodes changed ones', () => {
    const list = parseConditions('name=a%20b&due[lt]=$now+4h', 'query')!;
    expect(list).toMatchObject([
      { field: 'name', op: 'eq', value: 'a b' },
      { field: 'due', op: 'lt', value: '$now+4h' },
    ]);
    const next = [list[0]!, { field: 'name', op: 'ne' as const, value: 'R&D 5% + x' }];
    const text = conditionsText(next, 'query', []);
    expect(text).toBe('name=a%20b&name[ne]=R%26D 5%25 %2B x');
    expect(parseConditions(text, 'query')![1]!.value).toBe('R&D 5% + x');
  });

  it('reads and writes the condition of a transition', () => {
    const fields: CondField[] = [
      { name: 'total', label: 'Total', type: 'money' },
      { name: 'limit', label: 'Limit', type: 'money' },
      { name: 'status', label: 'Status', type: 'select' },
      { name: 'paid', label: 'Paid', type: 'bool' },
      { name: 'due', label: 'Due', type: 'date' },
      { name: 'owner', label: 'Owner', type: 'link', to: 'user' },
    ];
    const text =
      'total >= -2.5 and total < limit and status != "a and b" and not paid and due <= today() and owner = $user and status != null';
    const list = parseConditions(text, 'expr')!;
    expect(list.map((c) => [c.field, c.op, c.value])).toEqual([
      ['total', 'gte', '-2.5'],
      ['total', 'lt', '{limit}'],
      ['status', 'ne', 'a and b'],
      ['paid', 'eq', 'false'],
      ['due', 'lte', '$today'],
      ['owner', 'eq', '$user'],
      ['status', 'null', 'false'],
    ]);
    expect(
      conditionsText(
        list.map(({ field, op, value }) => ({ field, op, value })),
        'expr',
        fields,
      ),
    ).toBe(text);
  });

  it('leaves what it cannot show to the text', () => {
    for (const x of [
      'total > 0 or paid',
      '(total > 0 and paid) and paid',
      'count(lines) > 0',
      'total > limit * 2',
      'total >',
    ])
      expect(parseConditions(x, 'expr'), x).toBeUndefined();
    for (const x of ['open', 'a[near]=1', 'a=1&&b'])
      expect(parseConditions(x, 'query')).toBeUndefined();
    expect(parseConditions(' ', 'query')).toEqual([]);
  });

  it('offers comparisons and fields that work', () => {
    const rows = objectFields(
      'fields: { customer: { type: link, to: customer }, contact: { type: link, to: contact }, n: { type: int }, m: { type: decimal, computed: n * 2 }, lines: { type: table, fields: {} } }',
    ).rows;
    const refs = refFields(rows, 'contact', 'en');
    expect(refs.map((r) => r.name)).toEqual(['customer', 'n']);
    const query = { syntax: 'query' as const, like: true, refs: [] };
    const link: CondField = { name: 'customer', label: 'C', type: 'link', to: 'customer' };
    expect(condOps(link, query)).toEqual(['null']);
    expect(condOps({ ...link, name: 'x' }, { ...query, refs })).toEqual(['eq', 'ne', 'null']);
    const text: CondField = { name: 't', label: 'T', type: 'text' };
    expect(condOps(text, query)).toContain('like');
    expect(condOps(text, { ...query, like: false })).not.toContain('like');
    expect(condOps(text, { ...query, syntax: 'expr' }, 'in')).toEqual(['eq', 'ne', 'null', 'in']);
    expect(condFields(rows, 'en').map((f) => f.name)).toContain('created_at');
    expect(isComplete({ field: 'a', op: 'in', value: '' })).toBe(false);
  });

  it('offers fields of linked records for a row rule, and people two links away (D-278)', () => {
    const { model } = loadSpec([
      { path: 'app.yaml', text: 'app: x\n' },
      {
        path: 'objects/trainer.yaml',
        text: 'object: trainer\nfields: { name: text, user: { type: link, to: user }, cv: attachment }\n',
      },
      {
        path: 'objects/session.yaml',
        text: 'object: session\nfields: { day: date, trainer: { type: link, to: trainer } }\n',
      },
    ]);
    const { rows } = objectFields(
      'fields: { session: { type: link, to: session }, owner: { type: link, to: user } }',
    );
    const fields = linkedCondFields(rows, model!.objects, 'en');
    expect(fields.map((f) => [f.name, f.label])).toEqual([
      ['session.day', 'Session → Day'],
      ['session.trainer', 'Session → Trainer'],
      ['session.trainer.user', 'Session → Trainer → User'],
    ]);
    const user = fields[2]!;
    expect(condOps(user, { syntax: 'query', like: false, refs: [] })).toEqual(['eq', 'ne', 'null']);
    const rule = 'session.trainer.user=$user';
    expect(conditionsText(parseConditions(rule, 'query')!, 'query', fields)).toBe(rule);
  });

  it('moves a time by hours, days or weeks', () => {
    expect(offsetOf('$now-4h')).toEqual({ base: '$now', n: -4, unit: 'h' });
    expect(offsetOf('$today')).toEqual({ base: '$today', n: 0, unit: 'd' });
    expect([withOffset('$now', -4, 'h'), withOffset('$today', 2, 'w')]).toEqual([
      '$now-4h',
      '$today+2w',
    ]);
    expect(withOffset('$today', 0, 'd')).toBe('$today');
    expect(offsetOf('$month-2')).toEqual({ base: '$month', n: -2, unit: '' });
    expect(withOffset('$month', -2, '')).toBe('$month-2');
    const kept = 'due[gte]=$month-1&due[lt]=$year+1';
    const read = parseConditions(kept, 'query')!.map(({ field, op, value }) => ({
      field,
      op,
      value,
    }));
    expect(conditionsText(read, 'query', [])).toBe(kept);
  });
});
