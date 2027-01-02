// SPDX-License-Identifier: AGPL-3.0-or-later
import { parseArgs } from 'node:util';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  ADMIN_ROLE,
  applyMigration,
  createPgDb,
  createPgliteDb,
  createPlatform,
  createInbox,
  createIntegrations,
  createOrganisations,
  createPeople,
  createSecondStep,
  createSessions,
  createRecordService,
  ensurePlatformSchema,
  inAppChannel,
  loadRoutes,
  SAMPLE_NOW,
  sampleData,
  ident,
  sql,
  toPhysical,
  type Ctx,
  type Doc,
  type Db,
  sealAudit,
} from '@specdesk/core';
import {
  formatDiagnostic,
  loadSpecDir,
  modelFor,
  themeSummary,
  emailSpeaks,
  type SpecModel,
} from '@specdesk/spec';
import { nowCalled } from './object-hint.js';
import { originOf } from './data-record.js';
import { loadComponents } from './components.js';
import {
  SourceError,
  createHttpSource,
  createRecordSource,
  formStart,
  loadFormView,
  loadBoardView,
  loadCalendarView,
  loadGanttView,
  loadReportView,
  watchModels,
  loadTree,
  loadPrintView,
  loadDashboard,
  OPEN,
  PICK,
  openOf,
  openedPage,
  pickOf,
  pageFilters,
  loadInbox,
  integrationsView,
  peopleView,
  loadListView,
  findView,
  navGroups,
  renderForm,
  renderBoard,
  renderCalendar,
  renderGantt,
  renderReport,
  renderTree,
  renderPrint,
  renderDashboard,
  sampleSignals,
  type SignalValue,
  renderInbox,
  renderIntegrations,
  fillMessage,
  loadMessage,
  renderEmail,
  renderMessage,
  accountView,
  organisationView,
  historyCheckView,
  renderAccount,
  renderOrganisation,
  renderPeople,
  renderProposals,
  renderPublicForm,
  type PublicForm,
  loadDeleted,
  loadRepeats,
  loadRecordSignals,
  fillSilence,
  loadSilence,
  renderDeleted,
  renderRepeats,
  renderWork,
  loadProposals,
  loadWork,
  renderSearch,
  loadSearch,
  renderList,
  renderNav,
  type FormViewModel,
  type ViewOptions,
  objectFields,
  renderObjectFields,
  renderRules,
  renderUnique,
  uniqueOf,
  renderStudio,
  rulesOf,
  studioModel,
  hiddenOf,
  menuChoices,
  menuOf,
  renderMenu,
  pageNames,
  pageOf,
  renderPage,
  renderAccess,
  permissionRows,
  workflowOf,
  objectViews,
  openView,
  renderViews,
  pdfPageCount,
  printPdf,
  reportPaper,
  reportPdf,
  companyLogo,
  type PrintViewModel,
  printZpl,
  ZPL_DPI,
  readLogo,
} from '@specdesk/ui/node';
import { formInfo } from '@specdesk/server';
import { find } from './data-record.js';
import { rolesOf } from './notice-words.js';
import { emailLang, emailWords, writesIn, writtenEmail } from './emails.js';
import { createStudioBackend } from './studio.js';
import type { CliResult } from './index.js';

export const RENDER_USAGE =
  'usage: specdesk render --text <dir> <route> [--pglite <path> --user <email> [--tenant <id>] | --server <url>] [--as <role>] [--lang en|tr]';

/** What the server refuses, with its hint: whoever typed the address reads both. */
const refused = (e: SourceError): CliResult => {
  const hints = [...new Set(e.issues.flatMap((i) => (i.hint ? [`  hint: ${i.hint}`] : [])))];
  return { code: 1, stdout: [...e.lines(), ...hints].join('\n'), stderr: '' };
};

const usage = (message: string, hint = RENDER_USAGE.replace('usage: ', '')): CliResult => ({
  code: 2,
  stdout: '',
  stderr: `cli ${message}\n  hint: ${hint}`,
});

const ROUTES =
  '/ /_account /_inbox /_work /_proposals[?decided] /_search?q=<words> /admin/integrations /admin/people /admin/organisation /studio[/<kind>/<name>] /p/<page> /f/<form> /<object> /<object>/_deleted /<object>/_repeats /<object>/<id|@n|new[?_copy=<id|@n>]>[/print[/<view>] | /send[/<view>] | /email/<name>] /<object>/views/<name>[/<id|@n>]';
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Sample database: in-memory PGlite, migrated, filled by sampleData (D-046). */
export async function sampleDb(model: SpecModel): Promise<{ db: Db; ctx: Ctx }> {
  const db = await createPgliteDb();
  await applyMigration(db, toPhysical(model), { model });
  const pf = createPlatform(db);
  const tenant = await pf.createTenant('Sample');
  const user = await pf.createUser({ email: 'sample@example.com', full_name: 'Sample User' });
  await pf.addMember(tenant.id, user.id, model.app.roles);
  // Has signed in, as whoever looks at a screen; no password matches this.
  await db.query(sql`UPDATE sd_core.users SET password_hash = 'sample' WHERE id = ${user.id}`);
  const records = createRecordService(db, model);
  const ctx: Ctx = { tenantId: tenant.id, userId: user.id };
  await sampleData(records, model, ctx);
  // Record and activity times are the sample clock (records keep their order), so renders do
  // not change from run to run.
  const physical = toPhysical(model);
  for (const x of physical.tables.filter((t) => !t.parent)) {
    const t = ident(physical.schema, x.name);
    const at = sql`${SAMPLE_NOW}::timestamptz`;
    await db.query(sql`UPDATE ${t} SET
      created_at = ${at} + (created_at - (SELECT min(created_at) FROM ${t})), updated_at = ${at}`);
  }
  await db.query(sql`UPDATE sd_core.audit SET at = ${SAMPLE_NOW}`);
  await sealAudit(db);
  // Sample inbox: two notifications about the first records of the first workflow object.
  const wf = model.objects.find((o) => o.workflow);
  if (wf) {
    const rows = (await records.list(ctx, wf.name, { limit: 2 })).rows;
    for (const r of rows)
      await inAppChannel.deliver(db, {
        tenantId: tenant.id,
        userIds: [user.id],
        app: model.app.name,
        object: wf.name,
        recordId: r.id,
        title: `${r.record_name} needs your attention`,
        link: `/${wf.name}/${r.id}`,
      });
    const inbox = createInbox(db);
    const last = (await inbox.list(ctx)).at(-1);
    if (last) await inbox.markRead(ctx, last.id);
  }
  return { db, ctx: { tenantId: tenant.id, userId: user.id, roles: model.app.roles } };
}

/** Stands where a command has no database: nothing may ask it. */
const NO_DB: Db = {
  query: () => Promise.reject(new Error('no database')),
  transaction: () => Promise.reject(new Error('no database')),
  close: () => Promise.resolve(),
} as unknown as Db;

/** A running server as the source of a screen, and who the key is. */
function httpServer(server: string, token: string) {
  const baseUrl = `${server.replace(/\/+$/, '')}/api/v1`;
  return {
    source: createHttpSource({ baseUrl, token }),
    async who(): Promise<Ctx> {
      const lost = (message: string) =>
        new SourceError(0, [{ target: server, code: 'HTTP', message }]);
      const res = await fetch(`${baseUrl}/_auth/me`, {
        headers: { authorization: `Bearer ${token}` },
      }).catch(() => {
        throw lost('no answer');
      });
      const body = (await res.json().catch(() => ({}))) as {
        data?: { user: { id: string }; tenant_id: string; roles: string[] };
        errors?: { target: string; code: string; message: string }[];
      };
      if (body.errors) throw new SourceError(res.status, body.errors);
      if (!body.data) throw lost(`answered ${res.status}`);
      return { tenantId: body.data.tenant_id, userId: body.data.user.id, roles: body.data.roles };
    },
  };
}

/** The values a running server has now; they are in its memory, not in the database. */
const signalsOf =
  (server: string, token: string) =>
  async (watch: readonly { signal: string }[]): Promise<SignalValue[]> => {
    const names = [...new Set(watch.map((w) => w.signal))].join();
    const url = `${server.replace(/\/+$/, '')}/api/v1/_signals?signal=${names}`;
    const res = await fetch(url, { headers: { authorization: `Bearer ${token}` } }).catch(() => {
      throw new Error(`no answer from ${originOf(server)}`);
    });
    const body = (await res.json().catch(() => ({}))) as {
      data?: SignalValue[];
      errors?: { code: string; message: string }[];
    };
    if (body.data) return body.data;
    throw new Error(
      `${server} ${body.errors?.map((e) => `${e.code} ${e.message}`).join(', ') ?? res.status}`,
    );
  };

/** `specdesk render --text <dir> <route>`: print a screen without a browser (D-044). */
export async function renderCommand(
  args: readonly string[],
  env: Record<string, string | undefined> = process.env,
  /** Unsaved file texts by absolute path (studio preview, D-095). */
  overrides?: Record<string, string>,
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
        server: { type: 'string' },
        pdf: { type: 'string' },
        paper: { type: 'string' },
        zpl: { type: 'string' },
      },
    });
  } catch (e) {
    return usage((e as Error).message.split('\n')[0]!);
  }
  const { values: v } = parsed;
  const [dir, route = '/', ...extra] = parsed.positionals;
  if (!v.text && v.pdf === undefined)
    return usage('pass --text (or --pdf <file> on a print route or a report)');
  const ownPaper = v.paper;
  if (ownPaper !== undefined && ownPaper !== 'A4' && ownPaper !== 'Letter')
    return usage(`unknown paper '${ownPaper}'; A4 or Letter`);
  const zpl = ZPL_DPI.find((n) => String(n) === v.zpl);
  if (v.zpl !== undefined && !zpl) return usage(`unknown dpi '${v.zpl}'; ${ZPL_DPI.join(' or ')}`);
  if (dir === undefined || extra.length) return usage('render needs <dir> and one <route>');
  if (v.lang !== undefined && v.lang !== 'en' && v.lang !== 'tr')
    return usage(`unknown language '${v.lang}'`);
  // Without one, as the person of --user has it.
  let lang: 'en' | 'tr' = v.lang ?? 'en';
  const url = env['DATABASE_URL'];
  const real = v.pglite !== undefined || !!url;
  /** Records and all from a running server, by its API (D-351). */
  const remote = v.server !== undefined && !v.user && v.pglite === undefined;
  if (real && !remote && !v.user) return usage('with a database, pass --user <email>');
  if (v.server !== undefined) {
    const hint =
      'SPECDESK_TOKEN=<API key> specdesk render --text <dir> <route> --server http://localhost:3000';
    if (!remote && !real)
      return usage('--user goes with a database; the server knows the user by the key', hint);
    if (remote && v.as !== undefined)
      return usage('--as goes with a database; the key of somebody with that role shows it', hint);
    if (!/^https?:\/\/[^/]/.test(v.server)) return usage(`'${v.server}' is not an address`, hint);
    if (!env['SPECDESK_TOKEN']) return usage('--server needs an API key in SPECDESK_TOKEN', hint);
  }

  const { model, diagnostics } = await loadSpecDir(dir, overrides);
  if (!model) {
    const lines = diagnostics.map(formatDiagnostic);
    lines.push(`spec has ${diagnostics.length} error(s); run specdesk check`);
    return { code: 1, stdout: lines.join('\n'), stderr: '' };
  }
  await loadComponents(dir, model, { fresh: true });
  if (v.as !== undefined && !model.app.roles.includes(v.as)) {
    return usage(`unknown role '${v.as}'; roles: ${model.app.roles.join(', ')}`);
  }

  // The studio screen (D-091) needs the spec files and the check, not a database.
  const studio = /^\/studio(?:\/(object|view|page|app)\/([a-z_][a-z0-9_]*))?\/?$/.exec(route);
  if (studio) {
    const backend = createStudioBackend(dir);
    const check = await backend.check();
    const files = (await backend.files()).map((f) => f.path);
    const sel = studio[1] && studio[2] ? { kind: studio[1], name: studio[2] } : undefined;
    const appYaml = join(dir, 'views', '_app.yaml');
    const appText = existsSync(appYaml) ? await readFile(appYaml, 'utf8') : '';
    const vm = studioModel(model, check, lang, sel, files, pageNames(appText));
    const out = [renderStudio(vm)];
    const file = vm.selected?.kind === 'object' ? join(dir, vm.selected.file) : undefined;
    let ownFields: string[] = [];
    if (file && existsSync(file)) {
      const own = check.diagnostics.filter((d) => d.file === vm.selected!.file);
      const src = await readFile(file, 'utf8');
      const { rows, error } = objectFields(src, lang, own);
      ownFields = rows.map((r) => r.name);
      out.push(error ?? renderObjectFields(rows));
      if (!error)
        out.push(
          ...[renderRules(rulesOf(src), lang), renderUnique(uniqueOf(src))].filter(Boolean),
          renderAccess(permissionRows(src, model.app.roles, own), workflowOf(src, lang, own)),
        );
    }
    if (vm.selected?.package) {
      // A package object (faz-10/05): its own fields are read-only, an extend file adds more.
      const def = model.objects.find((o) => o.name === vm.selected!.name)!;
      out.push(
        `package: ${vm.selected.package} (${vm.selected.source})`,
        `package fields: ${def.fields
          .map((f) => f.name)
          .filter((n) => !ownFields.includes(n))
          .join(', ')}`,
      );
    }
    if (vm.selected?.kind === 'app') {
      const own = check.diagnostics.filter((d) => d.file === vm.selected!.file);
      const choices = menuChoices(
        model.objects.map((o) => o.name),
        pageNames(appText),
      );
      out.push(renderMenu(menuOf(appText, lang, own), choices, hiddenOf(appText)));
    }
    if (vm.selected?.kind === 'page') {
      const own = check.diagnostics.filter((d) => d.file === vm.selected!.file);
      const info = pageOf(appText, vm.selected.name, lang, own);
      if (info) out.push(renderPage(info));
    }
    const vfile = vm.selected?.kind === 'view' ? join(dir, vm.selected.file) : undefined;
    if (vfile && existsSync(vfile)) {
      const own = check.diagnostics.filter((d) => d.file === vm.selected!.file);
      const src = await readFile(vfile, 'utf8');
      const { object, views, error } = objectViews(src, lang, own);
      const open = views.map((x) => openView(src, x.name, x.type, lang));
      out.push(error ?? renderViews(object, views, open));
    }
    return { code: 0, stdout: out.join('\n'), stderr: '' };
  }

  // A public form needs no records and no user (faz-21/04b).
  const asked = /^\/f\/([^/?]*)\/?(?:\?.*)?$/.exec(route);
  if (asked) {
    const forms = model.app.forms ?? [];
    const form = forms.find((f) => f.name === asked[1]);
    if (!form)
      return usage(
        `no form '${asked[1]}'; ${forms.length ? `forms: ${forms.map((f) => f.name).join(', ')}` : 'app.yaml names none'}`,
      );
    const def = model.objects.find((o) => o.name === form.object)!;
    const info = formInfo(model, form, def) as PublicForm;
    return { code: 0, stdout: renderPublicForm(info, lang), stderr: '' };
  }

  let db: Db;
  let ctx: Ctx;
  let now = new Date();
  const server = remote ? httpServer(v.server!, env['SPECDESK_TOKEN']!) : undefined;
  if (server) {
    if (/^\/(admin|_account)(\/|$)/.test(route.split('?')[0]!))
      return usage(`${route} is read from the database, not by --server`);
    db = NO_DB;
    try {
      ctx = await server.who();
    } catch (e) {
      if (e instanceof SourceError) return refused(e);
      throw e;
    }
  } else if (real) {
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
    if (v.lang === undefined && (await pf.userLang(user.id)) === 'tr') lang = 'tr';
  } else {
    ({ db, ctx } = await sampleDb(model));
    now = SAMPLE_NOW;
  }
  if (v.as !== undefined) ctx = { ...ctx, roles: [v.as] };

  const spec = model;
  try {
    // The code of the app runs only for a screen that may ask it.
    const routes = spec.components?.some((c) => c.calls) ? await loadRoutes(dir, spec) : undefined;
    const source = server?.source ?? createRecordSource(db, spec, ctx, now, routes);
    if (v.server !== undefined && !server)
      source.signals = signalsOf(v.server, env['SPECDESK_TOKEN']!);
    else if (!real && !server)
      source.signals = sampleSignals(spec, source.list.bind(source), () => now);
    const model = modelFor(spec, ctx.roles);
    const paper = ownPaper ?? model.app.paper ?? 'A4';
    const o: ViewOptions = { lang, roles: ctx.roles!, userId: ctx.userId!, now };
    const [path = '', query = ''] = route.split('?');
    const [object, id, ...more] = path.split('/').filter(Boolean);
    const viewName = id === 'views' && more.length >= 1 ? more[0]! : undefined;
    const detail = viewName ? more[1] : undefined;
    const print = !viewName && ['print', 'send', 'email'].includes(more[0] ?? '');
    if (more.length > (viewName ? 2 : print ? 2 : 0)) return usage(`unknown route '${route}'`);
    const onReport = !!viewName && findView(model, object!, viewName)?.type === 'report';
    if (v.pdf !== undefined && more[0] !== 'print' && (!onReport || zpl))
      return usage('--pdf needs a print route /<object>/<id>/print, or a report');
    /** The logo at the top of a paper; a running server keeps the one of its organisation. */
    const logoOf = (company: PrintViewModel['company']) =>
      server ? readLogo(dir, company?.logo) : companyLogo(db, dir, ctx.tenantId!, company);
    /** The form of `new`, `@n` (n-th record in default order), a record id or its number. */
    const formOf = async (ref: string): Promise<FormViewModel | CliResult> => {
      const recordId = ref === 'new' ? undefined : await idOf(ref);
      if (typeof recordId === 'object') return recordId;
      const def = model.objects.find((x) => x.name === object)!;
      const start = ref === 'new' ? formStart(def, query) : {};
      if (start.copy) {
        const from = await idOf(start.copy);
        if (typeof from === 'object') return from;
        start.copy = from;
      }
      const vm = await loadFormView(source, model, object!, recordId, o, start);
      const quiet = vm?.id && (await loadSilence(source, model, object!, vm.id, o));
      if (quiet) vm.silence = quiet;
      const live = vm?.id && (await loadRecordSignals(source, model, object!, vm.id, o));
      if (live) vm.signals = live;
      const missing = start.copy ?? ref;
      return vm ?? { code: 1, stdout: `${object} DA003 record ${missing} not found`, stderr: '' };
    };
    /** The id behind `@n`, an id or a record number. */
    const idOf = async (ref: string, of = object!): Promise<string | CliResult> => {
      if (/^@\d+$/.test(ref)) {
        const n = Number(ref.slice(1));
        const page = await source.list(of, `limit=1&offset=${Math.max(0, n - 1)}`);
        const id = page.rows[0]?.id;
        return id ?? { code: 1, stdout: `${of} DA003 no record ${ref}`, stderr: '' };
      }
      if (ID_RE.test(ref)) return ref;
      const doc = await find(
        {
          get: async () => undefined,
          list: async (q) => (await source.list(of, q)).rows as Doc[],
        },
        model.objects.find((x) => x.name === of)!,
        decodeURIComponent(ref),
      );
      if (typeof doc !== 'string') return doc.id;
      // Several with this title: their numbers.
      if (doc.includes('not one alone')) return { code: 1, stdout: doc, stderr: '' };
      const view = model.views?.some((x) => x.object === object && x.name === ref);
      return usage(
        `'${ref}' is not an id, the number, title or unique value of a record, @n or new`,
        view ? `for the view: /${object!}/views/${ref}` : undefined,
      );
    };
    if (object === undefined) {
      const theme = model.app.theme ? themeSummary(model.app.theme) : undefined;
      return { code: 0, stdout: renderNav(model.app.name, navGroups(model, o), theme), stderr: '' };
    }
    // As the API refuses it; samples have no admin and show the screen to everybody.
    if (real && object === 'admin' && !ctx.roles!.includes(ADMIN_ROLE))
      return {
        code: 1,
        stdout: `/admin AU006 needs the ${ADMIN_ROLE} role; the user has ${ctx.roles!.join(', ')}`,
        stderr: '',
      };
    if (object === 'admin' && id === 'integrations' && !more.length) {
      const items = await createIntegrations(db).list(ctx.tenantId!);
      return {
        code: 0,
        stdout: renderIntegrations(integrationsView(items, lang, model)),
        stderr: '',
      };
    }
    if (object === 'admin' && id === 'people' && !more.length) {
      const people = createPeople(db, { model: spec });
      const data = { people: await people.list(ctx.tenantId!), roles: people.roles, links: true };
      return { code: 0, stdout: renderPeople(peopleView(data, lang, model.app)), stderr: '' };
    }
    if (object === 'admin' && id === 'organisation' && !more.length) {
      const own = await createOrganisations(db).get(ctx.tenantId!);
      const found = await source.historyCheck!();
      const history = await historyCheckView(source, model, found, lang);
      const vm = organisationView(own, lang);
      return { code: 0, stdout: renderOrganisation(vm, history), stderr: '' };
    }
    if (object === '_account' && id === undefined) {
      const step = createSecondStep(db, { issuer: model.app.name });
      const own = createSessions(db, { app: model.app.name, label: () => model.app.name });
      const user = (await source.members()).find((m) => m.id === ctx.userId)!;
      const data = {
        sessions: await own.list(ctx.userId!, ctx.tenantId!, ctx.userId!),
        events: await own.events(ctx.userId!),
        password: true,
      };
      // This command does not know the server's SECRET_KEY: shown as a server with one shows it.
      const state = { ...(await step.state(ctx.userId!)), available: true };
      const vm = accountView(user, data, state, { lang, zone: model.app.timezone });
      return { code: 0, stdout: renderAccount(vm), stderr: '' };
    }
    if (object === '_work' && id === undefined)
      return { code: 0, stdout: renderWork(await loadWork(source, model, o)), stderr: '' };
    if (id === '_deleted' && !more.length) {
      if (!model.objects.some((x) => x.name === object)) return usage(`no object '${object}'`);
      return {
        code: 0,
        stdout: renderDeleted(await loadDeleted(source, model, object, query, o)),
        stderr: '',
      };
    }
    if (id === '_repeats' && !more.length) {
      if (!model.objects.some((x) => x.name === object && x.repeat))
        return usage(`no object '${object}' with repeat: true`);
      const vm = await loadRepeats(source, model, object, o);
      return { code: 0, stdout: renderRepeats(vm), stderr: '' };
    }
    if (object === '_proposals' && id === undefined) {
      const decided = new URLSearchParams(query).has('decided');
      const vm = await loadProposals(source, model, o, decided);
      return { code: 0, stdout: renderProposals(vm), stderr: '' };
    }
    if (object === '_search' && id === undefined) {
      const q = new URLSearchParams(query).get('q') ?? '';
      if (!q.trim()) return usage('/_search needs q=<words>');
      const vm = await loadSearch(source, model, q, o);
      return { code: 0, stdout: renderSearch(vm), stderr: '' };
    }
    if (object === '_inbox' && id === undefined) {
      return { code: 0, stdout: renderInbox(await loadInbox(source, model, lang)), stderr: '' };
    }
    if (object === 'p') {
      const page = model.pages?.find((p) => p.name === id);
      const closed = page ? undefined : spec.pages?.find((p) => p.name === id);
      if (closed && !more.length)
        return {
          code: 1,
          stdout: `/p/${closed.name} is for ${closed.roles!.join(', ')}, not for ${ctx.roles!.join(', ')}`,
          stderr: '',
        };
      if (!page || more.length) return usage(`unknown page '${id ?? ''}'; routes: ${ROUTES}`);
      // A record is chosen by `@n`, its number or its id, as elsewhere.
      const asked = new URLSearchParams(query);
      for (const f of page.filters ?? []) {
        const ref = asked.get(f.name);
        if (f.kind !== 'link' || !ref || ref.startsWith('$') || f.to === 'user') continue;
        const found = await idOf(ref, f.to!);
        if (typeof found === 'object') return found;
        asked.set(f.name, found);
      }
      const known = pageFilters(model, page, asked.toString(), o);
      for (const [name, value] of asked) {
        if (name === PICK) {
          const shown = openedPage(page, openOf(model, page, asked.toString(), o));
          if (!pickOf(model, shown, asked.toString(), o))
            return usage(
              `'${value}' is no part of a chart of /p/${page.name}`,
              'the text of the page says under each chart what ?_pick= takes',
            );
          continue;
        }
        if (name === OPEN) {
          if (!openOf(model, page, asked.toString(), o))
            return usage(
              `'${value}' opens no chart of /p/${page.name}`,
              'a year, quarter or month of a chart that says "opens by", e.g. ?_in=order.order_date@month:2027-05-01',
            );
          continue;
        }
        const f = known.find((x) => x.name === name);
        const on = `/p/${page.name}`;
        if (!f)
          return usage(
            `${on} has no filter '${name}'; filters: ${known.map((x) => x.name).join(', ') || 'none'}`,
          );
        if (value !== f.value) {
          const options =
            f.options?.map((x) => x.value).join(', ') ?? `$user or the id of a ${f.to}`;
          const days = f.kind === 'period' ? ', 2026-01-01..2026-03-31' : '';
          return usage(`'${value}' is no choice of filter '${name}' of ${on}: ${options}${days}`);
        }
      }
      const vm = await loadDashboard(source, model, page, o, asked.toString());
      const live = vm.blocks.flatMap((b) => (b.kind === 'signal' ? [b] : []));
      await fillSilence(source, model, live, o);
      return { code: 0, stdout: renderDashboard(vm, { now, lang }), stderr: '' };
    }
    if (!model.objects.some((d) => d.name === object)) {
      const now = nowCalled(model, object!);
      return usage(
        `unknown object '${object}'; ${now ? `it is '${now}' now` : `routes: ${ROUTES}`}`,
      );
    }
    if (print) {
      const ref = id!;
      const recordId = await idOf(ref);
      if (typeof recordId === 'object') return recordId;
      const pv = more[1];
      if (more[0] === 'email') {
        const all = spec.objects.find((d) => d.name === object)!.emails ?? [];
        const own = model.objects.find((d) => d.name === object)!.emails ?? [];
        // The admin screen lists them too: what they say of the record is as this person sees it.
        const rules = ctx.roles!.includes(ADMIN_ROLE) ? all : own;
        if (!rules.length && all.length)
          return {
            code: 1,
            stdout: `${object} PE001 its emails are for ${ADMIN_ROLE}: they may name fields this person does not see`,
            stderr: '',
          };
        const e = rules.find((x) => x.name === pv);
        if (!e)
          return usage(
            `unknown email '${pv ?? ''}' of ${object}; emails: ${rules.map((x) => x.name).join(', ') || 'none'}`,
          );
        // In the language it goes out in, whoever looks; another one when asked for and there.
        const first = emailLang(model);
        const ask = v.lang !== undefined && emailSpeaks(e, v.lang) ? v.lang : undefined;
        const fill = (words: ReturnType<typeof emailWords>, to: string) =>
          fillMessage(source, model, object, recordId!, words, { ...o, ...writesIn(to) });
        // At a server nobody tells who reads what.
        const here = !ask && db && ctx.tenantId;
        const written =
          recordId && here ? await writtenEmail(db!, ctx.tenantId, model, e, fill) : undefined;
        const lang = written?.lang ?? ask ?? first;
        const m =
          written ?? (recordId && !here ? await fill(emailWords(e, lang, first), lang) : undefined);
        if (!m) return { code: 1, stdout: `${object} DA003 record ${ref} not found`, stderr: '' };
        const on =
          e.on ??
          `${e.before ?? e.after} day${(e.before ?? e.after) === 1 ? '' : 's'} ${e.after === undefined ? 'before' : 'after'} ${e.date}`;
        const file = e.print === undefined ? {} : { file: `${m.recordName}.pdf` };
        const text = renderEmail({ ...m, ...file, object, lang, name: e.name, on });
        return { code: 0, stdout: text, stderr: '' };
      }
      if (pv !== undefined && findView(model, object, pv)?.type !== 'print')
        return usage(`unknown print view '${pv}' of ${object}`);
      if (more[0] === 'send') {
        const m = recordId ? await loadMessage(source, model, object, recordId, pv, o) : undefined;
        if (!m)
          return { code: 1, stdout: `${object} DA003 nothing to send for ${ref}`, stderr: '' };
        return { code: 0, stdout: renderMessage(m), stderr: '' };
      }
      const vm = recordId ? await loadPrintView(source, model, object, recordId, pv, o) : undefined;
      if (!vm) return { code: 1, stdout: `${object} DA003 record ${ref} not found`, stderr: '' };
      if (zpl && v.pdf !== undefined) {
        if (!vm.label || !('paper' in vm.label))
          return usage('--format zpl needs a print view with paper: {width, height}');
        const bytes = await printZpl([vm], zpl, env['PUBLIC_URL']?.replace(/\/+$/, ''));
        await writeFile(v.pdf, bytes);
        const { width, height } = vm.label.paper;
        const out = `wrote ${v.pdf}: ${object} ${vm.recordName}, ZPL ${width} x ${height} mm, ${zpl} dpi`;
        return { code: 0, stdout: out, stderr: '' };
      }
      if (v.pdf !== undefined) {
        const logo = await logoOf(vm.company);
        const pdf = await printPdf(vm, {
          paper,
          ...(logo ? { logo } : {}),
          ...(env['PUBLIC_URL'] ? { origin: env['PUBLIC_URL'].replace(/\/+$/, '') } : {}),
          now,
        });
        await writeFile(v.pdf, pdf);
        const kb = Math.ceil(pdf.length / 1024);
        const out = `wrote ${v.pdf}: ${object} ${vm.recordName}, ${pdfPageCount(pdf)} page(s), ${kb} KB`;
        return { code: 0, stdout: out, stderr: '' };
      }
      return { code: 0, stdout: renderPrint(vm), stderr: '' };
    }
    if (viewName) {
      const view = findView(model, object, viewName);
      // Who reads the database may know that it is there; at a server nobody tells.
      const hidden = server ? undefined : findView(spec, object, viewName);
      if (!view && hidden)
        return usage(`view '${viewName}' of ${object} is for ${rolesOf(hidden)}`);
      if (!view) {
        const names = (model.views ?? []).filter((x) => x.object === object).map((x) => x.name);
        return usage(
          `unknown view '${viewName}' of ${object}; views: ${names.join(', ') || 'none'}`,
        );
      }
      if (view.type === 'calendar') {
        const vm = await loadCalendarView(source, model, object, viewName, query, o);
        return { code: 0, stdout: renderCalendar(vm, lang), stderr: '' };
      }
      if (view.type === 'gantt') {
        if (detail) return usage(`unknown route '${route}'`);
        const vm = await loadGanttView(source, model, object, viewName, query, o);
        return { code: 0, stdout: renderGantt(vm), stderr: '' };
      }
      if (view.type === 'report') {
        if (detail) return usage(`unknown route '${route}'`);
        const vm = await loadReportView(source, model, object, viewName, query, o);
        if (v.pdf !== undefined) {
          const page = await reportPaper(source, model, vm, o);
          const logo = await logoOf(page.company);
          const pdf = await reportPdf(page, { paper, ...(logo ? { logo } : {}), now });
          await writeFile(v.pdf, pdf);
          const kb = Math.ceil(pdf.length / 1024);
          const out = `wrote ${v.pdf}: ${vm.title}, ${pdfPageCount(pdf)} page(s), ${kb} KB`;
          return { code: 0, stdout: out, stderr: '' };
        }
        const watched =
          view.measures.some((m) => m.watch) && source.watches
            ? await watchModels(source, model, await source.watches(object, viewName), o)
            : [];
        return { code: 0, stdout: renderReport(vm, watched, lang), stderr: '' };
      }
      if (view.type === 'tree') {
        if (detail) return usage(`unknown route '${route}'`);
        const { top, nodes } = await loadTree(source, model, object, viewName, query, o);
        return { code: 0, stdout: renderTree(top, nodes), stderr: '' };
      }
      if (view.type === 'kanban') {
        const vm = await loadBoardView(source, model, object, viewName, query, o);
        return { code: 0, stdout: renderBoard(vm), stderr: '' };
      }
      if (view.type !== 'list' && view.type !== 'master_detail')
        return usage(
          view.type === 'print'
            ? `a print is of one record: /${object}/@1/print/${view.name}`
            : `${view.type} views are not rendered yet`,
        );
      if (detail && view.type !== 'master_detail') return usage(`unknown route '${route}'`);
      const vm = await loadListView(source, model, object, query, o, viewName);
      if (!detail) return { code: 0, stdout: renderList(vm), stderr: '' };
      // @n counts in the list shown, i.e. the view's order.
      const n = /^@(\d+)$/.exec(detail);
      const form = await formOf(n ? (vm.rows[Number(n[1]) - 1]?.id ?? detail) : detail);
      if ('stdout' in form) return form;
      return { code: 0, stdout: `${renderList(vm)}\n\n${renderForm(form, lang)}`, stderr: '' };
    }
    if (id === undefined) {
      return {
        code: 0,
        stdout: renderList(await loadListView(source, model, object, query, o)),
        stderr: '',
      };
    }
    const form = await formOf(id);
    if ('stdout' in form) return form;
    return { code: 0, stdout: renderForm(form, lang), stderr: '' };
  } catch (e) {
    if (e instanceof SourceError) return refused(e);
    throw e;
  } finally {
    await db.close();
  }
}

export const PRINT_USAGE =
  'usage: specdesk print <dir> <object> <id|@n> --out <file> [--view <name>] [--format zpl [--dpi 300]] [--lang tr] [--paper Letter] [--pglite <path> --user <email>]';

/** `specdesk print`: a record's print format as a PDF file (D-113) or ZPL (D-341); `render --pdf` underneath. */
export async function printCommand(
  args: readonly string[],
  env: Record<string, string | undefined> = process.env,
): Promise<CliResult> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        out: { type: 'string' },
        view: { type: 'string' },
        format: { type: 'string' },
        dpi: { type: 'string' },
        pglite: { type: 'string' },
        user: { type: 'string' },
        tenant: { type: 'string' },
        as: { type: 'string' },
        lang: { type: 'string' },
        paper: { type: 'string' },
      },
    });
  } catch (e) {
    return {
      code: 2,
      stdout: '',
      stderr: `${(e as Error).message.split('\n')[0]!}\n${PRINT_USAGE}`,
    };
  }
  const { values: v, positionals: p } = parsed;
  if (p.length !== 3 || !v.out) return { code: 2, stdout: '', stderr: PRINT_USAGE };
  const wrong =
    v.format !== undefined && !['pdf', 'zpl'].includes(v.format)
      ? `unknown format '${v.format}'; pdf or zpl`
      : v.dpi !== undefined && v.format !== 'zpl'
        ? '--dpi goes with --format zpl'
        : undefined;
  if (wrong) return { code: 2, stdout: '', stderr: `${wrong}\n${PRINT_USAGE}` };
  const [dir, object, id] = p as [string, string, string];
  const route = `/${object}/${id}/print${v.view ? `/${v.view}` : ''}`;
  const pass: string[] = v.format === 'zpl' ? ['--zpl', v.dpi ?? '203'] : [];
  for (const k of ['pglite', 'user', 'tenant', 'as', 'lang', 'paper'] as const)
    if (v[k] !== undefined) pass.push(`--${k}`, v[k]);
  return renderCommand([dir, route, '--pdf', v.out, ...pass], env);
}
