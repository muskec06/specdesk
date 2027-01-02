// SPDX-License-Identifier: AGPL-3.0-or-later
/** Which fields a caller may read and write (`read`/`write` roles of a field, D-196). */
import { readsOf } from './checks.js';
import { parseGroupBy } from './far.js';
import { filterRefs, filterTerms } from './filter.js';
import { limitField } from './marks.js';
import { can } from './permissions.js';
import { parseMeasure, parseSides } from './measure.js';
import type {
  AttentionSource,
  Block,
  Field,
  MenuGroup,
  ObjectDef,
  SpecModel,
  ViewDef,
} from './model.js';

type Rule = Pick<Field, 'read' | 'write'>;
type Roles = readonly string[] | undefined;

/** Whether `roles` get to see a view, a page or a menu group. */
const shown = (x: { roles?: readonly string[] }, roles: readonly string[]): boolean =>
  !x.roles || x.roles.some((r) => roles.includes(r));

/** Whether `roles` may read a field of a record they may read; undefined roles: trusted code. */
export function mayReadField(f: Rule, roles: Roles): boolean {
  return !roles || !f.read || f.read.some((r) => roles.includes(r));
}

/** Whether `roles` may set a field; whoever cannot read it cannot set it either. */
export function mayWriteField(f: Rule, roles: Roles): boolean {
  return mayReadField(f, roles) && (!roles || !f.write || f.write.some((r) => roles.includes(r)));
}

/** Names of the fields `roles` may not read. */
export function hiddenFields(def: ObjectDef, roles: Roles): string[] {
  return def.fields.filter((f) => !mayReadField(f, roles)).map((f) => f.name);
}

/** Columns of tables they may read that `roles` may not (faz-44/03), by the table. */
export function hiddenColumns(def: ObjectDef, roles: Roles): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  if (!roles) return out;
  for (const t of def.fields) {
    const gone = (t.fields ?? []).filter((c) => !mayReadField(c, roles)).map((c) => c.name);
    if (gone.length && mayReadField(t, roles)) out.set(t.name, new Set(gone));
  }
  return out;
}

/** Whether `roles` see less of a record than is there. */
export const seesLess = (def: ObjectDef, roles: Roles): boolean =>
  hiddenFields(def, roles).length > 0 || hiddenColumns(def, roles).size > 0;

/** The first field or column of `values` that `roles` may not read or, for `write`, not set. */
export function deniedIn(
  def: ObjectDef,
  roles: Roles,
  values: Readonly<Record<string, unknown>>,
  what: 'read' | 'write' = 'read',
): string | undefined {
  const may = what === 'read' ? mayReadField : mayWriteField;
  for (const f of def.fields) {
    if (!Object.hasOwn(values, f.name)) continue;
    if (!may(f, roles)) return f.name;
    const rows = values[f.name];
    if (!Array.isArray(rows)) continue;
    const c = f.fields?.find(
      (x) =>
        !may(x, roles) &&
        rows.some((r: unknown) => typeof r === 'object' && r !== null && Object.hasOwn(r, x.name)),
    );
    if (c) return `${f.name}.${c.name}`;
  }
  return undefined;
}

const cache = new WeakMap<SpecModel, Map<string, SpecModel>>();

/**
 * The app as `roles` see it: fields they cannot read are gone, with the columns, sorts and form
 * places that show them; views and page blocks that filter, group or measure by one are gone as
 * a whole, as they would tell something else without it. Fields they cannot write are readonly.
 * Views, pages and menu groups for other roles are gone too (faz-20/03, faz-35/05).
 * For reading and showing only: writes are checked against the full model.
 */
export function modelFor(model: SpecModel, roles: Roles): SpecModel {
  const limited =
    model.objects.some((o) => ruled(o)) ||
    model.pages?.some((p) => p.roles) ||
    model.menu?.some((g) => g.roles) ||
    model.app.signals?.length ||
    model.app.routes?.length ||
    model.app.servers ||
    model.views?.some(
      (v) =>
        v.roles ||
        (v.type === 'list' ? v.marks : v.type === 'report' && v.measures.some((m) => m.marks)),
    );
  if (!roles || !limited) return model;
  const known = model.app.roles.filter((r) => roles.includes(r));
  const key = known.join();
  let byRoles = cache.get(model);
  if (!byRoles) cache.set(model, (byRoles = new Map()));
  let out = byRoles.get(key);
  if (!out) byRoles.set(key, (out = strip(model, known)));
  return out;
}

/** Whether a field or a column of the object is for some roles only. */
const ruled = (o: ObjectDef): boolean =>
  o.fields.some((f) => f.read ?? f.write ?? f.fields?.some((c) => c.read ?? c.write));

function strip(model: SpecModel, roles: readonly string[]): SpecModel {
  const gone = new Map(model.objects.map((o) => [o.name, new Set(hiddenFields(o, roles))]));
  const names = (object: string) => {
    const hidden = gone.get(object) ?? new Set<string>();
    const no = (field: string | undefined): boolean => {
      if (field === undefined) return false;
      const [first = '', ...rest] = field.split('.');
      if (hidden.has(first)) return true;
      // Over a link the field of the linked record counts too (D-285).
      const f = rest.length
        ? model.objects.find((o) => o.name === object)?.fields.find((x) => x.name === first)
        : undefined;
      if (f?.type === 'table') {
        const c = f.fields?.find((x) => x.name === rest[0]);
        if (!c) return false;
        if (!mayReadField(c, roles)) return true;
        return rest.length > 1 && c.to !== undefined && names(c.to).no(rest.slice(1).join('.'));
      }
      return f?.type === 'link' && f.to !== undefined && names(f.to).no(rest.join('.'));
    };
    const noFilter = (filter: string | undefined) =>
      filter !== undefined && filterTerms(filter).some((t) => t.key !== undefined && no(t.field));
    return {
      no,
      noFilter,
      noGroup: (g: string) => (parseSides(g) ?? [{ field: g }]).some((s) => no(s.field)),
      noMeasure: (m: string) => {
        const p = parseMeasure(m);
        return !!p && (no(p.field) || noFilter(p.where) || noFilter(p.of) || noFilter(p.minus));
      },
      keep: (list: readonly string[]) => list.filter((f) => !no(f)),
      sort: (s: string) =>
        s
          .split(',')
          .filter((k) => !no(k.trim().replace(/^-/, '')))
          .join(','),
    };
  };
  /** Copies `v` with its optional lists and sort reduced; an empty one is left out. */
  const reduce = <T extends object>(object: string, v: T, lists: (keyof T)[]): T => {
    const n = names(object);
    const kept = Object.entries(v).flatMap(([k, was]: [string, unknown]) => {
      if (k !== 'sort' && !lists.includes(k as keyof T)) return [[k, was]];
      const now = typeof was === 'string' ? n.sort(was) : n.keep(was as string[]);
      return now.length ? [[k, now]] : [];
    });
    return Object.fromEntries(kept) as T;
  };

  /** Whether every object on the way to a field is one the roles may read. */
  const reads = (object: string, path = ''): boolean => {
    const def = model.objects.find((o) => o.name === object);
    if (!def || !can(def, roles, 'read')) return false;
    const [first, ...rest] = path.split('.');
    const to = rest.length ? def.fields.find((f) => f.name === first)?.to : undefined;
    return to === undefined || reads(to, rest.join('.'));
  };

  const view = (v: ViewDef): ViewDef | undefined => {
    const n = names(v.object);
    switch (v.type) {
      case 'list':
      case 'master_detail': {
        if (n.noFilter(v.filter)) return undefined;
        const out: typeof v = reduce<typeof v>(
          v.object,
          v,
          (v.type === 'list' ? ['columns', 'totals'] : ['columns']) as (keyof typeof v)[],
        );
        if (out.type === 'list' && out.group_by && n.no(parseGroupBy(out.group_by).field))
          delete out.group_by;
        if (out.type === 'list' && n.no(out.strip)) delete out.strip;
        if (out.type === 'list' && out.cards) {
          const c = { ...out.cards, show: n.keep(out.cards.show) };
          if (n.no(c.title)) delete c.title;
          if (n.no(c.status)) delete c.status;
          if (n.no(c.number)) delete c.number;
          if (n.no(c.picture)) delete c.picture;
          const of = c.fill?.of;
          if (n.no(c.fill?.value) || (typeof of === 'string' && n.no(of))) delete c.fill;
          out.cards = c;
        }
        // A limit would tell something of the number behind it (D-299).
        if (out.type === 'list' && out.marks) {
          const seen = Object.entries(out.marks).filter(([f]) => !n.no(f) && reads(v.object, f));
          if (seen.length) out.marks = Object.fromEntries(seen);
          else delete out.marks;
        }
        return out;
      }
      case 'tree':
        return n.no(v.parent) || n.noFilter(v.filter)
          ? undefined
          : reduce(v.object, v, ['columns']);
      case 'kanban': {
        if (n.no(v.group_by) || n.noFilter(v.filter)) return undefined;
        const out = v.card ? { ...v, card: n.keep(v.card) } : { ...v };
        if (n.no(v.color_by)) delete out.color_by;
        return out;
      }
      case 'calendar': {
        if (n.no(v.date_field) || n.noFilter(v.filter)) return undefined;
        const out = reduce(v.object, v, ['show']);
        if (n.no(v.end_field)) delete out.end_field;
        if (n.no(v.group_by)) delete out.group_by;
        if (n.no(v.color_by)) delete out.color_by;
        return out;
      }
      case 'gantt': {
        if (n.no(v.start) || n.no(v.end) || n.noFilter(v.filter)) return undefined;
        const out = { ...v };
        if (n.no(v.group_by)) delete out.group_by;
        if (n.no(v.color_by)) delete out.color_by;
        return out;
      }
      case 'report': {
        const flow = model.objects.find((o) => o.name === v.object)?.workflow?.field;
        if (n.no(v.x) || n.no(v.y) || (v.chart === 'funnel' && n.no(flow))) {
          // The table says nothing about these fields; the chart does.
          const plain = { ...v };
          delete plain.chart;
          delete plain.steps;
          delete plain.x;
          delete plain.y;
          return view(plain);
        }
        return n.noFilter(v.filter) ||
          v.group_by.some((g) => n.noGroup(g.field)) ||
          v.measures.some((m) => n.noMeasure(m.measure))
          ? undefined
          : reads(v.object)
            ? v
            : {
                ...v,
                measures: v.measures.map((m) => {
                  const bare = { ...m };
                  delete bare.marks;
                  delete bare.watch;
                  return bare;
                }),
              };
      }
      case 'print':
        return {
          ...v,
          header: n.keep(v.header),
          sections: v.sections
            .map((s) => ({ ...s, fields: n.keep(s.fields) }))
            .filter((s) => s.fields.length),
          tables: v.tables
            .filter((t) => !n.no(t.field))
            .map((t) => ({ ...t, columns: t.columns.filter((c) => !n.no(`${t.field}.${c}`)) }))
            .filter((t) => t.columns.length),
          totals: n.keep(v.totals),
        };
      case 'form': {
        const out = { ...v };
        if (v.layout)
          out.layout = v.layout
            .map((s) => ({ ...s, fields: n.keep(s.fields) }))
            .filter((s) => s.fields.length);
        if (v.rules)
          out.rules = Object.fromEntries(
            Object.entries(v.rules).filter(
              ([f, r]) => !n.no(f) && !n.noFilter(r.show_if) && !n.noFilter(r.require_if),
            ),
          );
        if (v.related)
          out.related = v.related
            .filter((r) => !names(r.object).no(r.link_field) && !n.no(r.match))
            .map((r) => reduce(r.object, r, ['columns']));
        return out;
      }
    }
  };
  const views = model.views?.flatMap((v) => (shown(v, roles) ? (view(v) ?? []) : []));
  const lost = new Set(
    (model.views ?? [])
      .filter((v) => !views!.some((x) => x.object === v.object && x.name === v.name))
      .map((v) => `${v.object}/${v.name}`),
  );

  const block = (b: Block): Block | undefined => {
    if (b.kind === 'section') return { ...b, blocks: b.blocks.flatMap((x) => block(x) ?? []) };
    if (b.kind === 'tabs')
      return {
        ...b,
        tabs: b.tabs.map((t) => ({ ...t, blocks: t.blocks.flatMap((x) => block(x) ?? []) })),
      };
    if (b.kind === 'links') {
      const links = b.links.filter((l) => open(l.to));
      return links.length ? { ...b, links } : undefined;
    }
    if (b.kind === 'attention') {
      const from = b.from.flatMap((s): AttentionSource[] => {
        const n = names(s.object);
        if (s.kind === 'report') return lost.has(`${s.object}/${s.view}`) ? [] : [s];
        if (s.kind === 'approvals') return [s];
        if (n.noFilter(s.filter)) return [];
        const seen = { ...s, show: n.keep(s.show) };
        if (s.sort?.split(',').some((k) => n.no(k.replace(/^-/, '')))) delete seen.sort;
        return [seen];
      });
      return from.length ? { ...b, from } : undefined;
    }
    if (b.kind === 'signal' && !out.app.signals?.some((s) => s.name === b.signal)) return undefined;
    if (!('object' in b) || b.object === undefined) return b;
    const n = names(b.object);
    const has = <K extends string>(k: K) => (b as { [P in K]?: unknown })[k] as string | undefined;
    if (
      n.noFilter(has('filter')) ||
      n.noFilter(has('goalFilter')) ||
      n.no(has('date')) ||
      n.no(has('x')) ||
      n.no(has('y')) ||
      n.no(has('field')) ||
      n.noGroup(has('group') ?? '') ||
      n.noMeasure(has('measure') ?? '') ||
      n.noMeasure(String(has('goal') ?? '')) ||
      lost.has(`${b.object}/${has('view') ?? ''}`)
    )
      return undefined;
    if (b.kind === 'chart' && n.noGroup(parseGroupBy(b.stack ?? b.beside ?? '').field)) {
      // A heat map is nothing without its second group.
      if (b.chart === 'heat') return undefined;
      // The chart itself says nothing about the field.
      const plain = { ...b };
      delete plain.stack;
      delete plain.beside;
      return plain;
    }
    if (b.kind === 'signal' && b.marks) {
      // A limit they may not read is no mark for them, and its name is not told.
      const seen = Object.entries(b.marks).filter(([, m]) => !n.no(limitField(String(m))?.field));
      return { ...b, marks: Object.fromEntries(seen) };
    }
    return reduce(b.object, b, ['fields' as keyof Block]);
  };

  /** Pages and views for other roles, as link targets. */
  const closed = new Set([
    ...(model.pages ?? []).filter((p) => !shown(p, roles)).map((p) => `/p/${p.name}`),
    ...[...lost].map((v) => `/${v.replace('/', '/views/')}`),
  ]);
  const open = (to: string) => !closed.has(to.split('?')[0]!);

  const out: SpecModel = {
    ...model,
    objects: model.objects.map((o) => {
      const n = names(o.name);
      if (!ruled(o)) return o;
      // Reminders and emails are the server's business, and name fields hidden here.
      const seen = { ...o };
      delete seen.reminders;
      // That there are some may be known (an admin's menu), not what they say.
      if (seen.emails) seen.emails = [];
      delete seen.keep;
      // A rule over a value they may not see is the server's to say.
      if (seen.checks)
        seen.checks = seen.checks.filter(
          (c) => ![c.field, ...readsOf(c.must)].some((f) => n.no(f)),
        );
      if (seen.guards)
        seen.guards = seen.guards.filter(
          (g) => ![g.field, ...filterRefs(g.where)].some((f) => n.no(f)),
        );
      // Fields unique together would name one hidden from them.
      if (seen.unique) seen.unique = seen.unique.filter((g) => !g.some((f) => n.no(f)));
      return {
        ...seen,
        fields: o.fields
          .filter((f) => !n.no(f.name))
          .map((f) => {
            const inside = f.fields
              ?.filter((c) => mayReadField(c, roles))
              .map((c) => (mayWriteField(c, roles) ? c : { ...c, readonly: true }));
            const g = inside ? { ...f, fields: inside } : f;
            return mayWriteField(f, roles) ? g : { ...g, readonly: true };
          }),
        ...(o.search ? { search: n.keep(o.search) } : {}),
      };
    }),
  };
  // What a form asks and sets would name the fields hidden from them.
  if (model.app.forms)
    out.app = {
      ...model.app,
      forms: model.app.forms.filter(
        (f) =>
          ![...f.fields, ...Object.keys(f.set)].some((x) => names(f.object).no(x)) &&
          !Object.entries(f.offer ?? {}).some(([link, x]) => {
            const def = model.objects.find((o) => o.name === f.object);
            const n = names(def?.fields.find((y) => y.name === link)?.to ?? '');
            return n.noFilter(x.where) || x.show.some(n.no);
          }),
      ),
    };
  // One they may only write is not there either: the server asks the whole model for that.
  if (model.app.signals)
    out.app = {
      ...out.app,
      signals: model.app.signals
        .filter((s) => s.read.some((r) => roles.includes(r)))
        // Who is told is a matter of the server.
        .map((s) => {
          const seen = { ...s };
          delete seen.alerts;
          return seen;
        }),
    };
  if (model.app.routes)
    out.app = {
      ...out.app,
      routes: model.app.routes.filter((r) => r.roles.some((x) => roles.includes(x))),
    };
  // Where the server asks, and with which settings, is its own matter.
  if (model.app.servers) {
    out.app = { ...out.app };
    delete out.app.servers;
  }
  if (views) out.views = views;
  if (model.menu)
    out.menu = model.menu
      .filter((g) => shown(g, roles))
      .map((g): MenuGroup => ({
        ...g,
        items: g.items.filter((i) => !lost.has(i) && !closed.has(i.replace(/^page:/, '/p/'))),
      }))
      .filter((g) => g.items.length);
  // An object in a group for others must not come back as one the menu does not name.
  const off = (model.menu ?? [])
    .filter((g) => !shown(g, roles))
    .flatMap((g) => g.items)
    .filter((i) => model.objects.some((o) => o.name === i));
  if (off.length) out.hidden = [...new Set([...(model.hidden ?? []), ...off])];
  if (model.pages)
    out.pages = model.pages
      .filter((p) => shown(p, roles))
      .map((p) => ({
        ...p,
        ...(p.header?.actions
          ? { header: { ...p.header, actions: p.header.actions.filter((a) => open(a.to)) } }
          : {}),
        ...(p.filters
          ? {
              filters: p.filters.flatMap((f) => {
                const on = Object.entries(f.on).filter(([o, x]) => !names(o).no(x));
                return on.length ? [{ ...f, on: Object.fromEntries(on) }] : [];
              }),
            }
          : {}),
        blocks: p.blocks.flatMap((b) => block(b) ?? []),
      }));
  return out;
}
