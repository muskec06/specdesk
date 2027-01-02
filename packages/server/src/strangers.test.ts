// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Every route, asked by somebody it is not for (faz-27/04): without a sign-in, by an admin of
 * another organisation with the real ids, and by a member without rights. Nobody sees a word of
 * the organisation, and nothing of it changes. A new route is in this test without a change here.
 */
import {
  applyMigration,
  createPlatform,
  createProposals,
  lookAtWatches,
  memoryStore,
  sql,
  testDb,
  toPhysical,
  type RouteFn,
  type Db,
} from '@specdesk/core';
import { loadSpec } from '@specdesk/spec';
import type { FastifyInstance, InjectOptions } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from './app.js';
import { PUBLIC_ROUTES } from './auth.js';
import { routesOf } from './testing.js';

const PASSWORD = 'a long password';
/** In every text of the organisation. */
const MARK = 'Harbour';
const loaded = loadSpec([
  {
    path: 'app.yaml',
    text: 'app: guarded\nroles: [clerk, guest]\nroutes:\n  peek: { method: get, roles: [clerk], takes: { sure: bool }, gives: { name: text }, many: true }\n  put_in: { method: post, roles: [clerk], takes: { sure: bool }, gives: { id: { type: link, to: note } } }\n',
  },
  { path: 'hooks/_routes.ts', text: 'export const peek = 1;\nexport const put_in = 1;\n' },
  {
    path: 'objects/note.yaml',
    text: `object: note
title_field: name
repeat: true
fields:
  name: { type: text, personal: true }
  within: { type: link, to: note }
  day: { type: date }
  paper: { type: attachment }
  state: { type: select, options: [open, done], default: open, readonly: true }
workflow:
  field: state
  amend: { from: [done], roles: [clerk] }
  transitions:
    finish: { from: open, to: done, roles: [clerk] }
permissions: { clerk: all }
keep: { after: created_at, for: 10 years, then: erase }
`,
  },
  {
    path: 'views/note.yaml',
    text: `object: note
views:
  all: { type: tree, parent: within }
  days: { type: calendar, date_field: day }
  sheet: { type: print }
  sums: { type: report, group_by: [name], measures: [{ measure: count, marks: { warning: '>0' }, watch: { to: clerk } }] }
`,
  },
]);

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

/** They need a key in the address, not a sign-in: take-outs.test.ts, calendar-feeds.test.ts. */
const BY_KEY = new Set(['GET /_admin/take-out/:id/file', 'GET /_calendar.ics']);
/** Open connections: tested in live.test.ts. */
const STREAMS = new Set(['GET /_live']);

describe('every route asked by somebody it is not for', () => {
  let db: Db & { close(): Promise<void> };
  let app: FastifyInstance;
  let own: string;
  const token: Record<string, string> = {};
  const id: Record<string, string> = {};
  const ask = (method: string, path: string, as?: string, payload?: object | Buffer) =>
    app.inject({
      method: method as InjectOptions['method'] & string,
      url: `/api/v1${path}`,
      headers: {
        ...(as ? { authorization: `Bearer ${token[as]}` } : {}),
        ...(Buffer.isBuffer(payload)
          ? { 'content-type': payload === PNG ? 'image/png' : 'application/pdf' }
          : {}),
      },
      ...(payload ? { payload } : {}),
    } as InjectOptions);
  const make = async (method: string, path: string, as: string, payload?: object | Buffer) => {
    const r = await ask(method, path, as, payload);
    expect(r.statusCode, `${method} ${path}: ${r.body.slice(0, 300)}`).toBeLessThan(300);
    return r.body ? (r.json() as { data: any }).data : undefined; // eslint-disable-line @typescript-eslint/no-explicit-any
  };

  beforeAll(async () => {
    const model = loaded.model!;
    db = await testDb();
    await applyMigration(db, toPhysical(model), { model });
    const platform = createPlatform(db);
    own = (await platform.createTenant(`${MARK} Ltd`)).id;
    const other = (await platform.createTenant('Elsewhere')).id;
    for (const [who, tenant, roles] of [
      ['ann', own, ['admin', 'clerk']],
      ['eve', other, ['admin', 'clerk']],
      ['gus', own, ['guest']],
    ] as const) {
      const u = await platform.createUser({
        email: `${who}@x.test`,
        full_name: tenant === own ? `${who} ${MARK}` : who,
        password: PASSWORD,
      });
      await platform.addMember(tenant, u.id, [...roles]);
      id[who] = u.id;
    }
    app = await createServer({
      db,
      model,
      routes: new Map<string, RouteFn>([
        // All of it: what keeps the organisations apart is not in the hands of the function.
        [
          'peek',
          async (ctx) => (await ctx.fullAccess.list('note')).rows.map((r) => ({ name: r['name'] })),
        ],
        [
          'put_in',
          async (ctx) => ({ id: (await ctx.fullAccess.insert('note', { name: 'put in' })).id }),
        ],
      ]),
      files: memoryStore(),
      secretKey: 'a key for this test only, 32 characters',
      emailLinks: true,
      takeOut: { app: () => [], specdesk: '0' },
      pdf: () => Promise.resolve(new Uint8Array([1])),
      reportFile: () => Promise.resolve(new Uint8Array([1])),
    } as never);
    for (const who of ['ann', 'eve', 'gus'])
      token[who] = (
        await ask('POST', '/_auth/login', undefined, { email: `${who}@x.test`, password: PASSWORD })
      ).json<{ data: { token: string } }>().data.token;

    // One of everything there is a route for.
    const note = await make('POST', '/note', 'ann', { name: `Old ${MARK}`, day: '2027-01-02' });
    id['id'] = note.id;
    await make('PATCH', `/note/${note.id}`, 'ann', { name: `The ${MARK}`, version: 1 });
    const comments = `/note/${note.id}/_comments`;
    id['comment'] = (await make('POST', comments, 'ann', { body: `At the ${MARK}` })).id;
    id['assignment'] = (
      await make('POST', `/note/${note.id}/_assignments`, 'ann', { user: 'ann@x.test' })
    ).id;
    const filed = await make(
      'POST',
      `/note/${note.id}/files/paper?name=${MARK}.pdf`,
      'ann',
      Buffer.from('%PDF'),
    );
    id['file'] = filed.paper.id;
    await make('PUT', '/_organisation/logo', 'ann', PNG);
    await make('PUT', `/note/${note.id}/_repeat`, 'ann', { every: 'month', next_on: '2099-01-01' });
    await make('POST', '/note/_import', 'ann', { csv: `name\n${MARK} by file\n` });
    id['import'] = (await make('GET', '/note/_imports', 'ann'))[0].id;
    id['filter'] = (
      await make('POST', '/_views/filters', 'ann', {
        object: 'note',
        name: `${MARK} notes`,
        query: 'state=open',
        shared: true,
      })
    ).id;
    id['calendar'] = (
      await make('POST', '/_calendars', 'ann', { object: 'note', view: 'days' })
    ).id;
    const people = { email: 'paul@x.test', full_name: `Paul ${MARK}`, roles: ['guest'] };
    await make('POST', '/_admin/people', 'ann', people);
    id['takeOut'] = (await make('POST', '/_admin/take-out', 'ann', { password: PASSWORD })).id;
    const ctx = { tenantId: own, userId: id['ann']!, roles: ['clerk'] };
    // A number past its limit (faz-31/07b).
    await lookAtWatches(db, model, new Date());
    id['watch'] = (await make('GET', '/_watches?object=note&view=sums', 'ann'))[0].id;
    id['proposal'] = (
      await createProposals(db, model, {} as never).propose(ctx, {
        object: 'note',
        operation: 'insert',
        values: { name: `${MARK} proposed` },
        reason: `The ${MARK} needs it`,
      } as never)
    ).id;
  }, 60_000);
  afterAll(async () => {
    await app.close();
    await db.close();
  });

  /** The path of a route with the ids of the organisation. */
  const pathOf = (route: string): string => {
    const path = route.split(' ')[1]!;
    const own = path.startsWith('/_views/filters')
      ? 'filter'
      : path.startsWith('/_calendars')
        ? 'calendar'
        : path.startsWith('/_admin/people')
          ? 'gus'
          : path.startsWith('/_admin/take-out')
            ? 'takeOut'
            : path.includes('_imports/')
              ? 'import'
              : path.startsWith('/_watches')
                ? 'watch'
                : 'id';
    const words: Record<string, string> = {
      object: 'note',
      field: path.includes('_tree') ? 'within' : 'paper',
      view: path.includes('/pdf/') ? 'sheet' : 'sums',
      name: 'finish',
      id: id[own]!,
    };
    return path.replace(/:(\w+)/g, (_m, k: string) => words[k] ?? id[k] ?? 'x');
  };
  const QUERY: Record<string, string> = {
    'GET /_search': `?q=${MARK.toLowerCase()}`,
    'GET /_watches': '?object=note&view=sums',
    'GET /_views/filters': '?object=note',
    'POST /:object/:id/files/:field': '?name=a.pdf',
  };
  /** Fits as many routes as possible, so that it is the right that refuses and not the form. */
  const BODY = {
    version: 2,
    name: 'taken over',
    body: 'taken over',
    q: MARK.toLowerCase(), // an answer may repeat the search
    records: [{ object: 'note', id: '' }],
    roles: ['admin'],
    user: 'eve@x.test',
    done: true,
    hours: 24,
    every: 'week',
    next_on: '2099-02-02',
    on: true,
    csv: 'name\ntaken over\n',
    values: { name: 'taken over' },
    object: 'note',
    operation: 'update',
    query: 'state=done',
    password: PASSWORD,
  };
  const all = async (as: string | undefined) => {
    const out: { route: string; status: number; body: string }[] = [];
    BODY.records[0]!.id = id['id']!;
    // Signing out comes last: the others need the session.
    const last = (r: string) => (/logout|sessions/.test(r) ? 1 : 0);
    for (const route of routesOf(app).sort((a, b) => last(a) - last(b))) {
      if (STREAMS.has(route)) continue;
      const method = route.split(' ')[0]!;
      const bodies = method === 'GET' || method === 'DELETE' ? [undefined] : [{}, BODY];
      for (const body of bodies) {
        const r = await ask(method, pathOf(route) + (QUERY[route] ?? ''), as, body);
        out.push({ route, status: r.statusCode, body: r.body });
      }
    }
    return out;
  };
  /** What is stored of the organisation, without the clocks of sessions. */
  const stored = async () => {
    const out: Record<string, unknown> = {};
    for (const { t } of await db.query<{ t: string }>(sql`
        SELECT table_schema || '.' || table_name AS t FROM information_schema.columns
        WHERE column_name = 'tenant_id' AND table_schema IN ('sd_core', 'app_guarded', 'sd_meta')
          AND table_name NOT IN ('tokens', 'sign_ins') ORDER BY 1`))
      out[t] = await db.query({
        text: `SELECT to_jsonb(x) AS j FROM ${t} x WHERE tenant_id = $1 ORDER BY to_jsonb(x)::text`,
        values: [own],
      });
    return out;
  };

  it('is a real test: its own people get answers', async () => {
    for (const path of ['/note', `/note/${id['id']}`, `/_search?q=${MARK}`, '/_admin/people'])
      expect((await ask('GET', path, 'ann')).body, path).toContain(MARK);
    // The ids are right: whoever may, gets an answer from every route that reads.
    const refused: string[] = [];
    for (const route of routesOf(app).filter((r) => r.startsWith('GET'))) {
      if (STREAMS.has(route) || BY_KEY.has(route)) continue;
      const r = await ask('GET', pathOf(route) + (QUERY[route] ?? ''), 'ann');
      if (r.statusCode >= 400) refused.push(`${route}: ${r.statusCode} ${r.body.slice(0, 90)}`);
    }
    expect(refused).toEqual([]);
    const now = await stored();
    for (const t of ['comments', 'assignments', 'proposals', 'imports', 'saved_filters', 'watches'])
      expect((now[`sd_core.${t}`] as unknown[]).length, t).toBeGreaterThan(0);
  });

  it('without a sign-in: 401, but for the public routes', async () => {
    const before = await stored();
    const answers = await all(undefined);
    expect(answers.length).toBeGreaterThan(120);
    expect(
      answers
        .filter((a) => a.status !== 401 && !PUBLIC_ROUTES.has(a.route.split(' ')[1]!))
        .map((a) => `${a.route}: ${a.status}`),
    ).toEqual([]);
    expect(answers.filter((a) => a.body.includes(MARK)).map((a) => a.route)).toEqual([]);
    expect(await stored()).toEqual(before);
  });

  it('a member without rights reads no record and does nothing of an admin', async () => {
    const before = await stored();
    const answers = await all('gus');
    const seen = answers.filter((a) =>
      /(The|Old|At the) Harbour|Harbour (by file|proposed)/.test(a.body),
    );
    expect(seen.map((a) => a.route)).toEqual([]);
    expect(
      answers
        .filter((a) => /\/_admin\/|\/:object/.test(a.route) && a.status < 400)
        .map((a) => `${a.route}: ${a.status}`),
    ).toEqual([]);
    const after = await stored();
    for (const t of Object.keys(before).filter((x) => !/users|saved_filters|memberships/.test(x)))
      expect(after[t], t).toEqual(before[t]);
  });

  it('an admin of another organisation: not a word, not a change', async () => {
    const before = await stored();
    const answers = await all('eve');
    expect(answers.filter((a) => a.body.includes(MARK)).map((a) => a.route)).toEqual([]);
    expect(answers.filter((a) => a.status >= 500).map((a) => a.route)).toEqual([]);
    // With the ids of the other organisation nothing is found.
    expect(
      answers
        .filter((a) => a.route.includes('/:object/:id') && a.status < 400)
        .map((a) => `${a.route}: ${a.status}`),
    ).toEqual([]);
    expect(await stored()).toEqual(before);
  });
});
