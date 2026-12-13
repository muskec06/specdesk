// SPDX-License-Identifier: AGPL-3.0-or-later
import { parseArgs } from 'node:util';
import {
  applyMigration,
  createPgDb,
  createPgliteDb,
  createPlatform,
  createRecordService,
  ensurePlatformSchema,
  SAMPLE_NOW,
  sampleData,
  toPhysical,
  type Ctx,
  type Db,
} from '@specdesk/core';
import { formatDiagnostic, loadSpecDir, type SpecModel } from '@specdesk/spec';
import {
  SourceError,
  createRecordSource,
  loadFormView,
  loadBoardView,
  loadListView,
  findView,
  navGroups,
  renderForm,
  renderBoard,
  renderList,
  renderNav,
  type ViewOptions,
} from '@specdesk/ui/node';
import type { CliResult } from './index.js';

export const RENDER_USAGE =
  'usage: specdesk render --text <dir> <route> [--pglite <path> --user <email> [--tenant <id>]] [--as <role>] [--lang en|tr]';

const usage = (message: string): CliResult => ({
  code: 2,
  stdout: '',
  stderr: `cli ${message}\n  hint: ${RENDER_USAGE.replace('usage: ', '')}`,
});

const ROUTES = '/ /<object> /<object>/<id|@n|new> /<object>/views/<name>';
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Sample database: in-memory PGlite, migrated, filled by sampleData (D-046). */
async function sampleDb(model: SpecModel): Promise<{ db: Db; ctx: Ctx }> {
  const db = await createPgliteDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  const tenant = await pf.createTenant('Sample');
  const user = await pf.createUser({ email: 'sample@example.com', full_name: 'Sample User' });
  await pf.addMember(tenant.id, user.id, model.app.roles);
  await sampleData(createRecordService(db, model), model, { tenantId: tenant.id, userId: user.id });
  return { db, ctx: { tenantId: tenant.id, userId: user.id, roles: model.app.roles } };
}

/** `specdesk render --text <dir> <route>`: print a screen without a browser (D-044). */
export async function renderCommand(
  args: readonly string[],
  env: Record<string, string | undefined> = process.env,
): Promise<CliResult> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        text: { type: 'boolean' },
        pglite: { type: 'string' },
        user: { type: 'string' },
        tenant: { type: 'string' },
        as: { type: 'string' },
        lang: { type: 'string' },
      },
    });
  } catch (e) {
    return usage((e as Error).message.split('\n')[0]!);
  }
  const { values: v } = parsed;
  const [dir, route = '/', ...extra] = parsed.positionals;
  if (!v.text) return usage('only --text output exists so far');
  if (dir === undefined || extra.length) return usage('render needs <dir> and one <route>');
  const lang = v.lang ?? 'en';
  if (lang !== 'en' && lang !== 'tr') return usage(`unknown language '${lang}'`);
  const url = env['DATABASE_URL'];
  const real = v.pglite !== undefined || !!url;
  if (real && !v.user) return usage('with a database, pass --user <email>');

  const { model, diagnostics } = await loadSpecDir(dir);
  if (!model) {
    const lines = diagnostics.map(formatDiagnostic);
    lines.push(`spec has ${diagnostics.length} error(s); run specdesk check`);
    return { code: 1, stdout: lines.join('\n'), stderr: '' };
  }
  if (v.as !== undefined && !model.app.roles.includes(v.as)) {
    return usage(`unknown role '${v.as}'; roles: ${model.app.roles.join(', ')}`);
  }

  let db: Db;
  let ctx: Ctx;
  let now = new Date();
  if (real) {
    db = v.pglite !== undefined ? await createPgliteDb(v.pglite) : createPgDb(url!);
    await ensurePlatformSchema(db);
    const pf = createPlatform(db);
    const user = await pf.findUserByEmail(v.user!);
    const tenants = user ? await pf.tenantsOf(user.id) : [];
    const tenant = v.tenant ? tenants.find((t) => t.id === v.tenant) : tenants[0];
    if (!user || !tenant || (!v.tenant && tenants.length > 1)) {
      await db.close();
      return usage(
        !user
          ? `no user '${v.user}'`
          : !tenant
            ? 'user is not a member of that tenant'
            : `user has several tenants; pass --tenant (${tenants.map((t) => t.id).join(', ')})`,
      );
    }
    ctx = { tenantId: tenant.id, userId: user.id, roles: tenant.roles };
  } else {
    ({ db, ctx } = await sampleDb(model));
    now = SAMPLE_NOW;
  }
  if (v.as !== undefined) ctx = { ...ctx, roles: [v.as] };

  try {
    const source = createRecordSource(db, model, ctx);
    const o: ViewOptions = { lang, roles: ctx.roles!, userId: ctx.userId!, now };
    const [path = '', query = ''] = route.split('?');
    const [object, id, ...more] = path.split('/').filter(Boolean);
    const viewName = id === 'views' && more.length === 1 ? more[0]! : undefined;
    if (more.length && !viewName) return usage(`unknown route '${route}'`);
    if (object === undefined) {
      return { code: 0, stdout: renderNav(model.app.name, navGroups(model, o)), stderr: '' };
    }
    if (!model.objects.some((d) => d.name === object)) {
      return usage(`unknown object '${object}'; routes: ${ROUTES}`);
    }
    if (viewName) {
      const view = findView(model, object, viewName);
      if (!view) return usage(`unknown view '${viewName}' of ${object}`);
      if (view.type === 'kanban') {
        const vm = await loadBoardView(source, model, object, viewName, query, o);
        return { code: 0, stdout: renderBoard(vm), stderr: '' };
      }
      if (view.type !== 'list') return usage(`${view.type} views are not rendered yet`);
      const vm = await loadListView(source, model, object, query, o, viewName);
      return { code: 0, stdout: renderList(vm), stderr: '' };
    }
    if (id === undefined) {
      return {
        code: 0,
        stdout: renderList(await loadListView(source, model, object, query, o)),
        stderr: '',
      };
    }
    let recordId: string | undefined;
    if (id === 'new') recordId = undefined;
    else if (/^@\d+$/.test(id)) {
      const n = Number(id.slice(1));
      const page = await source.list(object, `limit=1&offset=${Math.max(0, n - 1)}`);
      recordId = page.rows[0]?.id;
      if (!recordId) return { code: 1, stdout: `${object} DA003 no record ${id}`, stderr: '' };
    } else if (ID_RE.test(id)) recordId = id;
    else return usage(`'${id}' is not an id, @n or new`);
    const vm = await loadFormView(source, model, object, recordId, o);
    if (!vm) return { code: 1, stdout: `${object} DA003 record ${id} not found`, stderr: '' };
    return { code: 0, stdout: renderForm(vm), stderr: '' };
  } catch (e) {
    if (e instanceof SourceError) return { code: 1, stdout: e.lines().join('\n'), stderr: '' };
    throw e;
  } finally {
    await db.close();
  }
}
