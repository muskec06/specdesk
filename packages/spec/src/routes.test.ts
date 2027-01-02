// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { modelFor } from './field-access.js';
import { hookTypes } from './hook-types.js';
import { loadSpec } from './load.js';

const ROOM = {
  path: 'objects/room.yaml',
  text: 'object: room\nfields: { name: text }\npermissions: { clerk: all, guest: [read] }\n',
};
const load = (routes: string, code = 'export async function t(ctx, takes) {}\n') =>
  loadSpec([
    { path: 'app.yaml', text: `app: hotel\nroles: [clerk, guest]\nroutes:\n${routes}` },
    ROOM,
    { path: 'hooks/_routes.ts', text: code },
  ]);
/** `file:line code message | hint`, for one route `t`. */
const says = (body: string, code?: string) =>
  load(`  t: ${body}\n`, code).diagnostics.map(
    (d) => `${d.file}:${d.line} ${d.code} ${d.message}${d.hint ? ` | ${d.hint}` : ''}`,
  );
const GET = 'method: get, roles: [clerk]';

describe('routes in the spec (D-420)', () => {
  it('fills in what a route takes and gives as fields', () => {
    const { model, diagnostics } = load(`  t:
    method: get
    roles: [clerk, guest]
    takes: { day: { type: date, default: today }, id: { type: link, to: room } }
    gives: { id: { type: link, to: room, required: true }, share: decimal }
    many: true
`);
    expect(diagnostics).toEqual([]);
    const [r] = model!.app.routes!;
    expect(r).toMatchObject({ name: 't', method: 'get', many: true, hook: 't' });
    expect(r!.takes.map((f) => [f.name, f.type, f.default, f.to])).toEqual([
      ['day', 'date', 'today', undefined],
      ['id', 'link', undefined, 'room'],
    ]);
    expect(r!.gives.map((f) => [f.name, f.required])).toEqual([
      ['id', true],
      ['share', false],
    ]);
  });

  it('names a route without its function, and a function without its route', () => {
    expect(says(`{ ${GET} }`, 'export function other(ctx) {}\n')).toEqual([
      "app.yaml:4 RT001 function 't' is not exported by hooks/_routes.ts or hooks/_shared.ts | add 'export async function t(ctx, takes) {...}' to hooks/_routes.ts",
      "hooks/_routes.ts:1 RT002 'other' is exported, but no route of app.yaml names it | add it to routes: in app.yaml, or write it without 'export'",
    ]);
    expect(says(`{ ${GET}, hook: free }`, 'const x = 1;\nexport const free = () => x;\n')).toEqual(
      [],
    );
    expect(
      says(`{ ${GET} }`, '// nothing else\nexport function t() {}\nexport function u() {}\n'),
    ).toEqual([expect.stringMatching(/^hooks\/_routes\.ts:3 RT002 'u' is exported/)]);
  });

  it('refuses what says nothing in a route', () => {
    const one = (fields: string, key = 'takes') => says(`{ ${GET}, ${key}: { ${fields} } }`)[0];
    expect(one('a: { type: table, fields: { b: text } }')).toContain(
      'RT003 a route takes no table',
    );
    expect(one('a: attachment', 'gives')).toContain('RT003 a route gives no attachment');
    expect(one('a: { type: text, unique: true }')).toContain(
      "RT003 'unique' says nothing in a route",
    );
    expect(one('a: { type: date, default: "= today()" }')).toContain(
      'no default that is worked out',
    );
    expect(one('a: { type: int, default: 1 }', 'gives')).toContain('has no default');
    expect(one('a: { type: link, to: rom }')).toContain(
      "RT003 there is no object 'rom' | did you mean 'room'?",
    );
    expect(one('a: { type: txt }')).toContain("SD020 unknown field type 'txt'");
    expect(one('A: text')).toContain("SD014 invalid field name 'A'");
    expect(says('{ method: get, roles: [clrk] }')[0]).toContain("SD036 role 'clrk'");
    expect(says('{ method: put, roles: [clerk] }')).toEqual([
      "app.yaml:4 SD013 'put' not allowed in 'method'; expected get|post",
    ]);
    expect(says('{ method: get, roles: [] }')).toHaveLength(1);
  });

  it('its code asks the platform, not the machine, and stands in the app', () => {
    const code = 'export async function t(ctx) {\n  return { at: Date.now() };\n}\n';
    expect(says(`{ ${GET} }`, code)).toEqual([
      expect.stringContaining('hooks/_routes.ts:2 HK003 Date.now'),
    ]);
  });

  it('names the servers it asks, never with a key (D-422)', () => {
    const code =
      'export async function t(ctx, takes) {}\nexport async function look(ctx, takes) {}\n';
    const spec = (servers: string) =>
      load(`  t: { ${GET}, ask: look, timeout: 2m }\nservers:\n  maker: ${servers}\n`, code);
    const said = (servers: string) =>
      spec(servers).diagnostics.map((d) => `${d.line} ${d.code} ${d.message}`);
    const { model, diagnostics } = spec(
      "{ url: 'https://a.test/v1', headers: { x-key: '${MAKER_KEY}', accept-language: en }, timeout: 5s }",
    );
    expect(diagnostics).toEqual([]);
    expect(model!.app.routes![0]).toMatchObject({ ask: 'look', timeout: 120_000 });
    expect(model!.app.servers).toEqual([
      {
        name: 'maker',
        url: 'https://a.test/v1',
        headers: { 'x-key': '${MAKER_KEY}', 'accept-language': 'en' },
        timeout: 5000,
      },
    ]);
    // Where the server asks is not for those who use the app.
    expect(modelFor(model!, ['clerk']).app.servers).toBeUndefined();
    const key = said("{ url: '${MAKER_URL}/v1', headers: { Authorization: Bearer abc123 } }");
    expect(key).toEqual(["6 RT004 the key in 'Authorization' stands in the file"]);
    expect(said("{ url: 'https://me:pw@a.test' }")).toEqual([
      '6 RT004 an address without user, query and #',
    ]);
    expect(said('{ url: a.test }')).toEqual(["6 RT004 'a.test' is not an address"]);
    expect(said("{ url: 'https://a.test', timeout: 2m }")).toEqual([
      "6 RT004 '2m' is not a time limit",
    ]);
    expect(
      says(`{ ${GET}, ask: look, timeout: soon }`, code).map((l) => l.split(' | ')[0]),
    ).toEqual([
      'app.yaml:4 RT004 there is no server to ask',
      "app.yaml:4 RT004 'soon' is not a time limit",
    ]);
    expect(says(`{ ${GET}, ask: lok }`, code).join()).toContain("RT001 function 'lok' is not");
  });

  it('is seen by those who may call it', () => {
    const { model } = load(
      `  t: { ${GET} }\n  u: { method: post, roles: [guest] }\n`,
      'export const t = 1;\nexport const u = 1;\n',
    );
    const seen = (roles: string[]) => modelFor(model!, roles).app.routes!.map((r) => r.name);
    expect(seen(['clerk'])).toEqual(['t']);
    expect(seen(['guest'])).toEqual(['u']);
    expect(seen(['clerk', 'guest'])).toEqual(['t', 'u']);
  });

  it('writes its types: what may be missing is null', () => {
    const { model } = load(`  t:
    ${GET.replace(', ', '\n    ')}
    takes: { day: { type: date, default: today }, hall: { type: select, options: [a, b] } }
    gives: { total: { type: money, required: true }, note: text }
`);
    const text = hookTypes(model!);
    expect(text).toContain('  t: { takes: TTakes; sends: TSends; gives: TGives };');
    expect(text).toContain(
      'export interface TTakes {\n  day: string;\n  hall: "a" | "b" | null;\n}',
    );
    // Who calls it may leave out what has a default.
    expect(text).toContain(
      'export interface TSends {\n  day?: string | null;\n  hall?: "a" | "b" | null;\n}',
    );
    expect(text).toContain(
      'export interface TGives {\n  total: string | number;\n  note?: string | null;\n}',
    );
  });
});
