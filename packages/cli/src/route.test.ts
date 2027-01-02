// SPDX-License-Identifier: AGPL-3.0-or-later
/** `specdesk route` (D-421) over sample data, a database and a server, with examples/workshop. */
import {
  applyMigration,
  createIntegrations,
  createPgliteDb,
  createPlatform,
  createRecordService,
  loadRoutes,
  toPhysical,
} from '@specdesk/core';
import { createServer } from '@specdesk/server';
import { loadSpecDir } from '@specdesk/spec';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// The commands load each other: the program begins here.
import './index.js';
import { routeCommand } from './route.js';

const APP = resolve(import.meta.dirname, '../../../examples/workshop');
const call = (args: string[], env = {}) => routeCommand([APP, ...args], env);
const task = (hall: string, more = {}) =>
  JSON.stringify({ hall, title: 'Check the guard', ...more });

describe('specdesk route', () => {
  it('lists the routes of the app', async () => {
    const { stdout } = await call([]);
    expect(stdout).toContain('inspect_hall  post  chief  Writes the same task');
    expect(stdout).toContain('  takes hall: north|south, limit: int = 10');
    expect(stdout).toContain('  gives written!: int, there!: int');
  });

  it('runs over sample data, and keeps nothing', async () => {
    const two = (await call(['next_repairs', '--values', '{"limit":2}'])).stdout.split('\n');
    expect(two[0]).toBe('next_repairs: 2 rows');
    expect(JSON.parse(two[1]!)).toMatchObject({ worst: 'stops', open: 1 });
    // An option by its label, as people read it.
    const r = await call(['inspect_hall', '--as', 'chief', '--values', task('South')]);
    expect(r.stdout).toMatch(
      /^inspect_hall: \{"written":\d+,"there":0\}\ntried and taken back, on sample/,
    );
    expect(r.stdout).toMatch(/fault F-\S+ insert\n/);
  }, 30_000);

  it('is given the answers of another server, and asks none by itself', async () => {
    const notices = (...more: string[]) =>
      call(['maker_notices', '--values', '{"machine":"Lathe 1"}', ...more]);
    const none = await notices();
    expect([none.code, none.stderr.split('\n')[0]]).toEqual([
      1,
      "no answer is given for 'maker GET /notices'",
    ]);
    const given = await notices('--answers', join(APP, 'answers.json'));
    expect(given.stdout).toMatch(/^maker_notices: 1 row\n\{"title":"Bearing.*"fault":null\}$/);
    const dir = mkdtempSync(join(tmpdir(), 'sd-route-'));
    const file = join(dir, 'answers.json');
    const fails = async (x: unknown) => {
      writeFileSync(file, JSON.stringify({ maker: { $fails: x } }));
      const r = await notices('--answers', file);
      return r.stderr || r.stdout;
    };
    expect(await fails('late')).toBe('maker AP502 maker did not answer in time');
    // A machine it does not know has no notices: so the function says.
    expect(await fails(404)).toBe('maker_notices: 0 rows');
    rmSync(dir, { recursive: true });
    // Really asked, without an address for it.
    expect((await notices('--ask')).stderr).toBe(
      'maker AP502 maker is not set up here: MAKER_URL, MAKER_KEY is not set',
    );
    expect((await call(['next_repairs', '--ask'])).stderr).toMatch(/asks no other server/);
  }, 60_000);

  it('says what was refused as the API does, and what it was not asked well for', async () => {
    const said = async (...a: string[]) => (await call(a)).stderr.split('\n')[0];
    const [refused, late, missing] = await Promise.all([
      said('inspect_hall', '--as', 'fitter', '--values', task('north')),
      said('inspect_hall', '--values', task('north', { due: '2020-01-01' })),
      said('inspect_hall', '--values', '{"hall":"east"}'),
    ]);
    expect(refused).toBe('inspect_hall PE001 fitter cannot call inspect_hall');
    expect(late).toBe('inspect_hall.due WS001 That day is over');
    expect(missing).toMatch(/^inspect_hall\.hall DV\d+ /);
    expect(await said('inspect')).toBe(
      "route: no route 'inspect'; routes: next_repairs, inspect_hall, maker_notices",
    );
    expect(await said('inspect_hall', '--apply')).toMatch(/sample data keeps nothing/);
    expect(await said('next_repairs', '--as', 'boss')).toMatch(/no role 'boss'; roles: chief/);
    expect(await said('inspect_hall', '--user', 'a@x.test')).toMatch(/no database/);
  }, 30_000);

  describe('on a database', () => {
    const path = mkdtempSync(join(tmpdir(), 'sd-route-'));
    let tenantId = '';
    beforeAll(async () => {
      const model = (await loadSpecDir(APP)).model!;
      const db = await createPgliteDb(path);
      await applyMigration(db, toPhysical(model), { model });
      const pf = createPlatform(db);
      tenantId = (await pf.createTenant('Plant')).id;
      const user = await pf.createUser({ email: 'ann@x.test' });
      await pf.addMember(tenantId, user.id, ['chief']);
      const svc = createRecordService(db, model);
      for (const name of ['Lathe', 'Mill'])
        await svc.insert({ tenantId }, 'machine', { name, hall: 'north' });
      await db.close();
    }, 60_000);
    afterAll(() => rmSync(path, { recursive: true, force: true }));

    it('takes back what it wrote unless told otherwise; a server takes nothing back', async () => {
      const args = [
        'inspect_hall',
        '--values',
        task('north'),
        '--user',
        'ann@x.test',
        '--pglite',
        path,
      ];
      const tried = (await call(args)).stdout;
      expect(tried).toMatch(/^inspect_hall: \{"written":2,"there":0\}\ntried and taken back:/);
      expect((await call([...args, '--apply'])).stdout).toBe(
        'inspect_hall: {"written":2,"there":0}',
      );

      const model = (await loadSpecDir(APP)).model!;
      const db = await createPgliteDb(path);
      const { token } = await createIntegrations(db).add(tenantId, 'plan', { roles: ['chief'] });
      const app = await createServer({ db, model, routes: await loadRoutes(APP, model) });
      try {
        const server = await app.listen({ port: 0, host: '127.0.0.1' });
        const env = { SPECDESK_TOKEN: token };
        const at = ['inspect_hall', '--values', task('north'), '--server', server];
        expect((await call(at, env)).stderr).toMatch(/takes nothing back: pass --apply/);
        expect((await call([...at, '--apply'], env)).stdout).toBe(
          'inspect_hall: {"written":0,"there":2}',
        );
        const rows = ['next_repairs', '--values', '{"hall":"north","limit":1}', '--server', server];
        expect((await call(rows, env)).stdout).toMatch(/^next_repairs: 1 row\n\{"machine":/);
        const wrong = ['next_repairs', '--values', '{"limit":99}', '--server', server];
        expect((await call(wrong, env)).stderr).toMatch(/^next_repairs\.limit DV/);
      } finally {
        await app.close();
        await db.close();
      }
    }, 60_000);
  });
});
