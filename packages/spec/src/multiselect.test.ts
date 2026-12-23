// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { allows, loadSpec } from './index.js';

const load = (tags: string, rest = '', views = '') =>
  loadSpec([
    { path: 'app.yaml', text: 'app: ms\nroles: [r]\n' },
    {
      path: 'objects/note.yaml',
      text: `object: note\nfields:\n  title: text\n  tags: ${tags}\n${rest}`,
    },
    ...(views ? [{ path: 'views/note.yaml', text: `object: note\nviews:\n${views}` }] : []),
  ]);
const codes = (...a: Parameters<typeof load>) =>
  load(...a).diagnostics.map((d) => `${d.line} ${d.code}`);
const TAGS = '{type: multiselect, options: [red, blue, green]}';

describe('multiselect fields (D-217)', () => {
  it('has the options of a select and a list as default, in option order', () => {
    const { model, diagnostics } = load(
      '{type: multiselect, options: [{value: red, label: Rot, tone: danger}, blue], default: [blue, red]}',
    );
    expect(diagnostics).toEqual([]);
    const f = model!.objects[0]!.fields.find((x) => x.name === 'tags')!;
    expect(f.options?.[0]).toMatchObject({ value: 'red', tone: 'danger' });
    expect(f.default).toEqual(['red', 'blue']);
  });

  it('refuses unknown defaults, commas in options and keys that need one value', () => {
    expect(codes('{type: multiselect, options: [red], default: [pink]}')).toHaveLength(1);
    expect(codes('{type: multiselect, options: ["a,b"]}')).toEqual(['4 SD049']);
    expect(codes('{type: multiselect}')).toHaveLength(1);
    expect(codes('{type: multiselect, options: [a], unique: true}')).toHaveLength(1);
    expect(codes('{type: multiselect, options: [a], index: true}')).toHaveLength(1);
  });

  it('is filtered with has and null, not sorted or grouped', () => {
    const ok = (f: string) => codes(TAGS, '', `  all: {type: list, filter: "${f}"}\n`);
    expect(ok('tags[has]=red,blue')).toEqual([]);
    expect(ok('tags[null]=true')).toEqual([]);
    expect(ok('tags[has]=pink')).toHaveLength(1);
    expect(ok('tags=red')).toHaveLength(1);
    expect(ok('title[has]=red')).toHaveLength(1);
    expect(codes(TAGS, '', '  all: {type: list, sort: tags}\n')).toHaveLength(1);
    expect(codes(TAGS, '', '  b: {type: kanban, group_by: tags}\n')).toHaveLength(1);
    expect(codes(TAGS, 'search: [title, tags]\n')).toEqual([]);
    expect(codes(TAGS, 'permissions:\n  r: {ops: [read], where: "tags[has]=red"}\n')).toEqual([]);
  });

  it('holds a row rule when one of the values is there', () => {
    const def = load(TAGS).model!.objects[0]!;
    const has = (tags: unknown) => allows(def, [{ where: 'tags[has]=red,blue' }], { tags });
    expect(has(['green', 'blue'])).toBe(true);
    expect(has(['green'])).toBe(false);
    expect(has(null)).toBe(false);
  });
});
