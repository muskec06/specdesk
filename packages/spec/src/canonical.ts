// SPDX-License-Identifier: AGPL-3.0-or-later
/** The model of a spec in one form, whatever way it was written. */
import { canonicalChecks, canonicalGuards } from './checks.js';
import { canonicalEmails } from './emails.js';
import { workedText } from './expr.js';
import { parseSize } from './files.js';
import { linkedFields } from './linked.js';
import type { ParsedField, ParsedObject } from './load-fields.js';
import type {
  AppDef,
  Field,
  FormOffer,
  I18nText,
  ObjectDef,
  SignalDef,
  SpecModel,
} from './model.js';
import { isRollup, rollupInput, rollupParts, type Rollup } from './rollup.js';
import {
  HOOK_EVENTS,
  OPERATIONS,
  type AppInput,
  type FieldInput,
  type SignalInput,
} from './schema.js';
import { ASK_TIME, ROUTE_TIME, timeOf, type ParsedRoute } from './routes.js';
import { signalAlerts, signalReaders, signalTimes } from './signals.js';
import type { ThemeDef } from './theme.js';
import { humanize } from './util.js';
import { canonicalWorkflow } from './workflow.js';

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
  if (d.refetch === true && d.fetch !== undefined) out.refetch = true;
  if (d.personal === true) out.personal = true;
  if (d.copy === false) out.copy = false;
  if (d.type === 'link' && d.belongs === true) out.belongs = true;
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

export function canonical(
  app: AppInput,
  objects: ParsedObject[],
  routes: readonly ParsedRoute[] = [],
): SpecModel {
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
  if (routes.length)
    appDef.routes = routes.map(({ name, def: r, takes, gives }) => ({
      name,
      method: r.method,
      roles: [...new Set(r.roles)],
      ...(r.description !== undefined ? { description: r.description } : {}),
      takes: takes.map((f) => canonicalField(f)),
      gives: gives.map((f) => canonicalField(f)),
      many: r.many ?? false,
      hook: r.hook ?? name,
      ...(r.ask !== undefined ? { ask: r.ask } : {}),
      timeout: timeOf(r.timeout, ROUTE_TIME),
    }));
  if (app.servers)
    appDef.servers = Object.entries(app.servers).map(([name, s]) => ({
      name,
      url: s.url,
      headers: { ...s.headers },
      timeout: timeOf(s.timeout, ASK_TIME),
    }));
  return { specVersion: 0, app: appDef, objects: objs };
}

/** Deterministic JSON text of the canonical model. */
export function toCanonicalJson(model: SpecModel): string {
  return JSON.stringify(model, null, 2) + '\n';
}
