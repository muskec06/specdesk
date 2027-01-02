// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * View files (D-052): `views/<object>.yaml` (`object:` + named `views:`) and `views/_app.yaml`
 * (`menu:`, `pages:`). Parsed with positions, checked against the objects, made canonical.
 */
import type { z } from 'zod';
import type { ComponentInfo } from './components.js';
import type { Diagnostic } from './diagnostics.js';
import { parseWith } from './issues.js';
import type { MenuGroup, PageDef, ViewDef, ViewType } from './model.js';
import type { PathSeg, SourceFile } from './source.js';
import { isName, isPlainObject } from './util.js';
import {
  checkBlocks,
  checkLinks,
  componentBlock,
  pageFilter,
  type BlockCtx,
} from './view-blocks.js';
import { PRINT_PARTS, checkView } from './view-checks.js';
import { hintFor, i18n, type ObjectFields } from './view-fields.js';
import {
  VIEW_SCHEMAS,
  VIEW_TYPES,
  appViewsSchema,
  objectViewsSchema,
  pageSchema,
} from './view-schemas.js';

export interface ParsedViews {
  views: ViewDef[];
  menu?: MenuGroup[];
  hidden?: string[];
  pages?: PageDef[];
  /** Warnings: pages nobody finds (VW017). */
  unseen: Diagnostic[];
}

/** Parses and checks all view files; diagnostics go to each file. */
export function parseViews(
  objectFiles: { src: SourceFile; data: Record<string, unknown>; pkg?: string }[],
  appFiles: { src: SourceFile; data: Record<string, unknown> }[],
  objects: ObjectFields,
  components: Map<string, ComponentInfo> = new Map(),
  /** Roles of app.yaml; undefined when it names none. */
  roles?: readonly string[],
  /** Signals of app.yaml, as given. */
  signals: Record<string, { type: string; of?: string | undefined }> = {},
): ParsedViews {
  const views: ViewDef[] = [];
  const seen = new Map<string, { path: string; pkg: string | undefined }>();
  const viewNames = new Map<string, Set<string>>();
  const viewTypes = new Map<string, string>();
  /** Where each view name of an object is defined, for clashes across files (D-125). */
  const viewAt = new Map<string, string>();

  for (const { src, data, pkg } of objectFiles) {
    const def = parseWith(src, objectViewsSchema, data, [], () => ['object', 'views']);
    if (!def) continue;
    const fields = objects.get(def.object);
    if (!fields) {
      src.diag('VW001', ['object'], `unknown object '${def.object}'`, {
        hint: hintFor(def.object, objects.keys(), 'objects'),
      });
      continue;
    }
    // One views file per object, plus one in the app for a package's object (D-125).
    const first = seen.get(def.object);
    if (first && first.pkg === pkg) {
      src.diag('VW005', ['object'], `second views file for '${def.object}'`, {
        hint: `already in ${first.path}`,
      });
      continue;
    }
    if (!first) seen.set(def.object, { path: src.path, pkg });
    const names = viewNames.get(def.object) ?? new Set<string>();
    viewNames.set(def.object, names);
    for (const [vname, raw] of Object.entries(def.views)) {
      const at: PathSeg[] = ['views', vname];
      if (!isName(vname)) {
        src.diag('SD014', at, `invalid view name '${vname}'`, { key: true });
        continue;
      }
      const where = viewAt.get(`${def.object}.${vname}`);
      if (where !== undefined) {
        src.diag('VW005', at, `view '${vname}' of '${def.object}' is already defined`, {
          key: true,
          hint: `in ${where}; give this view another name`,
        });
        continue;
      }
      viewAt.set(`${def.object}.${vname}`, src.path);
      const type = isPlainObject(raw) ? raw['type'] : undefined;
      viewTypes.set(`${def.object}.${vname}`, String(type));
      if (typeof type !== 'string' || !(VIEW_TYPES as readonly string[]).includes(type)) {
        src.diag(
          'VW007',
          type === undefined ? at : [...at, 'type'],
          `unknown view type '${String(type ?? '')}'`,
          {
            key: type === undefined,
            hint: `types: ${VIEW_TYPES.join(', ')}`,
          },
        );
        continue;
      }
      const schema = VIEW_SCHEMAS[type as ViewType];
      const v = parseWith(
        src,
        schema,
        raw,
        at,
        (rel) => (type === 'print' && PRINT_PARTS[rel.join('.')]) || Object.keys(schema.shape),
      );
      if (!v) continue;
      names.add(vname);
      const view = checkView(
        src,
        at,
        def.object,
        vname,
        v as Record<string, unknown>,
        fields,
        objects,
      );
      const shownTo = (v as { roles?: string[] }).roles;
      if (shownTo) {
        checkRoles(src, at, shownTo, roles);
        // Without them the app shows ones it makes itself, with all fields.
        if (type === 'form' || vname === 'list')
          src.diag('VW004', [...at, 'roles'], `everybody needs the ${type} '${vname}'`, {
            hint: 'name a second view for some; read: [<role>] on a field hides the field',
          });
        if (view) view.roles = [...shownTo];
      }
      if (view) views.push(view);
    }
  }

  const out: ParsedViews = {
    views: views.sort((a, b) => a.object.localeCompare(b.object) || a.name.localeCompare(b.name)),
    unseen: [],
  };
  const app = appFiles[0];
  for (const extra of appFiles.slice(1)) {
    extra.src.diag('VW005', [], 'second app views file', { hint: `already in ${app!.src.path}` });
  }
  if (!app) return out;
  const def = parseWith(app.src, appViewsSchema, app.data, [], () => ['menu', 'hidden', 'pages']);
  if (!def) return out;
  const linked = new Set<string>();
  const keys = namedKeys(def.pages);
  const pages: PageDef[] = [];
  const pageNames = new Set(Object.keys(def.pages ?? {}));
  for (const [pname, raw] of Object.entries(def.pages ?? {})) {
    const at: PathSeg[] = ['pages', pname];
    if (!isName(pname)) {
      app.src.diag('SD014', at, `invalid page name '${pname}'`, { key: true });
      continue;
    }
    const p = parseWith(app.src, pageSchema, raw, at, () => Object.keys(pageSchema.shape));
    if (!p) continue;
    const code = p.type === 'component';
    const columns = code ? 1 : (p.columns ?? 4);
    const ctx: BlockCtx = {
      src: app.src,
      objects,
      viewNames,
      viewTypes,
      pages: pageNames,
      components,
      linked,
      signals,
      keys,
    };
    checkRoles(app.src, at, p.roles, roles);
    checkShape(app.src, at, p);
    const blocks = code
      ? p.component
        ? [componentBlock(ctx, [...at, 'component'], p.component, 1)].filter((b) => b !== undefined)
        : []
      : checkBlocks(ctx, [...at, 'blocks'], p.blocks ?? [], columns, 0);
    const page: PageDef = {
      name: pname,
      type: p.type,
      ...(code ? { full: p.window ? ('window' as const) : ('page' as const) } : {}),
      label: i18n(p.label, pname),
      ...(p.icon ? { icon: p.icon } : {}),
      ...(p.roles ? { roles: [...p.roles] } : {}),
      columns,
      blocks,
    };
    if (p.header) {
      const h: NonNullable<PageDef['header']> = {};
      if (p.header.subtitle !== undefined) h.subtitle = i18n(p.header.subtitle, 'subtitle');
      if (p.header.cover !== undefined) h.cover = p.header.cover;
      if (p.header.band) h.band = true;
      if (p.header.actions)
        h.actions = checkLinks(ctx, [...at, 'header', 'actions'], p.header.actions);
      page.header = h;
    }
    if (p.filters) {
      const filters = Object.entries(p.filters).flatMap(
        ([n, f]) => pageFilter(ctx, [...at, 'filters', n], n, f, blocks) ?? [],
      );
      if (filters.length) page.filters = filters;
    }
    pages.push(page);
  }
  if (def.menu) {
    const seen = new Set<string>();
    out.menu = def.menu.map((g, gi) => {
      checkRoles(app.src, ['menu', gi], g.roles, roles);
      g.items.forEach((item, ii) => {
        if (seen.has(item))
          app.src.diag('VW011', ['menu', gi, 'items', ii], `menu item '${item}' is listed twice`);
        seen.add(item);
        // `<object>/<view>` opens a named view, e.g. a report (faz-10/04).
        const [obj = '', view] = item.split('/');
        const ok = item.startsWith('page:')
          ? pageNames.has(item.slice(5))
          : objects.has(obj) && (view === undefined || !!viewNames.get(obj)?.has(view));
        if (!ok) {
          const views = objects.has(obj) ? [...(viewNames.get(obj) ?? [])] : [];
          app.src.diag('VW006', ['menu', gi, 'items', ii], `unknown menu item '${item}'`, {
            hint:
              view !== undefined && objects.has(obj)
                ? `views of ${obj}: ${views.join(', ') || 'none'}`
                : `use <object>, <object>/<view> or page:<name>; pages: ${[...pageNames].join(', ') || 'none'}`,
          });
        }
      });
      const group: MenuGroup = { items: [...g.items] };
      if (g.group !== undefined) group.label = i18n(g.group, 'group');
      if (g.roles) group.roles = [...g.roles];
      return group;
    });
  }
  def.hidden?.forEach((o, i) => {
    const at: PathSeg[] = ['hidden', i];
    if (!objects.has(o))
      app.src.diag('VW006', at, `unknown object '${o}'`, {
        hint: hintFor(o, objects.keys(), 'objects'),
      });
    else if (def.menu?.some((g) => g.items.includes(o)))
      app.src.diag('VW011', at, `'${o}' is hidden and in the menu`, { hint: 'keep one of them' });
  });
  if (def.hidden?.length) out.hidden = def.hidden;
  for (const p of pages) {
    if (p.name === 'home' || linked.has(p.name)) continue;
    const groups = out.menu?.filter((g) => g.items.includes(`page:${p.name}`)) ?? [];
    if (groups.some((g) => !g.roles || !p.roles || g.roles.some((r) => p.roles!.includes(r))))
      continue;
    out.unseen.push({
      file: app.src.path,
      ...app.src.at(['pages', p.name], { key: true }),
      code: 'VW017',
      message: groups.length
        ? `nobody sees page '${p.name}': it is for ${p.roles!.join(', ')}, its menu group for ${groups[0]!.roles!.join(', ')}`
        : `page '${p.name}' is in no menu group and no page links to it`,
    });
  }
  if (def.pages) out.pages = pages.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

/** A page has blocks, or is one component (D-418). */
function checkShape(src: SourceFile, at: PathSeg[], p: z.infer<typeof pageSchema>): void {
  const code = p.type === 'component';
  if (code && !p.component)
    src.diag('VW026', [...at, 'type'], 'a page of type component names no component', {
      hint: 'component: { name: <name> }; specdesk scaffold component <app> <name> --page writes one',
    });
  if (!code && !p.blocks)
    src.diag('VW026', [...at, 'type'], `a page of type ${p.type} has no blocks`, {
      hint: p.component ? 'type: component' : 'blocks: [..]',
    });
  for (const key of code
    ? (['blocks', 'columns', 'header'] as const)
    : (['component', 'window'] as const))
    if (p[key] !== undefined)
      src.diag('VW026', [...at, key], `a page of type ${p.type} has no ${key}`, {
        key: true,
        hint: code ? 'the component draws the whole page' : 'only a page of type component has it',
      });
}

/** Of a view, a page or a menu group. */
function checkRoles(
  src: SourceFile,
  at: PathSeg[],
  list: readonly string[] | undefined,
  roles: readonly string[] | undefined,
): void {
  list?.forEach((r, i) => {
    if (roles && !roles.includes(r))
      src.diag('SD036', [...at, 'roles', i], `role '${r}' is not declared in app.yaml`, {
        hint: hintFor(r, roles, 'roles'),
      });
  });
}

/** `key` beside `signal`, wherever it stands in the pages as written. */
function namedKeys(raw: unknown, out = new Map<string, Set<string>>()): Map<string, Set<string>> {
  if (Array.isArray(raw)) for (const x of raw) namedKeys(x, out);
  else if (isPlainObject(raw)) {
    const { signal, key } = raw;
    if (typeof signal === 'string' && typeof key === 'string')
      out.set(signal, (out.get(signal) ?? new Set()).add(key));
    for (const x of Object.values(raw)) namedKeys(x, out);
  }
  return out;
}
