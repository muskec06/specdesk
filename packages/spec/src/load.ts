// SPDX-License-Identifier: AGPL-3.0-or-later
import { join } from 'node:path';
import { canonical } from './canonical.js';
import { checkViewCodes } from './code-check.js';
import { checkAsked, checkReached, COMPONENT_FILE, readComponents } from './components.js';
import { sortDiagnostics, type Diagnostic } from './diagnostics.js';
import { checkEmails, emailLanguages, screenLanguages } from './email-check.js';
import { namesClash, namingTokens } from './form-fields.js';
import { checkHookCode, type AllowedLine } from './hook-check.js';
import { hookTypes, sameTypes } from './hook-types.js';
import { checkMadeNames, checkTranslations } from './i18n.js';
import { parseWith } from './issues.js';
import {
  checkApp,
  checkAttention,
  checkCurrencies,
  checkDrafts,
  checkHooks,
  checkJobs,
  checkRoleLabels,
  checkTheme,
  checkViewRoles,
  checkWatches,
  checkWebhooks,
  checkWidgets,
  DECLARATIONS,
  exportsOf,
  HOOK_FILE,
} from './load-app.js';
import {
  checkDbNames,
  checkObjects,
  checkRowRule,
  fieldsOf,
  parseFields,
  parsePermissions,
  type ParsedField,
  type ParsedObject,
} from './load-fields.js';
import type { Permission, SpecModel } from './model.js';
import { percentWarnings } from './percent.js';
import { checkPersonalCopies } from './personal.js';
import { checkForms } from './public-forms.js';
import {
  appSchema,
  extendSchema,
  objectSchema,
  routeSchema,
  serverSchema,
  signalSchema,
  type AppInput,
  type ExtendInput,
} from './schema.js';
import { parseRoutes } from './routes.js';
import { checkSignals, signalWarnings } from './signals.js';
import { SourceFile } from './source.js';
import { didYouMean, isPlainObject } from './util.js';
import { objectFields } from './view-fields.js';
import { parseViews } from './views.js';

export interface SpecSource {
  /** Path used in diagnostics, e.g. "examples/purchasing/objects/supplier.yaml". */
  path: string;
  text: string;
  /** Set for files of an app package (D-125). */
  package?: string;
}

export interface LoadResult {
  /** Present only when there are no diagnostics. */
  model?: SpecModel;
  diagnostics: Diagnostic[];
  /** Problems that do not stop the app (IN001), only with a model. */
  warnings?: Diagnostic[];
  /** Lines of hooks that may ask the machine, with their reasons (HK003); only when there are any. */
  allowed?: AllowedLine[];
}

interface Extension {
  src: SourceFile;
  def: ExtendInput;
  fields: ParsedField[];
  permissions?: Record<string, Permission>;
}

/** Loads, validates and normalizes a set of spec files. Pure: no file system access. */
export function loadSpec(sources: readonly SpecSource[], opts: { root?: string } = {}): LoadResult {
  const isHook = (p: string) => HOOK_FILE.test(p);
  const isComponent = (p: string) => COMPONENT_FILE.test(p);
  const pkgOf = new Map<SourceFile, string>();
  const files = sources
    .filter((s) => !isHook(s.path) && !isComponent(s.path) && !DECLARATIONS.test(s.path))
    .map((s) => {
      const f = new SourceFile(s.path, s.text);
      if (s.package !== undefined) pkgOf.set(f, s.package);
      return f;
    });
  const comps = readComponents(sources.filter((s) => isComponent(s.path)));
  const extra: Diagnostic[] = [...comps.diagnostics];
  const hookExports = new Map<string, Set<string>>();
  const allowed: AllowedLine[] = [];
  for (const s of sources.filter((x) => isHook(x.path))) {
    const stem = HOOK_FILE.exec(s.path)![1]!;
    if (s.package !== undefined && (stem === '_jobs' || stem === '_routes'))
      extra.push({
        file: s.path,
        line: 1,
        col: 1,
        code: 'PK005',
        message: `${stem === '_jobs' ? 'scheduled jobs' : 'routes'} belong to the app, not a package`,
        hint: `move the functions to the app's hooks/${stem}.ts`,
      });
    hookExports.set(`${s.package ?? ''}:${stem}`, exportsOf(s.text));
    const code = checkHookCode(s.path, s.text);
    extra.push(...code.diagnostics);
    allowed.push(...code.allowed);
  }
  const apps: { src: SourceFile; def: AppInput }[] = [];
  const objects: ParsedObject[] = [];
  const viewFiles: { src: SourceFile; data: Record<string, unknown>; pkg?: string }[] = [];
  const extensions: Extension[] = [];
  const appViewFiles: { src: SourceFile; data: Record<string, unknown> }[] = [];
  let appSeen = false;

  for (const src of files) {
    const data = src.data;
    if (data === undefined) continue;
    const pkg = pkgOf.get(src);
    if (isPlainObject(data) && 'views' in data) {
      viewFiles.push(pkg === undefined ? { src, data } : { src, data, pkg });
      continue;
    }
    if (isPlainObject(data) && !('app' in data) && ('menu' in data || 'pages' in data)) {
      if (pkg !== undefined)
        src.diag('PK005', [], 'the menu and pages belong to the app, not a package');
      else appViewFiles.push({ src, data });
      continue;
    }
    if (isPlainObject(data) && 'extend' in data) {
      const keys = Object.keys(extendSchema.shape);
      const { object, ...rest } = data;
      // Read as an extension: one error, not a second object and its missing fields (faz-17/05).
      if (object !== undefined)
        src.diag('SD010', ['object'], "'object' cannot stand beside 'extend'", {
          key: true,
          hint: "delete the 'object' line: extend names the object",
        });
      const def = parseWith(src, extendSchema, rest, [], () => keys);
      const raw = data['fields'];
      const fields = isPlainObject(raw) ? parseFields(src, raw, ['fields'], false) : [];
      const rawPerms = data['permissions'];
      if (def)
        extensions.push(
          isPlainObject(rawPerms)
            ? { src, def, fields, permissions: parsePermissions(src, rawPerms) }
            : { src, def, fields },
        );
      continue;
    }
    if (pkg !== undefined && isPlainObject(data) && 'app' in data) {
      src.diag('PK005', ['app'], 'a package cannot define an app', { key: true });
      continue;
    }
    // views/<object>.yaml with the views at the top level (faz-17/05).
    if (isPlainObject(data) && !('app' in data) && /(^|\/)views\/(?!_app\.)[^/]+$/.test(src.path)) {
      const lacks = 'object' in data ? 'views' : 'object';
      src.diag('SD011', [], `missing required key '${lacks}'`, {
        hint: 'object: <object>, views: { list: { type: list, columns: [<field>] } }; see schema views',
      });
      continue;
    }
    if (!isPlainObject(data) || (!('object' in data) && !('app' in data))) {
      src.diag('SD002', [], 'spec file must be a map with a top-level app or object key');
      continue;
    }
    if ('object' in data) {
      const keys = Object.keys(objectSchema.shape);
      const def = parseWith(src, objectSchema, data, [], () => keys);
      const raw = data['fields'];
      const fields = isPlainObject(raw) ? parseFields(src, raw, ['fields'], false) : [];
      const rawPerms = data['permissions'];
      const permissions = isPlainObject(rawPerms) ? parsePermissions(src, rawPerms) : {};
      if (def)
        objects.push({ src, def, fields, permissions, ...(pkg !== undefined ? { pkg } : {}) });
    } else {
      const keys = Object.keys(appSchema.shape);
      appSeen = true;
      const def = parseWith(src, appSchema, data, [], (rel) =>
        rel.length === 2 && rel[0] === 'signals'
          ? Object.keys(signalSchema.shape)
          : rel.length === 2 && rel[0] === 'routes'
            ? Object.keys(routeSchema.shape)
            : rel.length === 2 && rel[0] === 'servers'
              ? Object.keys(serverSchema.shape)
              : keys,
      );
      if (def) apps.push({ src, def });
    }
  }

  const app = checkApp(apps);
  applyExtensions(objects, extensions);
  if (!app && !appSeen && files.every((f) => f.data !== undefined)) {
    const file = opts.root === undefined ? 'app.yaml' : join(opts.root, 'app.yaml');
    extra.push({ file, line: 1, col: 1, code: 'SD040', message: 'app.yaml not found' });
  }
  checkObjects(objects, app?.def);
  checkWidgets(objects, comps.components);
  checkHooks(objects, hookExports);
  if (app) checkJobs(app, hookExports);
  const routes = app
    ? parseRoutes(
        app,
        objects,
        hookExports,
        sources.find((s) => s.package === undefined && /hooks[\\/]_routes\.ts$/.test(s.path)),
      )
    : undefined;
  extra.push(...(routes?.diagnostics ?? []));
  if (app) checkWebhooks(app, objects);
  if (app)
    checkForms(app, objects, (path, where, object) =>
      checkRowRule(app.src, path, where, objectFields(objects.map(fieldsOf)).get(object)!),
    );
  if (app) {
    checkSignals(app, objects);
    const named = sources.filter((s) => isComponent(s.path));
    extra.push(...checkAsked(named, Object.keys(app.def.signals ?? {})));
    const names = [...objects.map((o) => o.def.object), 'user'];
    const methods = new Map(routes?.routes.map((r) => [r.name, r.def.method]));
    extra.push(...checkReached(named, comps.components, names, methods));
  }
  if (app) checkTheme(app);
  if (app) checkRoleLabels(app);
  if (app) {
    checkDbNames(app, objects);
    checkCurrencies(app, objects);
  }
  const fieldMap = objectFields(objects.map(fieldsOf));
  const views = parseViews(
    viewFiles,
    appViewFiles,
    fieldMap,
    comps.components,
    app?.def.roles,
    app?.def.signals,
  );
  for (const o of objects)
    for (const [name, t] of Object.entries(o.def.workflow?.transitions ?? {})) {
      if (t.send === undefined) continue;
      const can = views.views.filter(
        (v) => v.object === o.def.object && v.type === 'print' && v.send !== undefined,
      );
      if (!can.some((v) => v.name === t.send))
        o.src.diag(
          'WF012',
          ['workflow', 'transitions', name, 'send'],
          `'${t.send}' is not a print view of ${o.def.object} with 'send'`,
          can.length ? { hint: `views: ${can.map((v) => v.name).join(', ')}` } : {},
        );
    }
  for (const o of objects)
    checkEmails(o, views.views, fieldMap, (path, where) =>
      checkRowRule(o.src, path, where, fieldMap.get(o.def.object)!),
    );

  const diagnostics = sortDiagnostics([...extra, ...files.flatMap((f) => f.diagnostics)]);
  if (diagnostics.length > 0 || !app) return { diagnostics };
  const model = canonical(app.def, objects, routes?.routes);
  if (views.views.length) model.views = views.views;
  for (const o of model.objects)
    for (const f of o.fields)
      if (f.belongs && model.objects.find((x) => x.name === f.to)?.workflow?.amend)
        f.revisable = true;
  for (const v of views.views)
    if (v.type === 'tree')
      for (const f of model.objects.find((o) => o.name === v.object)?.fields ?? [])
        if (f.name === v.parent) f.tree = true;
  if (views.menu) model.menu = views.menu;
  if (views.hidden) model.hidden = views.hidden;
  if (views.pages) model.pages = views.pages;
  if (comps.components.size)
    model.components = [...comps.components.values()].map((c) => ({
      name: c.name,
      props: c.props,
      data: c.data,
      view: c.view,
      ...(c.edits ? { edits: c.edits } : {}),
      ...(c.writes ? { writes: c.writes } : {}),
      ...(c.calls ? { calls: c.calls } : {}),
    }));
  checkWatches(model, viewFiles);
  checkDrafts(model, viewFiles);
  checkViewRoles(model, viewFiles);
  checkAttention(model, appViewFiles[0]?.src);
  checkViewCodes(model, viewFiles);
  const wrong = sortDiagnostics([...viewFiles, ...appViewFiles].flatMap((v) => v.src.diagnostics));
  if (wrong.length) return { diagnostics: wrong };
  const languages = model.app.languages;
  const clashing = objects.flatMap((o): Diagnostic[] => {
    const naming = o.def.naming;
    const tokens = namingTokens(naming);
    if (!namesClash(naming)) return [];
    if (
      model.objects.some(
        (m) => m.name === o.def.object && m.fields.some((f) => f.unique && tokens.includes(f.name)),
      )
    )
      return [];
    return [
      {
        file: o.src.path,
        ...o.src.at(['naming']),
        code: 'SD058',
        message: `two records can get the same name from '${naming}'; the second one is refused`,
      },
    ];
  });
  const types = sources.find(
    (s) => s.package === undefined && /(?:^|[\\/])hooks[\\/]_types\.d\.ts$/.test(s.path),
  );
  const behind: Diagnostic[] =
    types && !sameTypes(types.text, hookTypes(model))
      ? [
          {
            file: types.path,
            line: 1,
            col: 1,
            code: 'HK004',
            message: 'the types are not those of the spec',
            hint: `write them again: specdesk types ${opts.root ?? '<dir>'}`,
          },
        ]
      : [];
  const warnings = sortDiagnostics([
    ...behind,
    ...(app ? signalWarnings(app.src, app.def.signals) : []),
    ...clashing,
    ...views.unseen,
    ...unseenParts(model, (name) => objects.find((o) => o.def.object === name)?.src),
    ...(languages ? checkTranslations(files, languages) : []),
    ...(languages && app ? screenLanguages(app.src, languages) : []),
    ...objects.flatMap((o) => emailLanguages(o, objectFields(objects.map(fieldsOf)), languages)),
    // A package has its own translators.
    ...(languages && app
      ? checkMadeNames(
          app.src,
          files.filter((f) => !pkgOf.has(f)),
          languages,
        )
      : []),
    ...percentWarnings(objects),
    ...checkPersonalCopies(
      model.objects,
      (name) => objects.find((o) => o.def.object === name)?.src,
      model.app.forms,
      app?.src,
    ),
  ]);
  return {
    diagnostics,
    model,
    ...(warnings.length ? { warnings } : {}),
    ...(allowed.length ? { allowed } : {}),
  };
}

/** VW025: parts of a record that no form of it names. */
function unseenParts(
  model: SpecModel,
  sourceOf: (object: string) => SourceFile | undefined,
): Diagnostic[] {
  return model.objects.flatMap((o) => {
    const link = o.fields.find((f) => f.belongs);
    const src = sourceOf(o.name);
    if (!link?.to || !src || !model.objects.some((x) => x.name === link.to)) return [];
    const shown = model.views?.some(
      (v) =>
        v.type === 'form' && v.object === link.to && v.related?.some((r) => r.object === o.name),
    );
    if (shown) return [];
    return [
      {
        file: src.path,
        ...src.at(['fields', link.name, 'belongs']),
        code: 'VW025',
        message: `no form of '${link.to}' shows its ${o.name} records`,
        hint: `views/${link.to}.yaml, form: related: [{ object: ${o.name}, link_field: ${link.name} }]`,
      },
    ];
  });
}

/**
 * `extend: <object>` files (D-125): add their fields to the object (a clash names both
 * files) and replace its permissions when they give some.
 */
function applyExtensions(objects: ParsedObject[], extensions: Extension[]): void {
  for (const x of extensions) {
    const target = objects.find((o) => o.def.object === x.def.extend);
    if (!target) {
      x.src.diag('PK006', ['extend'], `object '${x.def.extend}' not found`, {
        hint: didYouMean(
          x.def.extend,
          objects.map((o) => o.def.object),
        ),
      });
      continue;
    }
    for (const f of x.fields) {
      const had = target.fields.find((g) => g.name === f.name);
      if (had) {
        x.src.diag('PK007', f.path, `field '${f.name}' is already defined`, {
          key: true,
          hint: `in ${(had.src ?? target.src).path}; give the new field another name`,
        });
        continue;
      }
      target.fields.push(f);
      target.def.fields[f.name] = x.def.fields![f.name];
    }
    if (x.permissions) {
      target.permissions = x.permissions;
      target.def.permissions = x.def.permissions ?? {};
      target.permSrc = x.src;
    }
  }
}
