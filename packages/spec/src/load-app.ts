// SPDX-License-Identifier: AGPL-3.0-or-later
/** What app.yaml says, and the files of code it names, checked against the objects. */
import { CODES } from './codes.js';
import type { ComponentInfo } from './components.js';
import { CronError, parseCron } from './cron.js';
import { RATE_FIELDS } from './currency.js';
import { hiddenFields } from './field-access.js';
import { filterTerms } from './filter.js';
import { walkFields } from './linked.js';
import type { ParsedField, ParsedObject } from './load-fields.js';
import type { Block, SpecModel } from './model.js';
import { can } from './permissions.js';
import { rollupInput } from './rollup.js';
import { HOOK_EVENTS, type AppInput, type FieldInput } from './schema.js';
import { SourceFile, type PathSeg } from './source.js';
import { accentHex, accentProblem, THEME_ACCENTS } from './theme.js';
import { didYouMean } from './util.js';
import { watchBlocked } from './watch-access.js';
import { stepNames } from './workflow.js';

/**
 * Who is told of a number has to be able to read all it is made of (VW020): the job counts once
 * for everybody (D-310).
 */
export function checkWatches(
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
export function checkViewRoles(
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
export function checkDrafts(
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
export function checkAttention(model: SpecModel, src: SourceFile | undefined): void {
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

export function checkApp(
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

/** Types only: hooks/_types.d.ts, or what an app declares itself. */
export const DECLARATIONS = /(?:^|[\\/])hooks[\\/][^\\/]+\.d\.ts$/;

export const HOOK_FILE = /(?:^|[\\/])hooks[\\/]([A-Za-z0-9_]+)\.ts$/;

/** Names a hook file exports (`export [async] function name` / `export const name`). */
export function exportsOf(text: string): Set<string> {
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
export function checkWidgets(
  objects: ParsedObject[],
  components: Map<string, ComponentInfo>,
): void {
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
      if (comp.writes ?? comp.calls)
        src.diag(
          'CM004',
          at,
          `component '${name}' ${comp.writes ? 'writes' : 'calls a route'}, which a widget does not`,
          {
            hint: 'the form saves what a widget edits; put the component on a page as a block',
          },
        );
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
export function checkHooks(objects: ParsedObject[], exportsByFile: Map<string, Set<string>>): void {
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
export function checkJobs(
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
export function checkRoleLabels({ src, def }: { src: SourceFile; def: AppInput }): void {
  for (const role of Object.keys(def.role_labels ?? {}))
    if (def.roles && !def.roles.includes(role) && role !== 'admin')
      src.diag('SD036', ['role_labels', role], `role '${role}' is not declared in app.yaml`, {
        key: true,
        hint: didYouMean(role, def.roles) ?? `roles: ${def.roles.join(', ')}`,
      });
}

/** Theme (faz-12/01): accent is a preset or a hex color with AA contrast in light mode. */
export function checkTheme(app: { src: SourceFile; def: AppInput }): void {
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
export function checkWebhooks(
  app: { src: SourceFile; def: AppInput },
  objects: ParsedObject[],
): void {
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

/** Other currencies, their rates and the objects that use them (SD050, D-248). */
export function checkCurrencies(
  app: { src: SourceFile; def: AppInput },
  objects: ParsedObject[],
): void {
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
