// SPDX-License-Identifier: AGPL-3.0-or-later
import { CODES } from './codes.js';
import { RATE_FIELDS } from './currency.js';
import { accentHex, accentProblem, THEME_ACCENTS, type ThemeDef } from './theme.js';
import {
  checkExpr,
  exprRefs,
  exprTypeOf,
  workedText,
  ExprError,
  parseExpr,
  type ExprScope,
  type ExprType,
} from './expr.js';
import { basename, extname, join } from 'node:path';
import { sortDiagnostics, type Diagnostic } from './diagnostics.js';
import { checkEmails } from './email-check.js';
import { canonicalChecks, canonicalGuards } from './checks.js';
import { canonicalEmails } from './emails.js';
import { checkPattern, checkUnique } from './pattern-check.js';
import { checkChecks } from './rule-check.js';
import { parseWith } from './issues.js';
import type {
  AppDef,
  Block,
  Field,
  FormOffer,
  I18nText,
  ObjectDef,
  Permission,
  SignalDef,
  SpecModel,
} from './model.js';
import {
  FIELD_SCHEMAS,
  FIELD_TYPES,
  HOOK_EVENTS,
  OPERATIONS,
  LIST_PARAMS,
  RESERVED_FIELD_NAMES,
  RESERVED_OBJECT_PREFIX,
  BUILTIN_OBJECTS,
  appSchema,
  extendSchema,
  objectSchema,
  permissionOps,
  permissionRuleSchema,
  signalSchema,
  type AppInput,
  type ExtendInput,
  type FieldInput,
  type FieldType,
  type ObjectInput,
  type SignalInput,
} from './schema.js';
import { hookTypes, sameTypes } from './hook-types.js';
import { checkHookCode, type AllowedLine } from './hook-check.js';
import { checkFieldCodes, checkViewCodes } from './code-check.js';
import { checkForms } from './public-forms.js';
import {
  checkSignals,
  signalAlerts,
  signalReaders,
  signalTimes,
  signalWarnings,
} from './signals.js';
import { SEARCH_TYPES } from './search.js';
import { SourceFile, type PathSeg } from './source.js';
import {
  FILTER_OPS,
  filterProblem,
  filterRef,
  filterTerms,
  SYSTEM_FILTER_FIELDS,
  type FilterOp,
} from './filter.js';
import { linkedFields, walkFields, walkPath } from './linked.js';
import { checkLiveCopies } from './copies.js';
import { recordScope } from './compute.js';
import { countBehind, isRollup, rollupInput, rollupParts, type Rollup } from './rollup.js';
import { watchBlocked } from './watch-access.js';
import { objectFields, parseViews } from './views.js';
import { canonicalWorkflow, checkNotify, checkWorkflow, stepNames } from './workflow.js';
import { CronError, parseCron } from './cron.js';
import { didYouMean, humanize, isName, isPlainObject } from './util.js';
import { hiddenFields } from './field-access.js';
import { checkFieldRules } from './field-rules.js';
import { can } from './permissions.js';
import { checkMadeNames, checkTranslations } from './i18n.js';
import { namesClash, namingTokens } from './form-fields.js';
import { checkPersonalCopies } from './personal.js';
import { checkAsked, COMPONENT_FILE, readComponents, type ComponentInfo } from './components.js';
import { parseSize, validAccept } from './files.js';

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

export interface ParsedField {
  name: string;
  path: PathSeg[];
  def: FieldInput;
  children: ParsedField[];
  /** The file that defines the field (an extension's file for added fields). */
  src?: SourceFile;
}

export interface ParsedObject {
  src: SourceFile;
  def: ObjectInput;
  fields: ParsedField[];
  permissions: Record<string, Permission>;
  /** Package that defines the object (D-125). */
  pkg?: string;
  /** File of the permissions when an extension replaced them. */
  permSrc?: SourceFile;
}

interface Extension {
  src: SourceFile;
  def: ExtendInput;
  fields: ParsedField[];
  permissions?: Record<string, Permission>;
}

const RESERVED = new Set<string>(RESERVED_FIELD_NAMES);
const PARAMS = new Set<string>(LIST_PARAMS);
const DATE_TOKENS = new Set(['YYYY', 'YY', 'MM', 'DD']);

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
    if (s.package !== undefined && stem === '_jobs')
      extra.push({
        file: s.path,
        line: 1,
        col: 1,
        code: 'PK005',
        message: 'scheduled jobs belong to the app, not a package',
        hint: "move the job hooks to the app's hooks/_jobs.ts",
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
        rel[0] === 'signals' && rel.length === 2 ? Object.keys(signalSchema.shape) : keys,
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
  if (app) checkWebhooks(app, objects);
  if (app)
    checkForms(app, objects, (path, where, object) =>
      checkRowRule(app.src, path, where, objectFields(objects.map(fieldsOf)).get(object)!),
    );
  if (app) {
    checkSignals(app, objects);
    const named = sources.filter((s) => isComponent(s.path));
    extra.push(...checkAsked(named, Object.keys(app.def.signals ?? {})));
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
  const model = canonical(app.def, objects);
  if (views.views.length) model.views = views.views;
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
    ...(languages ? checkTranslations(files, languages) : []),
    // A package has its own translators.
    ...(languages && app
      ? checkMadeNames(
          app.src,
          files.filter((f) => !pkgOf.has(f)),
          languages,
        )
      : []),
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

/**
 * Who is told of a number has to be able to read all it is made of (VW020): the job counts once
 * for everybody (D-310).
 */
function checkWatches(
  model: SpecModel,
  files: readonly { src: SourceFile; data: Record<string, unknown> }[],
): void {
  for (const v of model.views ?? []) {
    if (v.type !== 'report') continue;
    const src = files.find(
      (f) =>
        f.data['object'] === v.object &&
        Object.hasOwn((f.data['views'] as object | undefined) ?? {}, v.name),
    )?.src;
    for (const [i, m] of v.measures.entries())
      for (const role of m.watch?.to ?? []) {
        const bad = (what: string, hint: string) =>
          src?.diag('VW020', ['views', v.name, 'measures', i, 'watch', 'to'], what, { hint });
        if (!model.app.roles.includes(role)) {
          bad(
            `role '${role}' is not declared in app.yaml`,
            didYouMean(role, model.app.roles) ?? `roles: ${model.app.roles.join(', ')}`,
          );
          continue;
        }
        const why = watchBlocked(model, v, role);
        if (why === 'view')
          bad(
            `the report is not for '${role}', and the notice leads there`,
            `add ${role} to the roles of the report`,
          );
        else if (why && why !== 'field')
          bad(
            `'${role}' does not read every ${why.name}, and would be told of others' records`,
            `name a role that reads all of ${why.name}`,
          );
        else if (why) bad(`'${role}' may not read a field of this report`, 'name a role that may');
      }
  }
}

/** A view for a role that may not read its records would be there for nobody of it (D-350). */
function checkViewRoles(
  model: SpecModel,
  files: readonly { src: SourceFile; data: Record<string, unknown> }[],
): void {
  for (const v of model.views ?? []) {
    const def = model.objects.find((o) => o.name === v.object);
    if (!v.roles || !def) continue;
    const src = files.find(
      (f) =>
        f.data['object'] === v.object &&
        Object.hasOwn((f.data['views'] as object | undefined) ?? {}, v.name),
    )?.src;
    for (const [i, role] of v.roles.entries())
      if (model.app.roles.includes(role) && !can(def, [role], 'read'))
        src?.diag('VW024', ['views', v.name, 'roles', i], `${role} may not read ${v.object}`, {
          hint: `leave ${role} out, or let it read ${v.object}`,
        });
  }
}

/** Who may print a record has to see what makes it a draft, or its print would say nothing (D-336). */
function checkDrafts(
  model: SpecModel,
  files: readonly { src: SourceFile; data: Record<string, unknown> }[],
): void {
  for (const v of model.views ?? []) {
    const def = model.objects.find((o) => o.name === v.object);
    if (v.type !== 'print' || v.draft_where === undefined || !def) continue;
    const src = files.find(
      (f) =>
        f.data['object'] === v.object &&
        Object.hasOwn((f.data['views'] as object | undefined) ?? {}, v.name),
    )?.src;
    for (const role of model.app.roles) {
      if (!can(def, [role], 'read')) continue;
      const hidden = new Set(hiddenFields(def, [role]));
      const t = filterTerms(v.draft_where).find((x) => x.key !== undefined && hidden.has(x.field));
      if (t?.key !== undefined)
        src?.diag(
          'VW022',
          ['views', v.name, 'draft', 'where'],
          `${role} may print this and cannot read '${t.field}'`,
          { hint: `add ${role} to its read roles, or ask another field` },
        );
    }
  }
}

/** What an `attention` block names has to find something: a watch, steps with approvals (D-317). */
function checkAttention(model: SpecModel, src: SourceFile | undefined): void {
  const look = (blocks: readonly Block[], at: PathSeg[]): void => {
    blocks.forEach((b, i) => {
      if (b.kind === 'section') look(b.blocks, [...at, i, 'section', 'blocks']);
      if (b.kind === 'tabs')
        b.tabs.forEach((t, j) => look(t.blocks, [...at, i, 'tabs', j, 'blocks']));
      if (b.kind !== 'attention') return;
      b.from.forEach((s, j) => {
        const bad = (key: string, what: string, hint: string) =>
          src?.diag('VW004', [...at, i, 'attention', 'from', j, key], what, { hint });
        const view =
          s.kind === 'report' &&
          model.views?.find((v) => v.object === s.object && v.name === s.view);
        if (
          s.kind === 'report' &&
          !(view && view.type === 'report' && view.measures.some((m) => m.watch))
        )
          bad(
            'report',
            `'${s.view}' watches no limit`,
            'a report with marks and watch on a measure',
          );
        const wf = model.objects.find((o) => o.name === s.object)?.workflow;
        if (s.kind === 'approvals' && !wf?.transitions.some((x) => x.approvals))
          bad(
            'approvals',
            `no transition of ${s.object} has approvals`,
            'where: status=submitted finds what is in a state',
          );
      });
    });
  };
  for (const page of model.pages ?? []) look(page.blocks, ['pages', page.name, 'blocks']);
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

/** Names and types of an object's top-level fields, for the view checks. */
function fieldsOf(o: ParsedObject) {
  return {
    name: o.def.object,
    ...(o.def.workflow?.amend ? { amend: true } : {}),
    fields: o.fields.map((f) => {
      const d = f.def as Record<string, unknown> & FieldInput;
      const out: {
        name: string;
        type: FieldType;
        states?: true;
        options?: string[];
        to?: string;
        columns?: string[];
        sub?: Record<string, { type: FieldType; options?: string[]; to?: string }>;
      } = {
        name: f.name,
        type: d.type,
        ...(o.def.workflow?.field === f.name ? { states: true as const } : {}),
      };
      if (isPlainObject(d['fields'])) {
        out.columns = Object.keys(d['fields']);
        out.sub = {};
        for (const [k, c] of Object.entries(d['fields'])) {
          if (typeof c === 'string') {
            out.sub[k] = { type: c as FieldType };
            continue;
          }
          if (!isPlainObject(c) || typeof c['type'] !== 'string') continue;
          const one: { type: FieldType; options?: string[]; to?: string } = {
            type: c['type'] as FieldType,
          };
          if (Array.isArray(c['options']))
            one.options = (c['options'] as unknown[]).map((x) =>
              isPlainObject(x) ? String(x['value']) : String(x),
            );
          if (typeof c['to'] === 'string') one.to = c['to'];
          out.sub[k] = one;
        }
      }
      if (Array.isArray(d['options']))
        out.options = (d['options'] as unknown[]).map((x) =>
          isPlainObject(x) ? String(x['value']) : String(x),
        );
      if (typeof d['to'] === 'string') out.to = d['to'];
      return out;
    }),
  };
}

const TEXTS = new Set<string>(['text', 'longtext', 'select']);
const NUMBERS = new Set<string>(['int', 'decimal', 'money']);
const kindOf = (t: string) => (TEXTS.has(t) ? 'text' : NUMBERS.has(t) ? 'number' : t);

/**
 * A link field's filter (SD044): fields and operators of the target, values that fit, and
 * `{field}` references to stored fields of the same record (a child row's own fields first).
 */
function checkLinkFilter(
  o: ParsedObject,
  link: ParsedField,
  siblings: ParsedField[],
  objects: ReturnType<typeof objectFields>,
): void {
  const { to, filter } = link.def as FieldInput & { to: string; filter: string };
  const [src, path] = [link.src ?? o.src, [...link.path, 'filter']];
  if (to === 'user')
    src.diag('SD044', path, 'a link to user takes no filter', { hint: 'remove the filter' });
  else checkFilled(o, { src, path, to, filter, code: 'SD044', link }, siblings, objects);
}

/** A filter whose values may be `{field}` of the record it stands on. */
function checkFilled(
  o: ParsedObject,
  def: {
    src: SourceFile;
    path: PathSeg[];
    /** The object it looks at. */
    to: string;
    filter: string;
    code: 'SD044' | 'SD056';
    /** Of this link: what is only known after the save cannot narrow its choices. */
    link?: ParsedField;
  },
  siblings: ParsedField[],
  objects: ReturnType<typeof objectFields>,
): void {
  const { link } = def;
  const bad = (message: string, hint: string | undefined) =>
    def.src.diag(def.code, def.path, message, { hint });
  const target = objects.get(def.to);
  if (!target) return; // SD030
  for (const term of filterTerms(def.filter)) {
    if (term.key === undefined) {
      bad(
        `'${term.text}' is not field=value or field[op]=value`,
        `operators: ${FILTER_OPS.join(', ')}`,
      );
      continue;
    }
    const { field: name, op, value } = term;
    const info = target.get(name);
    if (!info || info.type === 'table' || info.type === 'attachment') {
      bad(
        info
          ? `cannot filter on ${info.type} field '${name}'`
          : `'${name}' is not a field of ${def.to}`,
        info ? 'use a scalar or link field' : didYouMean(name, [...target.keys()]),
      );
      continue;
    }
    if (!(FILTER_OPS as readonly string[]).includes(op)) {
      bad(`unknown operator '${op}'`, `operators: ${FILTER_OPS.join(', ')}`);
      continue;
    }
    const f =
      info.type === 'system'
        ? SYSTEM_FILTER_FIELDS[name.split('.').at(-1)!]!
        : { ...info, type: info.type };
    const refName = filterRef(value);
    if (refName === undefined) {
      const p = filterProblem(name, f, op as FilterOp, value);
      if (p) bad(p.message, /[{}]/.test(value) ? 'write one {field} as the whole value' : p.hint);
      continue;
    }
    const from =
      siblings.find((x) => x.name === refName) ?? o.fields.find((x) => x.name === refName);
    if (!from) {
      bad(
        `'${refName}' is not a field of ${o.def.object}`,
        didYouMean(
          refName,
          [...siblings, ...o.fields].map((x) => x.name),
        ),
      );
      continue;
    }
    const d = from.def as FieldInput & { to?: string; fetch?: string; computed?: string };
    const to = name === 'id' ? def.to : f.to;
    if (from === link) bad(`'${refName}' is the link itself`, 'refer to another field');
    else if (link && (d.computed !== undefined || d.fetch !== undefined || isRollup(from)))
      bad(
        `'${refName}' is ${d.fetch === undefined ? 'computed' : 'fetched'} on save`,
        'refer to a field the user fills',
      );
    else if (op === 'null' || op === 'in' || op === 'like' || f.type === 'multiselect')
      bad(
        f.type === 'multiselect'
          ? `{${refName}} does not work on multiselect field '${name}'`
          : `{${refName}} does not work with [${op}]`,
        f.type === 'multiselect' ? 'name the options: [has]=a,b' : 'use eq, ne, gt, gte, lt or lte',
      );
    else if (kindOf(d.type) !== kindOf(f.type) || d.to !== to)
      bad(
        `'${refName}' (${d.to ? `link to ${d.to}` : d.type}) cannot match ${def.to}.${name} (${to ? `link to ${to}` : f.type})`,
        'both sides need the same type',
      );
  }
}

function checkApp(
  apps: { src: SourceFile; def: AppInput }[],
): { src: SourceFile; def: AppInput } | undefined {
  for (const extra of apps.slice(1)) {
    extra.src.diag('SD040', ['app'], `second app definition '${extra.def.app}'`, {
      key: true,
      hint: `already defined in ${apps[0]!.src.path}`,
    });
  }
  return apps[0];
}

function parseFields(
  src: SourceFile,
  raw: Record<string, unknown>,
  base: PathSeg[],
  inTable: boolean,
): ParsedField[] {
  const out: ParsedField[] = [];
  for (const [name, value] of Object.entries(raw)) {
    const path = [...base, name];
    if (!isName(name)) src.diag('SD014', path, `invalid field name '${name}'`, { key: true });
    else if (RESERVED.has(name))
      src.diag('SD032', path, `field name '${name}' is reserved`, { key: true });
    // Child table fields are never list parameters.
    else if (!inTable && PARAMS.has(name))
      src.diag('SD032', path, `field name '${name}' is a list parameter`, {
        key: true,
        hint: `lists read ?${name}= themselves; rename it (renamed_from: ${name} keeps the data)`,
      });

    const v = typeof value === 'string' ? { type: value } : value;
    if (!isPlainObject(v)) {
      src.diag('SD012', path, `field '${name}' must be a map or a type name`, {
        key: value === null,
      });
      continue;
    }
    const type = v['type'];
    const typePath = typeof value === 'string' ? path : [...path, 'type'];
    if (type === undefined) {
      src.diag('SD011', path, "missing required key 'type'", { key: true });
      continue;
    }
    if (typeof type !== 'string' || !(FIELD_TYPES as readonly string[]).includes(type)) {
      src.diag('SD020', typePath, `unknown field type '${String(type)}'`, {
        hint: didYouMean(String(type), FIELD_TYPES),
      });
      continue;
    }
    if (type === 'table' && inTable) {
      src.diag('SD037', typePath, `table field '${name}' inside a table`);
      continue;
    }
    const schema = FIELD_SCHEMAS[type as FieldType];
    const keys = Object.keys(schema.shape);
    const def = parseWith(src, schema, v, path, (rel) =>
      rel[0] === 'options' ? ['value', 'label', 'tone'] : keys,
    ) as FieldInput | undefined;
    if (def) checkFieldValues(src, path, def);
    const rawChildren = v['fields'];
    const children =
      type === 'table' && isPlainObject(rawChildren)
        ? parseFields(src, rawChildren, [...path, 'fields'], true)
        : [];
    if (def) out.push({ name, path, def, children, src });
  }
  return out;
}

function checkFieldValues(src: SourceFile, path: PathSeg[], def: FieldInput): void {
  checkPattern(src, path, def);
  if (def.type === 'attachment') {
    (def.accept ?? []).forEach((a, i) => {
      if (!validAccept(a))
        src.diag('FL001', [...path, 'accept', i], `'${a}' is not a file type`, {
          hint: "use a MIME type ('image/png'), a family ('image/*') or an extension ('.pdf')",
        });
    });
    if (def.max_size !== undefined && parseSize(def.max_size) === undefined)
      src.diag('FL002', [...path, 'max_size'], `'${def.max_size}' is not a size`);
  }
  if ('min' in def && def.min !== undefined && def.max !== undefined && def.min > def.max) {
    src.diag('SD039', [...path, 'min'], `min ${def.min} is greater than max ${def.max}`);
  }
  const b = def as { min?: number; max?: number; gt?: number; lt?: number };
  if (b.gt !== undefined || b.lt !== undefined) {
    if (b.gt !== undefined && b.min !== undefined)
      src.diag('SD039', [...path, 'gt'], 'give min or gt, not both', {
        hint: 'gt: 0 means above 0; min: 0 allows 0',
      });
    if (b.lt !== undefined && b.max !== undefined)
      src.diag('SD039', [...path, 'lt'], 'give max or lt, not both', {
        hint: 'lt: 100 means below 100; max: 100 allows 100',
      });
    const lo = b.gt ?? b.min;
    const hi = b.lt ?? b.max;
    if (lo !== undefined && hi !== undefined && lo >= hi)
      src.diag('SD039', [...path, b.gt !== undefined ? 'gt' : 'min'], `no value fits ${lo}..${hi}`);
  }
  if (def.type === 'decimal' && def.scale !== undefined && def.scale > (def.precision ?? 38)) {
    src.diag(
      'SD039',
      [...path, 'scale'],
      `scale ${def.scale} is greater than precision ${def.precision ?? 38}`,
    );
  }
  if (def.type === 'select' || def.type === 'multiselect') {
    const values = def.options.map((o) => (typeof o === 'string' ? o : o.value));
    const seen = new Set<string>();
    values.forEach((val, i) => {
      if (seen.has(val)) src.diag('SD033', [...path, 'options', i], `duplicate option '${val}'`);
      seen.add(val);
      // Filters and spreadsheets write several values as a,b.
      if (def.type === 'multiselect' && (val.includes(',') || val !== val.trim()))
        src.diag('SD049', [...path, 'options', i], `option '${val}' has a comma or outer space`);
    });
    for (const one of [def.default ?? []].flat())
      if (!one.startsWith('=') && !seen.has(one))
        src.diag('SD034', [...path, 'default'], `default '${one}' is not an option`, {
          hint: didYouMean(one, values) ?? `options: ${values.join(', ')}`,
        });
  }
}

function checkObjects(objects: ParsedObject[], app: AppInput | undefined): void {
  const byName = new Map<string, ParsedObject>();
  for (const o of objects) {
    const name = o.def.object;
    if (name.startsWith(RESERVED_OBJECT_PREFIX)) {
      o.src.diag(
        'SD032',
        ['object'],
        `object name '${name}' uses reserved prefix '${RESERVED_OBJECT_PREFIX}'`,
      );
    } else if ((BUILTIN_OBJECTS as readonly string[]).includes(name)) {
      o.src.diag('SD032', ['object'], `object name '${name}' is a platform object`);
    }
    const first = byName.get(name);
    if (first) {
      o.src.diag('SD031', ['object'], `object '${name}' already defined`, {
        hint: `first defined in ${first.src.path}`,
      });
    } else byName.set(name, o);
    const stem = basename(o.src.path, extname(o.src.path));
    if (stem !== name)
      o.src.diag(
        'SD038',
        ['object'],
        `object '${name}' is in file '${stem}${extname(o.src.path)}'`,
      );
  }

  const roles = app?.roles ? new Set(app.roles) : undefined;
  const fieldMap = objectFields(objects.map(fieldsOf));
  for (const o of objects) {
    const visit = (fields: ParsedField[], siblings: ParsedField[] = []): void => {
      for (const f of fields) {
        if (f.def.type === 'link' && !byName.has(f.def.to) && f.def.to !== 'user') {
          (f.src ?? o.src).diag('SD030', [...f.path, 'to'], `link target '${f.def.to}' not found`, {
            hint: didYouMean(f.def.to, [...byName.keys(), 'user']),
          });
        }
        if (f.def.type === 'link' && f.def.filter !== undefined)
          checkLinkFilter(o, f, siblings, fieldMap);
        visit(f.children, f.children);
      }
    };
    visit(o.fields);
    const scope = checkComputed(o);
    checkWorkflow(o, scope, fieldMap);
    checkChecks(o, scope, (at, none, where) => {
      if (!byName.has(none)) return didYouMean(none, [...byName.keys()]) ?? '';
      checkFilled(
        o,
        { src: o.src, path: at, to: none, filter: where, code: 'SD056' },
        o.fields,
        fieldMap,
      );
      return undefined;
    });
    checkUnique(o);
    checkFieldCodes(o);
    checkReminders(o, fieldMap.get(o.def.object)!, fieldMap);
    checkKeep(o, fieldMap.get(o.def.object)!);
    checkFetch(o, byName);
    checkRollups(o, byName, fieldMap);
    checkLiveCopies(o, byName);
    if (o.def.naming !== undefined) checkNaming(o);
    const title = o.def.title_field;
    const titleRaw = title === undefined ? undefined : o.def.fields[title];
    const titleType = isPlainObject(titleRaw) ? titleRaw['type'] : titleRaw;
    if (title !== undefined && (titleRaw === undefined || titleType === 'table')) {
      o.src.diag('SD041', ['title_field'], `title field '${title}' not found`, {
        hint: didYouMean(title, Object.keys(o.def.fields)),
      });
    }
    for (const [i, s] of (o.def.search ?? []).entries()) {
      const raw = o.def.fields[s];
      const type = isPlainObject(raw) ? raw['type'] : raw;
      if (s === 'record_name' && o.def.naming !== undefined) continue;
      if (typeof type !== 'string' || !(SEARCH_TYPES as readonly string[]).includes(type)) {
        o.src.diag(
          'SD046',
          ['search', i],
          raw === undefined
            ? `search field '${s}' not found`
            : `cannot search ${String(type)} field '${s}'`,
          raw === undefined ? { hint: didYouMean(s, Object.keys(o.def.fields)) } : {},
        );
      }
    }
    const permSrc = o.permSrc ?? o.src;
    for (const role of Object.keys(o.def.permissions ?? {})) {
      const path = ['permissions', role];
      if (!isName(role)) permSrc.diag('SD014', path, `invalid role name '${role}'`, { key: true });
      else if (roles && !roles.has(role)) {
        permSrc.diag('SD036', path, `role '${role}' is not declared in app.yaml`, {
          key: true,
          hint:
            didYouMean(role, roles) ??
            `add ${role} to roles in app.yaml (now ${[...roles].join(', ')}), or rename it here`,
        });
      }
      const where = o.permissions[role]?.where;
      if (where !== undefined)
        checkRowRule(permSrc, [...path, 'where'], where, fieldMap.get(o.def.object)!, fieldMap);
    }
  }
  checkFieldRules(objects, app?.roles);
}

const SYSTEM_EXPR: [string, ExprType][] = [
  ['id', 'string'],
  ['record_name', 'string'],
  ['created_by', 'string'],
  ['updated_by', 'string'],
  ['created_at', 'datetime'],
  ['updated_at', 'datetime'],
];

/** Computed expressions (D-063): syntax, fields, types, and no cycles between fields. */
function checkComputed(o: ParsedObject): ExprScope {
  const typed = (fields: ParsedField[]) =>
    new Map(
      fields.flatMap((f) => {
        const t = exprTypeOf(f.def.type);
        return t ? [[f.name, t] as const] : [];
      }),
    );
  const top: ExprScope = {
    fields: new Map([...SYSTEM_EXPR, ...typed(o.fields)]),
    tables: new Map(
      o.fields
        .filter((f) => f.def.type === 'table')
        .map((f) => [f.name, typed(f.children) as Map<string, ExprType>]),
    ),
  };
  const pathOf = (f: ParsedField) => [
    ...f.path,
    (f.def as { computed?: string }).computed === undefined ? 'default' : 'computed',
  ];
  const deps = new Map<string, { refs: string[]; f: ParsedField }>();
  const one = (f: ParsedField, scope: ExprScope, prefix: string) => {
    const worked = workedText(f);
    const text = (f.def as { computed?: string }).computed ?? worked;
    if (text === undefined) return;
    const path = pathOf(f);
    const bad = (message: string, hint: string) =>
      (f.src ?? o.src).diag('SD062', [...f.path, 'default'], message, { hint });
    if (worked !== undefined) {
      if ((f.def as { computed?: string }).computed !== undefined)
        return bad(`'${f.name}' is computed; nobody types it`, 'remove default, or computed');
      if (f.name === o.def.workflow?.field)
        return bad(`'${f.name}' is a workflow field`, 'its first state is workflow.initial');
    }
    try {
      const e = parseExpr(text);
      const got = checkExpr(e, scope);
      const want = exprTypeOf(f.def.type);
      if (want && want !== 'table' && got !== want && got !== 'null' && got !== 'any')
        throw new ExprError('EX004', 1, `gives ${got}, but '${f.name}' is ${f.def.type}`);
      deps.set(prefix + f.name, {
        f,
        refs: exprRefs(e).map((r) =>
          !prefix ? r : r.includes('.') ? r.split('.')[1]! : prefix + r,
        ),
      });
    } catch (err) {
      if (!(err instanceof ExprError)) throw err;
      (f.src ?? o.src).diag(err.code, path, `${err.message} (col ${err.col})`, { hint: err.hint });
    }
  };
  const later = o.fields.filter((f) => {
    const d = f.def as { computed?: string; live?: boolean };
    return d.computed !== undefined || workedText(f) !== undefined || d.live || isRollup(f);
  });
  const record = recordScope(o.def.object, top.fields, new Set(later.map((f) => f.name)));
  for (const f of o.fields) {
    one(f, top, '');
    if (f.def.type === 'table') {
      const row: ExprScope = { fields: typed(f.children), tables: new Map(), record };
      for (const c of f.children) one(c, row, `${f.name}.`);
    }
  }
  // Cycles: walk computed-to-computed edges.
  const state = new Map<string, 'open' | 'done'>();
  const walk = (key: string, trail: string[]): void => {
    const node = deps.get(key);
    if (!node || state.get(key) === 'done') return;
    if (state.get(key) === 'open') {
      const cycle = [...trail.slice(trail.indexOf(key)), key];
      (node.f.src ?? o.src).diag('EX005', pathOf(node.f), `cycle: ${cycle.join(' -> ')}`);
      return;
    }
    state.set(key, 'open');
    for (const r of node.refs) walk(r, [...trail, key]);
    state.set(key, 'done');
  };
  for (const key of deps.keys()) walk(key, []);
  return top;
}

/** `fetch: <link>.<field>` (D-067), over one or two links: a field of the target, same type. */
function checkFetch(o: ParsedObject, byName: Map<string, ParsedObject>): void {
  const scan = (fields: ParsedField[]) => {
    for (const f of fields) {
      if (f.def.type === 'table') scan(f.children);
      const spec = (f.def as { fetch?: string }).fetch;
      if (spec === undefined) continue;
      const path = [...f.path, 'fetch'];
      const bad = (msg: string, hint?: string) =>
        (f.src ?? o.src).diag('SD045', path, msg, { hint });
      if (f.def.type === 'table' || f.def.type === 'attachment') {
        bad(
          `${f.def.type === 'table' ? 'a table' : 'an attachment'} field cannot fetch`,
          'leave fetch out: only plain values are copied',
        );
        continue;
      }
      if ((f.def as { computed?: string }).computed !== undefined) {
        bad(`'${f.name}' is computed; it cannot also fetch`);
        continue;
      }
      const at = (object: string | undefined) =>
        object === undefined ? fields : (byName.get(object)?.fields ?? []);
      const { hops, field: tf, miss } = walkFields(spec, at);
      const target = hops.at(-1)?.to;
      // An unknown object is told at the link itself.
      if (miss?.object !== undefined && !byName.has(miss.object)) continue;
      if (miss?.link) {
        bad(
          `'${miss.name}' is not a link field ${miss.object === undefined ? 'here' : `of ${miss.object}`}`,
          didYouMean(
            miss.name,
            at(miss.object)
              .filter((x) => x.def.type === 'link')
              .map((x) => x.name),
          ),
        );
        continue;
      }
      if (!tf || tf.def.type === 'table') {
        const name = spec.split('.').at(-1)!;
        bad(
          `'${name}' is not a field of ${target}`,
          didYouMean(
            name,
            at(target).map((x) => x.name),
          ),
        );
        continue;
      }
      const kind = (t: FieldType) => (t === 'multiselect' ? t : exprTypeOf(t));
      if (kind(tf.def.type) !== kind(f.def.type))
        bad(`${target}.${tf.name} is ${tf.def.type}, '${f.name}' is ${f.def.type}`);
    }
  };
  scan(o.fields);
}

/** SD055: `count: <object>` and `sum: <object>.<field>` (D-279). */
function checkRollups(
  o: ParsedObject,
  byName: Map<string, ParsedObject>,
  all: ReturnType<typeof objectFields>,
): void {
  const self = o.def.object;
  for (const f of [...o.fields, ...o.fields.flatMap((x) => x.children)]) {
    const d = rollupInput(f) as ReturnType<typeof rollupInput> & Record<string, unknown>;
    const key = d.sum === undefined ? 'count' : 'sum';
    const bad = (at: string, msg: string, hint?: string) =>
      (f.src ?? o.src).diag('SD055', [...f.path, at], msg, { hint });
    if (!isRollup(f)) {
      for (const k of ['via', 'where'])
        if (d[k] !== undefined) bad(k, `'${k}' goes with count or sum`);
      continue;
    }
    if (!o.fields.includes(f)) {
      bad(key, `a table row has no records that link to it`, `put '${f.name}' on ${self}`);
      continue;
    }
    if (d.count !== undefined && d.sum !== undefined) {
      bad('count', `'${f.name}' counts and sums`, 'make two fields');
      continue;
    }
    for (const k of ['computed', 'fetch', 'default', 'required', 'unique', 'write'])
      if (d[k] !== undefined && d[k] !== false)
        bad(k, `'${f.name}' is always worked out from ${key}`, `remove ${k}`);
    const { object, field, fields, links, link } = rollupParts(
      f,
      self,
      (n) => byName.get(n)?.fields ?? [],
    );
    if (!byName.has(object)) {
      bad(key, `object '${object}' not found`, didYouMean(object, [...byName.keys()]));
      continue;
    }
    if (!links.length) {
      bad(
        key,
        `${object} has no link field to ${self}`,
        `give it one: { type: link, to: ${self} }`,
      );
      continue;
    }
    if (link === undefined || !links.includes(link)) {
      bad(
        d.via === undefined ? key : 'via',
        d.via === undefined
          ? `${object} links to ${self} more than once`
          : `'${d.via}' is not a link of ${object} to ${self}`,
        `via: ${links.join(' | ')}`,
      );
      continue;
    }
    /** One step only: a count that follows another one would have to go round. */
    const follows = (name: string, at: string) => {
      const count = countBehind(fields, name);
      if (count === undefined) return;
      const what =
        count === name ? `counts records itself` : `is computed from the count '${count}'`;
      bad(at, `${object}.${name} ${what}`, 'count or sum a field the record has by itself');
    };
    if (field !== undefined) {
      const from = fields.find((x) => x.name === field);
      const fit = d.type === 'decimal' ? ['decimal', 'int'] : [d.type];
      if (!from || !fit.includes(from.def.type))
        bad(
          'sum',
          from
            ? `${object}.${field} is ${from.def.type}, '${f.name}' is ${d.type}`
            : `'${field}' is not a field of ${object}`,
          from
            ? undefined
            : didYouMean(
                field,
                fields.filter((x) => fit.includes(x.def.type)).map((x) => x.name),
              ),
        );
      else follows(field, 'sum');
    }
    if (d.where !== undefined) {
      const src = f.src ?? o.src;
      const at = [...f.path, 'where'];
      if (/\$(user|now|today)\b/.test(d.where))
        bad('where', 'the value is stored: it cannot depend on who looks or when');
      else checkRowRule(src, at, d.where, all.get(object)!);
      for (const t of filterTerms(d.where)) if (t.key !== undefined) follows(t.field, 'where');
    }
  }
}

/** Types only: hooks/_types.d.ts, or what an app declares itself. */
const DECLARATIONS = /(?:^|[\\/])hooks[\\/][^\\/]+\.d\.ts$/;
const HOOK_FILE = /(?:^|[\\/])hooks[\\/]([A-Za-z0-9_]+)\.ts$/;

/** Names a hook file exports (`export [async] function name` / `export const name`). */
function exportsOf(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(
    /^export\s+(?:async\s+)?(?:function\s*\*?|const|let)\s+([A-Za-z_][A-Za-z0-9_]*)/gm,
  ))
    out.add(m[1]!);
  return out;
}

/**
 * Field widgets (faz-12/04b): a known component that takes `value` and needs no other prop,
 * on a top-level field (the form and list views show those).
 */
function checkWidgets(objects: ParsedObject[], components: Map<string, ComponentInfo>): void {
  for (const o of objects)
    for (const f of o.fields) {
      const src = f.src ?? o.src;
      for (const c of f.children)
        if ((c.def as { widget?: string }).widget !== undefined)
          src.diag('CM004', [...c.path, 'widget'], 'widgets show top-level fields only', {
            hint: 'put the widget on the table field, or remove it',
            key: true,
          });
      const name = (f.def as { widget?: string }).widget;
      if (name === undefined) continue;
      const at = [...f.path, 'widget'];
      const comp = components.get(name);
      if (!comp) {
        src.diag('CM001', at, `unknown component '${name}'`, {
          hint: components.size
            ? (didYouMean(name, [...components.keys()]) ??
              `components: ${[...components.keys()].join(', ')}`)
            : `add or mend components/${name}.ts (props, text) and components/${name}.tsx (the view)`,
        });
        continue;
      }
      const extra = Object.entries(comp.props).filter(
        ([k, s]) => !WIDGET_PROPS.has(k) && !s.optional,
      );
      if (!('value' in comp.props) || extra.length)
        src.diag(
          'CM004',
          at,
          !('value' in comp.props)
            ? `component '${name}' is not a widget: its props have no value`
            : `component '${name}' needs prop '${extra[0]![0]}', which a widget cannot give`,
          { hint: "a widget declares value (and may use field and record): { value: 'string?' }" },
        );
      else {
        const d = f.def as { type?: string; readonly?: boolean; computed?: string };
        if (comp.edits && d.type && !comp.edits.includes(d.type) && !d.readonly && !d.computed)
          src.diag(
            'CM004',
            at,
            `component '${name}' edits ${comp.edits.join('/')}, not ${d.type}`,
            {
              hint: `add '${d.type}' to its edits, or make the field readonly`,
            },
          );
      }
    }
}

const WIDGET_PROPS = new Set(['value', 'field', 'record']);

/** Every hook name must be an export of hooks/<object>.ts or hooks/_shared.ts (D-064). */
function checkHooks(objects: ParsedObject[], exportsByFile: Map<string, Set<string>>): void {
  for (const o of objects) {
    const at = o.pkg ?? '';
    const shared = exportsByFile.get(`${at}:_shared`) ?? new Set<string>();
    const own = exportsByFile.get(`${at}:${o.def.object}`) ?? new Set<string>();
    for (const e of HOOK_EVENTS) {
      const v = o.def.hooks?.[e];
      if (v === undefined) continue;
      const names = [v].flat();
      names.forEach((n, i) => {
        if (own.has(n) || shared.has(n)) return;
        const path = Array.isArray(v) ? ['hooks', e, i] : ['hooks', e];
        o.src.diag(
          'HK001',
          path,
          `hook '${n}' is not exported by hooks/${o.def.object}.ts or hooks/_shared.ts`,
          {
            hint:
              didYouMean(n, [...own, ...shared]) ??
              `add 'export function ${n}(ctx, doc, prev) {...}' to hooks/${o.def.object}.ts`,
          },
        );
      });
    }
    for (const [tn, t] of Object.entries(o.def.workflow?.transitions ?? {})) {
      const n = t.hook;
      if (n === undefined || own.has(n) || shared.has(n)) continue;
      o.src.diag(
        'HK001',
        ['workflow', 'transitions', tn, 'hook'],
        `hook '${n}' is not exported by hooks/${o.def.object}.ts or hooks/_shared.ts`,
        { hint: didYouMean(n, [...own, ...shared]) },
      );
    }
  }
}

/** Jobs (D-078): a valid cron and a hook exported by hooks/_jobs.ts or hooks/_shared.ts. */
function checkJobs(
  app: { src: SourceFile; def: AppInput },
  exportsByFile: Map<string, Set<string>>,
): void {
  const known = new Set([
    ...(exportsByFile.get(':_jobs') ?? []),
    ...(exportsByFile.get(':_shared') ?? []),
  ]);
  for (const [n, j] of Object.entries(app.def.jobs ?? {})) {
    try {
      parseCron(j.cron);
    } catch (e) {
      if (!(e instanceof CronError)) throw e;
      app.src.diag('JB001', ['jobs', n, 'cron'], e.message);
    }
    if (!known.has(j.hook))
      app.src.diag(
        'JB002',
        ['jobs', n, 'hook'],
        `hook '${j.hook}' is not exported by hooks/_jobs.ts or hooks/_shared.ts`,
        {
          hint:
            didYouMean(j.hook, known) ??
            `add 'export async function ${j.hook}(ctx) {...}' to hooks/_jobs.ts`,
        },
      );
  }
}

/** Names of roles (D-376): each of a role the app has; `admin` is the platform's own. */
function checkRoleLabels({ src, def }: { src: SourceFile; def: AppInput }): void {
  for (const role of Object.keys(def.role_labels ?? {}))
    if (def.roles && !def.roles.includes(role) && role !== 'admin')
      src.diag('SD036', ['role_labels', role], `role '${role}' is not declared in app.yaml`, {
        key: true,
        hint: didYouMean(role, def.roles) ?? `roles: ${def.roles.join(', ')}`,
      });
}

/** Theme (faz-12/01): accent is a preset or a hex color with AA contrast in light mode. */
function checkTheme(app: { src: SourceFile; def: AppInput }): void {
  const t = app.def.theme;
  if (t?.accent === undefined) return;
  if (!accentHex(t.accent)) {
    app.src.diag('TH001', ['theme', 'accent'], `'${t.accent}' is not a color`, {
      hint: didYouMean(t.accent, Object.keys(THEME_ACCENTS)) ?? CODES.TH001.hint,
    });
    return;
  }
  const p = accentProblem(t.accent, t.neutral);
  if (p)
    app.src.diag(
      'TH002',
      ['theme', 'accent'],
      `accent ${t.accent} has contrast ${p.ratio.toFixed(2)}:1 against ${p.against} (needs 4.5)`,
      { hint: `use '${p.step}' (same hue, passes AA)` },
    );
}

/** Webhooks (faz-11/02): each event names an object and insert, update, delete, restore or a transition. */
function checkWebhooks(app: { src: SourceFile; def: AppInput }, objects: ParsedObject[]): void {
  const byName = new Map(objects.map((o) => [o.def.object, o]));
  for (const [n, w] of Object.entries(app.def.webhooks ?? {})) {
    w.on.forEach((ev, i) => {
      const [obj = '', what = ''] = ev.split('.');
      const o = byName.get(obj);
      if (!o) {
        app.src.diag('WH001', ['webhooks', n, 'on', i], `unknown object '${obj}' in '${ev}'`, {
          hint: didYouMean(obj, byName.keys()) ?? `objects: ${[...byName.keys()].join(', ')}`,
        });
        return;
      }
      const events = [
        ...new Set([
          'insert',
          'update',
          'delete',
          'restore',
          ...(o.def.workflow?.amend ? ['amend'] : []),
          ...(Object.values(o.def.workflow?.transitions ?? {}).some((t) => t.approvals)
            ? ['approval']
            : []),
          ...stepNames(o),
        ]),
      ];
      if (!events.includes(what))
        app.src.diag('WH001', ['webhooks', n, 'on', i], `unknown event '${what}' of ${obj}`, {
          hint: `events of ${obj}: ${events.join(', ')}`,
        });
    });
  }
}

/** SD053 and the filter codes of `keep` (D-270). */
function checkKeep(
  o: ParsedObject,
  fields: NonNullable<ReturnType<ReturnType<typeof objectFields>['get']>>,
): void {
  const k = o.def.keep;
  if (!k) return;
  const dates = [
    'created_at',
    ...o.fields
      .filter((f) => f.def.type === 'date' || f.def.type === 'datetime')
      .map((f) => f.name),
  ];
  if (!dates.includes(k.after))
    o.src.diag('SD053', ['keep', 'after'], `'${k.after}' is not a date field of ${o.def.object}`, {
      hint: didYouMean(k.after, dates),
    });
  const marked = o.fields.some(
    (f) =>
      (f.def as { personal?: boolean }).personal ||
      f.children.some((c) => (c.def as { personal?: boolean }).personal),
  );
  if (k.then === 'erase' && !marked)
    o.src.diag('SD053', ['keep', 'then'], `${o.def.object} has no personal fields to erase`, {
      hint: 'mark them with personal: true, or then: delete',
    });
  if (k.where !== undefined) {
    if (/\$user\b/.test(k.where))
      o.src.diag('SD053', ['keep', 'where'], 'nobody is signed in when the time is over');
    checkRowRule(o.src, ['keep', 'where'], k.where, fields);
  }
}

/** SD051 and the filter and notice codes of `reminders` (D-252). */
function checkReminders(
  o: ParsedObject,
  fields: NonNullable<ReturnType<ReturnType<typeof objectFields>['get']>>,
  objects: ReturnType<typeof objectFields>,
): void {
  for (const [name, r] of Object.entries(o.def.reminders ?? {})) {
    const path = ['reminders', name];
    const dates = o.fields.filter((f) => f.def.type === 'date' || f.def.type === 'datetime');
    if (!dates.some((f) => f.name === r.date))
      o.src.diag('SD051', [...path, 'date'], `'${r.date}' is not a date field of ${o.def.object}`, {
        hint: didYouMean(
          r.date,
          dates.map((f) => f.name),
        ),
      });
    if ((r.before === undefined) === (r.after === undefined))
      o.src.diag('SD051', path, `reminder '${name}' needs one of before and after`, { key: true });
    if (r.where !== undefined) {
      if (/\$user\b/.test(r.where))
        o.src.diag('SD051', [...path, 'where'], `nobody is signed in when reminders are sent`, {
          hint: 'name the person under notify: to: <user link field>',
        });
      checkRowRule(o.src, [...path, 'where'], r.where, fields);
    }
    checkNotify(o, r.notify, [...path, 'notify'], objects);
  }
}

const RANGES = new Set(['gt', 'gte', 'lt', 'lte']);
const RANGE_TYPES = new Set(['int', 'decimal', 'money', 'date', 'datetime']);

/**
 * A permission's `where` (SD047, D-195): stricter than other filters, as the server also
 * decides it on a single record and must agree with the database: no text ranges, no `like`.
 */
function checkRowRule(
  src: SourceFile,
  path: PathSeg[],
  where: string,
  fields: NonNullable<ReturnType<ReturnType<typeof objectFields>['get']>>,
  /** With it the rule may go over links (`trainer.user`, D-278). */
  all?: ReturnType<typeof objectFields>,
): void {
  const find = (path: string) =>
    walkPath(
      path,
      (object, name) => (object === undefined ? fields : all?.get(object))?.get(name),
      (f) => (f.type === 'link' ? f.to : undefined),
    );
  const bad = (message: string, hint: string | undefined) =>
    src.diag('SD047', path, message, { hint });
  const terms = filterTerms(where);
  if (!terms.length) bad('the row rule is empty', 'write field=value, or remove where');
  for (const term of terms) {
    if (term.key === undefined) {
      bad(`'${term.text}' is not field=value or field[op]=value`, 'e.g. status=published');
      continue;
    }
    const { field: name, op, value } = term;
    const { field: info, miss } = all || !name.includes('.') ? find(name) : {};
    if (!info || info.type === 'table' || info.type === 'attachment') {
      const of = miss?.object === undefined ? '' : ` of ${miss.object}`;
      bad(
        info
          ? `cannot limit rows by ${info.type} field '${name}'`
          : miss?.link
            ? `'${miss.name}' is not a link field${of}`
            : `unknown field '${miss?.name ?? name}'${of}`,
        info
          ? 'use a scalar or link field'
          : !miss
            ? `this rule reads this object only: add a field with fetch: ${name} and use it`
            : miss.object === 'user'
              ? 'compare the link itself: <link to user>=$user'
              : didYouMean(miss.name, [
                  ...(
                    (miss.object === undefined ? fields : all?.get(miss.object)) ?? new Map()
                  ).keys(),
                ]),
      );
      continue;
    }
    const f =
      info.type === 'system'
        ? SYSTEM_FILTER_FIELDS[name.split('.').at(-1)!]!
        : { ...info, type: info.type };
    if (
      !['eq', 'ne', 'in', 'null'].includes(op) &&
      !(RANGES.has(op) && RANGE_TYPES.has(f.type)) &&
      f.type !== 'multiselect'
    ) {
      bad(
        `a row rule cannot use [${op}] on ${f.type} field '${name}'`,
        'use eq, ne, in or null; gt, gte, lt and lte on numbers and dates',
      );
      continue;
    }
    const p = filterProblem(name, f, op as FilterOp, value);
    if (p) bad(p.message, p.hint);
  }
}

/** Each role's permission: `all`, a list of operations, or `{ ops, only, where }`. */
function parsePermissions(
  src: SourceFile,
  raw: Record<string, unknown>,
): Record<string, Permission> {
  const out: Record<string, Permission> = {};
  const ruleKeys = Object.keys(permissionRuleSchema.shape);
  for (const [role, v] of Object.entries(raw)) {
    const path = ['permissions', role];
    if (isPlainObject(v)) {
      const r = parseWith(src, permissionRuleSchema, v, path, () => ruleKeys);
      if (r?.ops)
        out[role] = {
          ops: r.ops,
          ...(r.only ? { only: r.only } : {}),
          ...(r.where === undefined ? {} : { where: r.where }),
        };
      else out[role] = { ops: permissionOps.parse('all') };
    } else {
      const ops = parseWith(src, permissionOps, v, path, () => []);
      // One that cannot be read is told here; what others say of the role is not wrong for it.
      out[role] = { ops: Array.isArray(ops) ? ops : permissionOps.parse('all') };
    }
  }
  return out;
}

const PG_MAX = 63;

/** Database-level limits: schema and child table names, app currency (D-019). */
function checkDbNames(app: { src: SourceFile; def: AppInput }, objects: ParsedObject[]): void {
  if (`app_${app.def.app}`.length > PG_MAX) {
    app.src.diag(
      'SD042',
      ['app'],
      `app name '${app.def.app}' is longer than ${PG_MAX - 4} characters`,
    );
  }
  let moneyAt: ParsedObject | undefined;
  for (const o of objects) {
    for (const f of o.fields) {
      const table = `${o.def.object}__${f.name}`;
      if (f.def.type === 'table' && table.length > PG_MAX) {
        (f.src ?? o.src).diag(
          'SD042',
          f.path,
          `table name '${table}' is longer than ${PG_MAX} characters`,
          {
            key: true,
          },
        );
      }
      const all = [f, ...f.children];
      if (!moneyAt && all.some((x) => x.def.type === 'money')) moneyAt = o;
    }
  }
  if (moneyAt && app.def.currency === undefined) {
    app.src.diag(
      'SD043',
      ['app'],
      `app has money fields (e.g. in '${moneyAt.def.object}') but no currency`,
      {
        key: true,
      },
    );
  }
}

/** Other currencies, their rates and the objects that use them (SD050, D-248). */
function checkCurrencies(app: { src: SourceFile; def: AppInput }, objects: ParsedObject[]): void {
  const { currency: own, currencies: others, rates } = app.def;
  const bad = (src: SourceFile, path: PathSeg[], msg: string, hint?: string) =>
    src.diag('SD050', path, msg, { hint });
  const typeOf = (o: ParsedObject, n: string) => o.fields.find((f) => f.name === n)?.def;
  const optionsOf = (d: FieldInput | undefined) =>
    d?.type === 'select' ? d.options.map((x) => (typeof x === 'string' ? x : x.value)) : [];
  const all = [...new Set([...(own ? [own] : []), ...(others ?? [])])];

  if (others && !own)
    bad(app.src, ['currencies'], "the app's own currency is not set", 'add currency: <code>');
  if (others && rates === undefined)
    bad(app.src, ['currencies'], 'no object holds the rates', 'add rates: <object>');
  if (rates !== undefined) {
    const o = objects.find((x) => x.def.object === rates);
    if (!others) bad(app.src, ['rates'], 'rates without currencies', 'add currencies: [EUR, USD]');
    if (!o)
      bad(
        app.src,
        ['rates'],
        `no object '${rates}'`,
        didYouMean(
          rates,
          objects.map((x) => x.def.object),
        ) ?? `add objects/${rates}.yaml with currency, date and rate`,
      );
    else {
      for (const [n, type] of Object.entries(RATE_FIELDS))
        if (typeOf(o, n)?.type !== type)
          bad(
            app.src,
            ['rates'],
            `${rates} needs a ${type} field '${n}'`,
            `add ${n}: { type: ${type}, required: true${type === 'select' ? `, options: [${(others ?? []).join(', ')}]` : ''} }`,
          );
      const known = optionsOf(typeOf(o, 'currency'));
      const missing = known.length ? all.filter((c) => c !== own && !known.includes(c)) : [];
      if (missing.length)
        bad(app.src, ['rates'], `${rates}.currency has no option ${missing.join(', ')}`);
    }
  }

  for (const o of objects) {
    const cur = o.def.currency;
    if (!cur) continue;
    if (!others)
      bad(o.src, ['currency'], 'the app has one currency', 'add currencies and rates to app.yaml');
    const f = typeOf(o, cur.field);
    if (f?.type !== 'select')
      bad(
        o.src,
        ['currency', 'field'],
        f ? `'${cur.field}' is ${f.type}, not a select` : `no field '${cur.field}'`,
        `add ${cur.field}: { type: select, options: [${all.join(', ')}] }`,
      );
    else if (others) {
      const strange = optionsOf(f).filter((x) => !all.includes(x));
      if (strange.length)
        bad(
          o.src,
          ['fields', cur.field],
          `${strange.join(', ')} is not a currency of the app`,
          `currencies: ${all.join(', ')}`,
        );
    }
    if (cur.date !== undefined && !['date', 'datetime'].includes(typeOf(o, cur.date)?.type ?? ''))
      bad(o.src, ['currency', 'date'], `'${cur.date}' is not a date field`);
  }

  // Amounts in several currencies are no sum.
  for (const o of objects)
    for (const f of o.fields) {
      const sum = f.def.type === 'money' ? rollupInput(f).sum : undefined;
      if (sum === undefined) continue;
      const [name, field] = sum.split('.');
      const from = objects.find((x) => x.def.object === name);
      const theirs = from?.fields.find((x) => x.name === field);
      const mixed = (x: ParsedObject | undefined, y: ParsedField | undefined) =>
        y?.def.type === 'money' && y.def.currency !== 'app' && x?.def.currency !== undefined;
      if (mixed(o, f) || mixed(from, theirs))
        bad(
          f.src ?? o.src,
          [...f.path, 'sum'],
          `'${f.name}' may add amounts in several currencies`,
          'sum amounts of the app currency (currency: app), or use a report: it converts',
        );
    }

  // A copied amount keeps its number, so both ends must be in one currency.
  const holds = (o: ParsedObject, f: ParsedField | undefined) =>
    f?.def.type === 'money' && f.def.currency !== 'app' ? o.def.currency?.field : undefined;
  for (const o of objects)
    for (const f of o.fields.flatMap((x) => [x, ...x.children])) {
      const spec = f.def.type === 'money' ? f.def.fetch : undefined;
      if (spec === undefined) continue;
      const own = o.fields.includes(f)
        ? o.fields
        : o.fields.find((x) => x.children.includes(f))!.children;
      const { hops, field: from } = walkFields(spec, (n) =>
        n === undefined ? own : (objects.find((x) => x.def.object === n)?.fields ?? []),
      );
      const target = objects.find((x) => x.def.object === hops.at(-1)?.to);
      if (!target || !from) continue;
      const link = hops.map((h) => h.name).join('.');
      const theirs = holds(target, from);
      const ours = holds(o, f);
      if (theirs === ours && ours === undefined) continue;
      const code = ours === undefined ? undefined : typeOf(o, ours);
      if (ours && theirs && code?.type === 'select' && code.fetch === `${link}.${theirs}`) continue;
      bad(
        f.src ?? o.src,
        [...f.path, 'fetch'],
        `${target.def.object}.${from.name} may be in another currency than '${f.name}'`,
        ours && theirs && own === o.fields
          ? `give '${ours}' fetch: ${link}.${theirs}, or let people type the amount`
          : 'let people type the amount, or keep both in one currency (currency: app)',
      );
    }
}

function checkNaming(o: ParsedObject): void {
  const pattern = o.def.naming ?? '';
  const scalarFields = new Set(
    Object.entries(o.def.fields)
      .filter(([, v]) => {
        const t = isPlainObject(v) ? v['type'] : v;
        return t !== 'table' && t !== 'attachment' && t !== 'multiselect';
      })
      .map(([k]) => k),
  );
  const stray = pattern.replace(/\{[^{}]*\}/g, '');
  if (/[{}]/.test(stray)) {
    o.src.diag('SD035', ['naming'], `unbalanced braces in '${pattern}'`);
    return;
  }
  for (const [, token = ''] of pattern.matchAll(/\{([^{}]*)\}/g)) {
    if (DATE_TOKENS.has(token) || /^#{1,10}$/.test(token) || scalarFields.has(token)) continue;
    o.src.diag('SD035', ['naming'], `unknown naming token '{${token}}'`, {
      hint: didYouMean(token, [...DATE_TOKENS, ...scalarFields]),
    });
  }
}

// ---- canonical model ----

function i18n(label: string | Record<string, string> | undefined, name: string): I18nText {
  if (label === undefined) return { en: humanize(name) };
  if (typeof label === 'string') return { en: label };
  return { ...label };
}

const FIELD_KEYS = [
  'description',
  'default',
  'computed',
  'fetch',
  'max_length',
  'pattern',
  'format',
  'code',
  'min',
  'max',
  'gt',
  'lt',
  'precision',
  'scale',
  'to',
  'filter',
  'accept',
  'multiple',
  'renamed_from',
  'widget',
  'read',
  'write',
  'sample',
] as const;

function rollupIn(f: ParsedField, self: string, objects: ParsedObject[]): Rollup | undefined {
  if (!isRollup(f)) return undefined;
  const of = (n: string) => objects.find((x) => x.def.object === n)?.fields ?? [];
  const { object, field, link } = rollupParts(f, self, of);
  const { where } = rollupInput(f);
  if (link === undefined) return undefined;
  return {
    object,
    link,
    ...(field === undefined ? {} : { field }),
    ...(where === undefined ? {} : { where }),
  };
}

const canonicalOptions = (
  options: NonNullable<SignalInput['options']>,
): NonNullable<Field['options']> =>
  options.map((o) =>
    typeof o === 'string'
      ? { value: o, label: { en: humanize(o) } }
      : { value: o.value, label: i18n(o.label, o.value), ...(o.tone ? { tone: o.tone } : {}) },
  );

const canonicalSignal = (name: string, s: SignalInput, objects: ParsedObject[]): SignalDef => ({
  name,
  type: s.type,
  label: i18n(s.label, name),
  ...(s.description !== undefined ? { description: s.description } : {}),
  ...(s.unit !== undefined ? { unit: s.unit } : {}),
  ...(s.decimals !== undefined ? { decimals: s.decimals } : {}),
  ...(s.options ? { options: canonicalOptions(s.options) } : {}),
  ...(s.of !== undefined ? { of: s.of } : {}),
  read: [...signalReaders(s, objects)],
  write: [...(s.write ?? [])],
  ...signalTimes(s),
  ...(s.alerts ? { alerts: signalAlerts(s)! } : {}),
  ...(s.sample ? { sample: [...s.sample] } : {}),
});

function canonicalField(f: ParsedField, currency?: string, rollup?: Rollup): Field {
  const d = f.def as Record<string, unknown> & FieldInput;
  const out: Field = {
    name: f.name,
    type: d.type,
    label: i18n(d.label, f.name),
    required: d.required ?? false,
    readonly: d.readonly ?? rollup !== undefined,
    hidden: d.hidden ?? false,
    unique: 'unique' in d && d.unique === true,
    index: 'index' in d && d.index === true,
  };
  const target = out as unknown as Record<string, unknown>;
  for (const k of FIELD_KEYS) if (d[k] !== undefined) target[k] = d[k];
  const worked = workedText(f);
  if (worked !== undefined) {
    delete out.default;
    out.worked = worked;
  }
  if (rollup) Object.assign(out, { readonly: true, rollup });
  if (d.live === true && d.fetch !== undefined) Object.assign(out, { readonly: true, live: true });
  if (d.personal === true) out.personal = true;
  if (d.type === 'text' && d.pattern_message !== undefined)
    out.pattern_message = i18n(d.pattern_message, f.name);
  if (d.type === 'money' && currency !== undefined && d.currency !== 'app')
    out.currency_field = currency;
  if (d.type === 'select' || d.type === 'multiselect') {
    out.options = canonicalOptions(d.options);
    const list = out.default;
    if (Array.isArray(list))
      out.default = out.options.map((o) => o.value).filter((v) => list.includes(v));
  }
  if (d.type === 'attachment') {
    out.accept = d.accept ?? [];
    const max = d.max_size === undefined ? undefined : parseSize(d.max_size);
    if (max !== undefined) out.max_size = max;
    out.multiple = d.multiple ?? false;
  }
  if (d.type === 'table') out.fields = f.children.map((x) => canonicalField(x, currency));
  return out;
}

function canonical(app: AppInput, objects: ParsedObject[]): SpecModel {
  const objs: ObjectDef[] = [...objects]
    .sort((a, b) => a.def.object.localeCompare(b.def.object))
    .map((o) => {
      const permissions: ObjectDef['permissions'] = {};
      for (const role of Object.keys(o.permissions)) {
        const p = o.permissions[role]!;
        permissions[role] = { ops: OPERATIONS.filter((op) => p.ops.includes(op)) };
        if (p.only) permissions[role].only = p.only;
        if (p.where !== undefined) permissions[role].where = p.where;
      }
      const def: ObjectDef = {
        name: o.def.object,
        ...(o.pkg !== undefined ? { package: o.pkg } : {}),
        label: i18n(o.def.label, o.def.object),
        fields: o.fields.map((f) =>
          canonicalField(f, o.def.currency?.field, rollupIn(f, o.def.object, objects)),
        ),
        permissions,
      };
      if (o.def.description !== undefined) def.description = o.def.description;
      if (o.def.icon !== undefined) def.icon = o.def.icon;
      if (o.def.hooks) {
        const hooks: NonNullable<ObjectDef['hooks']> = {};
        for (const e of HOOK_EVENTS) {
          const v = o.def.hooks[e];
          if (v !== undefined) hooks[e] = [v].flat();
        }
        def.hooks = hooks;
      }
      const wf = canonicalWorkflow(o);
      if (wf) def.workflow = wf;
      if (o.def.naming !== undefined) def.naming = o.def.naming;
      if (app.timezone !== undefined && app.timezone !== 'UTC') def.timezone = app.timezone;
      if (o.def.title_field !== undefined) def.title_field = o.def.title_field;
      if (o.def.currency) {
        const { field, date } = o.def.currency;
        def.currency = { field, ...(date !== undefined ? { date } : {}) };
      }
      if (o.def.renamed_from !== undefined) def.renamed_from = o.def.renamed_from;
      if (o.def.comments === false) def.comments = false;
      if (o.def.repeat) def.repeat = true;
      if (Object.values(o.def.checks ?? {}).some((c) => c.must !== undefined))
        def.checks = canonicalChecks(
          o.def.checks!,
          def.fields.map((f) => f.name),
        );
      const guards = canonicalGuards(o.def.checks ?? {});
      if (guards.length) def.guards = guards;
      if (o.def.unique) def.unique = o.def.unique.map((x) => [...x]);
      const reminders = Object.entries(o.def.reminders ?? {});
      if (reminders.length)
        def.reminders = reminders.map(([name, r]) => ({
          name,
          date: r.date,
          ...(r.before !== undefined ? { before: r.before } : {}),
          ...(r.after !== undefined ? { after: r.after } : {}),
          ...(r.where !== undefined ? { where: r.where } : {}),
          notify: r.notify.map((n) => ({ to: n.to, title: i18n(n.title, '') })),
        }));
      if (Object.keys(o.def.emails ?? {}).length) def.emails = canonicalEmails(o.def.emails!);
      if (o.def.keep) {
        const { where, ...keep } = o.def.keep;
        def.keep = where === undefined ? keep : { ...keep, where };
      }
      if (o.def.search !== undefined) def.search = [...o.def.search];
      return def;
    });
  for (const def of objs) {
    const linked = linkedFields(def, objs, app.app);
    if (linked) def.linked = linked;
  }
  const roles = app.roles
    ? [...new Set(app.roles)]
    : [...new Set(objs.flatMap((o) => Object.keys(o.permissions)))].sort();
  const appDef: AppDef = { name: app.app, label: i18n(app.label, app.app), roles };
  if (app.role_labels)
    appDef.role_labels = Object.fromEntries(
      Object.entries(app.role_labels).map(([r, l]) => [r, i18n(l, r)]),
    );
  if (app.description !== undefined) appDef.description = app.description;
  if (app.use !== undefined) appDef.use = [...app.use];
  if (app.currency !== undefined) appDef.currency = app.currency;
  const others = app.currencies?.filter((c) => c !== app.currency);
  if (others?.length) appDef.currencies = [...new Set(others)];
  if (app.rates !== undefined) appDef.rates = app.rates;
  if (app.timezone !== undefined && app.timezone !== 'UTC') appDef.timezone = app.timezone;
  if (app.paper === 'Letter') appDef.paper = app.paper;
  if (app.languages !== undefined) appDef.languages = [...app.languages];
  if (app.company) {
    const { name: company, address, logo } = app.company;
    appDef.company = {
      name: company,
      ...(address !== undefined ? { address } : {}),
      ...(logo !== undefined ? { logo } : {}),
    };
  }
  if (app.theme) {
    const theme: ThemeDef = {};
    for (const k of [
      'accent',
      'neutral',
      'radius',
      'density',
      'sidebar',
      'font',
      'logo',
      'logo_dark',
      'icon',
    ] as const)
      if (app.theme[k] !== undefined) (theme as Record<string, string>)[k] = app.theme[k];
    appDef.theme = theme;
  }
  if (app.offline) appDef.offline = app.offline === true ? { days: 7 } : { ...app.offline };
  if (app.keep_deleted !== undefined) appDef.keep_deleted = app.keep_deleted;
  if (app.jobs)
    appDef.jobs = Object.entries(app.jobs).map(([n, j]) => ({
      name: n,
      label: i18n(j.label, n),
      cron: j.cron,
      hook: j.hook,
      tenant: j.tenant ?? 'each',
    }));
  if (app.webhooks)
    appDef.webhooks = Object.entries(app.webhooks)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([n, w]) => ({
        name: n,
        url: w.url,
        on: [...w.on],
        ...(w.secret_env !== undefined ? { secretEnv: w.secret_env } : {}),
      }));
  if (app.forms)
    appDef.forms = Object.entries(app.forms).map(([n, f]) => ({
      name: n,
      object: f.object,
      role: f.role,
      label: i18n(f.label, n),
      ...(f.intro !== undefined ? { intro: i18n(f.intro, n) } : {}),
      ...(f.thanks !== undefined ? { thanks: i18n(f.thanks, n) } : {}),
      fields: [...f.fields],
      required: [...(f.required ?? [])],
      ...(f.labels !== undefined
        ? { labels: Object.fromEntries(Object.entries(f.labels).map(([k, v]) => [k, i18n(v, k)])) }
        : {}),
      ...(f.offer !== undefined
        ? { offer: structuredClone(f.offer) as Record<string, FormOffer> }
        : {}),
      set: { ...f.set },
    }));
  if (app.signals)
    appDef.signals = Object.entries(app.signals).map(([n, s]) => canonicalSignal(n, s, objects));
  return { specVersion: 0, app: appDef, objects: objs };
}

/** Deterministic JSON text of the canonical model. */
export function toCanonicalJson(model: SpecModel): string {
  return JSON.stringify(model, null, 2) + '\n';
}
