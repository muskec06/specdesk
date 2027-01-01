// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  can,
  filterTerms,
  hiddenColumns,
  hiddenFields,
  modelFor,
  nearOrFar,
  tooFar,
  type ObjectDef,
  type SpecModel,
} from '@specdesk/spec';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { PlatformError } from '../platform/service.js';
import { checkLimits, demand, withinLimits } from './permissions.js';
import { fitQuery } from './fit-query.js';
import { parseQuery } from './query.js';
import type { Ctx } from './records.js';
import { uuidv7 } from './uuid.js';

export type SavedFilter = {
  id: string;
  object: string;
  name: string;
  /** List query text without paging, e.g. `status=draft&sort=-order_date`. */
  query: string;
  shared: boolean;
  /** Saved by the caller (only those can be changed or deleted). */
  mine: boolean;
  /** A view (faz-16/03a): its columns in order; absent = the spec view's columns. */
  columns?: ViewColumn[];
  density?: Density;
  /** The caller's default for the object's list. */
  default: boolean;
  /** Columns the spec no longer has, left out of `columns`. */
  dropped?: string[];
  /** The query to ask when the spec no longer has all that `query` names; `gone` says what that is. */
  fits?: string;
  /** Conditions the spec no longer has (`state=open`): the list shows more without them. */
  gone?: string[];
};

export interface ViewColumn {
  field: string;
  /** Pixels; absent = automatic. */
  width?: number;
}

export const DENSITIES = ['comfortable', 'compact'] as const;
export type Density = (typeof DENSITIES)[number];

export interface SavedFilterInput {
  object: string;
  name: string;
  query: string;
  shared?: boolean;
  /** A name stands for `{ field }`; null clears them (back to the spec view's columns). */
  columns?: (ViewColumn | string)[] | null;
  density?: Density | null;
}

/** System columns a list may show besides the object's own fields. */
const SYSTEM_COLUMNS = new Set([
  'record_name',
  'created_at',
  'updated_at',
  'created_by',
  'updated_by',
]);
const COLUMNS_MAX = 30;
const WIDTH = { min: 40, max: 800 } as const;

/** Whether a list can show the column. */
function isColumn(objects: readonly ObjectDef[], def: ObjectDef, name: string): boolean {
  if (SYSTEM_COLUMNS.has(name)) return true;
  // Also one over links (`session.course.name`, D-285), when they may read all of it.
  const type = tooFar(name) ? undefined : nearOrFar(objects, def, name)?.type;
  return type !== undefined && type !== 'table' && (type !== 'attachment' || !name.includes('.'));
}

const NAME_MAX = 80;

/**
 * Saved list filters of users (D-053): per tenant, user and object; shared ones are read
 * by every member who may read the object. Sharing needs a role that may create the
 * object (D-056). Expects ensurePlatformSchema to have run.
 */
export function createSavedFilters(db: Db, model: SpecModel) {
  const app = model.app.name;
  const objectOf = (ctx: Ctx, name: string) => {
    const def = modelFor(model, ctx.roles).objects.find((o) => o.name === name);
    if (!def)
      throw new PlatformError('filter.object', 'PL008', `object '${name}' is not in the spec`);
    checkLimits(ctx, def.name, 'read');
    demand(def, ctx.roles, 'read');
    return def;
  };
  const userOf = (ctx: Ctx): string => {
    if (!ctx.userId) throw new PlatformError('filter', 'PL008', 'saved filters need a user');
    return ctx.userId;
  };
  const seen = (ctx: Ctx) => modelFor(model, ctx.roles).objects;
  const clean = (ctx: Ctx, object: string, input: Partial<SavedFilterInput>) => {
    const def = objectOf(ctx, object);
    const out: {
      name?: string;
      query?: string;
      shared?: boolean;
      columns?: ViewColumn[] | null;
      density?: Density | null;
    } = {};
    if (input.columns !== undefined) out.columns = cleanColumns(seen(ctx), def, input.columns);
    if (input.density !== undefined) {
      if (input.density !== null && !(DENSITIES as readonly unknown[]).includes(input.density))
        throw new PlatformError(
          'filter.density',
          'PL008',
          `density must be ${DENSITIES.join(' or ')}`,
        );
      out.density = input.density;
    }
    if (input.name !== undefined) {
      const name = String(input.name).trim();
      if (!name || name.length > NAME_MAX)
        throw new PlatformError('filter.name', 'PL008', `name must be 1–${NAME_MAX} characters`);
      out.name = name;
    }
    if (input.query !== undefined) {
      if (typeof input.query !== 'string')
        throw new PlatformError('filter.query', 'PL008', 'query must be a text like status=open');
      const p = new URLSearchParams(input.query);
      p.delete('offset');
      const q = parseQuery(def, p, ctx, seen(ctx));
      if (Array.isArray(q)) {
        const i = q[0]!;
        throw new PlatformError('filter.query', 'PL008', `${i.target} ${i.code} ${i.message}`);
      }
      out.query = p.toString();
    }
    if (input.shared !== undefined) {
      if (typeof input.shared !== 'boolean')
        throw new PlatformError('filter.shared', 'PL008', 'shared must be true or false');
      if (input.shared && !(can(def, ctx.roles, 'create') && withinLimits(ctx, def.name, 'create')))
        throw new PlatformError(
          'filter.shared',
          'PL007',
          `sharing needs a role that may create ${def.name}`,
        );
      out.shared = input.shared;
    }
    return out;
  };
  type Row = {
    id: string;
    object: string;
    name: string;
    query: string;
    shared: boolean;
    user_id: string;
    columns: ViewColumn[] | null;
    density: Density | null;
    is_default?: boolean;
  };
  const row = (r: Row, me: string, ctx: Ctx): SavedFilter => {
    const out: SavedFilter = {
      id: r.id,
      object: r.object,
      name: r.name,
      query: r.query,
      shared: r.shared,
      mine: r.user_id === me,
      default: r.is_default === true,
    };
    const def = seen(ctx).find((o) => o.name === r.object);
    if (r.columns && def) {
      // A spec change may drop a column: the view keeps the rest and says what went.
      const kept = r.columns.filter((c) => isColumn(seen(ctx), def, c.field));
      // One the caller may not read is left out without a word.
      const all = model.objects.find((o) => o.name === r.object)!;
      const dropped = r.columns
        .filter((c) => !isColumn(seen(ctx), def, c.field) && !isColumn(model.objects, all, c.field))
        .map((c) => c.field);
      if (kept.length) out.columns = kept;
      if (dropped.length) out.dropped = dropped;
    }
    if (r.density) out.density = r.density;
    const fitted = fitQuery(model, r.object, r.query, ctx);
    if (fitted.query !== r.query) {
      out.fits = fitted.query;
      if (fitted.gone.length) out.gone = fitted.gone;
    }
    return out;
  };
  const dup = (e: unknown, name: string): never => {
    if ((e as { code?: string }).code === '23505')
      throw new PlatformError('filter.name', 'PL002', `a filter named '${name}' exists`);
    throw e;
  };
  const COLS = sql`f.id, f.object, f.name, f.query, f.shared, f.user_id, f.columns, f.density`;
  const isDefault = (me: string) => sql`EXISTS (SELECT 1 FROM sd_core.list_defaults d
    WHERE d.filter_id = f.id AND d.user_id = ${me}) AS is_default`;
  /** A filter the caller may see: their own or a shared one of the tenant. */
  const visible = async (ctx: Ctx, id: string, mineOnly: boolean): Promise<Row> => {
    const me = userOf(ctx);
    const [r] = /^[0-9a-f-]{36}$/i.test(id)
      ? await db.query<Row>(sql`SELECT ${COLS}, ${isDefault(me)} FROM sd_core.saved_filters f
          WHERE f.id = ${id} AND f.tenant_id = ${ctx.tenantId} AND f.app = ${app}
            AND (f.user_id = ${me}${mineOnly ? sql`` : sql` OR f.shared`})`)
      : [];
    if (!r) throw new PlatformError('filter', 'PL006', `saved filter ${id} not found`);
    return r;
  };
  const json = (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v));

  return {
    /** The caller's filters and the shared ones of the object, by name. */
    async list(ctx: Ctx, object: string): Promise<SavedFilter[]> {
      objectOf(ctx, object);
      const me = userOf(ctx);
      const rows = await db.query<Row>(sql`SELECT ${COLS}, ${isDefault(me)}
        FROM sd_core.saved_filters f
        WHERE f.tenant_id = ${ctx.tenantId} AND f.app = ${app} AND f.object = ${object}
          AND (f.user_id = ${me} OR f.shared)
        ORDER BY lower(f.name), f.id`);
      // A shared filter on a field the caller cannot read would only fail (D-196).
      const def = model.objects.find((o) => o.name === object)!;
      const hidden = new Set([
        ...hiddenFields(def, ctx.roles),
        ...[...hiddenColumns(def, ctx.roles)].flatMap(([t, all]) =>
          [...all].map((c) => `${t}.${c}`),
        ),
      ]);
      const works = (r: Row) =>
        !filterTerms(r.query).some((t) =>
          t.key === undefined
            ? false
            : t.field === 'sort'
              ? t.value.split(',').some((k) => hidden.has(k.replace(/^-/, '')))
              : hidden.has(t.field),
        );
      return rows.filter(works).map((r) => row(r, me, ctx));
    },

    async create(ctx: Ctx, input: SavedFilterInput): Promise<SavedFilter> {
      const me = userOf(ctx);
      const v = clean(ctx, String(input.object), {
        name: input.name ?? '',
        query: input.query ?? '',
        shared: input.shared ?? false,
        columns: input.columns ?? null,
        density: input.density ?? null,
      });
      const id = uuidv7();
      await db
        .query(
          sql`INSERT INTO sd_core.saved_filters
          (id, tenant_id, user_id, app, object, name, query, shared, columns, density)
          VALUES (${id}, ${ctx.tenantId}, ${me}, ${app}, ${input.object}, ${v.name!},
            ${v.query!}, ${v.shared!}, ${json(v.columns)}::jsonb, ${v.density ?? null})`,
        )
        .catch((e: unknown) => dup(e, v.name!));
      return row(
        {
          id,
          object: input.object,
          name: v.name!,
          query: v.query!,
          shared: v.shared!,
          user_id: me,
          columns: v.columns ?? null,
          density: v.density ?? null,
        },
        me,
        ctx,
      );
    },

    /** Changes the caller's own filter. */
    async update(
      ctx: Ctx,
      id: string,
      patch: Partial<Omit<SavedFilterInput, 'object'>>,
    ): Promise<SavedFilter> {
      const cur = await visible(ctx, id, true);
      const v = { ...cur, ...clean(ctx, cur.object, patch) };
      await db
        .query(
          sql`UPDATE sd_core.saved_filters
          SET name = ${v.name}, query = ${v.query}, shared = ${v.shared},
            columns = ${json(v.columns)}::jsonb, density = ${v.density ?? null}, updated_at = now()
          WHERE id = ${id}`,
        )
        .catch((e: unknown) => dup(e, v.name));
      return row(
        { ...v, columns: v.columns ?? null, density: v.density ?? null },
        cur.user_id,
        ctx,
      );
    },

    /** Deletes the caller's own filter. */
    async remove(ctx: Ctx, id: string): Promise<void> {
      await visible(ctx, id, true);
      await db.query(sql`DELETE FROM sd_core.saved_filters WHERE id = ${id}`);
    },

    /** Makes a filter (own or shared) the caller's default for its object's list. */
    async setDefault(ctx: Ctx, id: string): Promise<SavedFilter> {
      const me = userOf(ctx);
      const r = await visible(ctx, id, false);
      objectOf(ctx, r.object);
      await db.query(sql`INSERT INTO sd_core.list_defaults (tenant_id, user_id, app, object, filter_id)
        VALUES (${ctx.tenantId}, ${me}, ${app}, ${r.object}, ${id})
        ON CONFLICT (tenant_id, user_id, app, object) DO UPDATE SET filter_id = EXCLUDED.filter_id`);
      return row({ ...r, is_default: true }, me, ctx);
    },

    /** Back to the spec view for the caller (no default). */
    async clearDefault(ctx: Ctx, object: string): Promise<void> {
      objectOf(ctx, object);
      const me = userOf(ctx);
      await db.query(sql`DELETE FROM sd_core.list_defaults
        WHERE tenant_id = ${ctx.tenantId} AND user_id = ${me} AND app = ${app} AND object = ${object}`);
    },
  };
}

/** Columns as given: known list columns, no repeats, widths in range. */
function cleanColumns(
  objects: readonly ObjectDef[],
  def: ObjectDef,
  cols: unknown,
): ViewColumn[] | null {
  if (cols === null) return null;
  const bad = (m: string): never => {
    throw new PlatformError('filter.columns', 'PL008', m);
  };
  if (!Array.isArray(cols) || !cols.length || cols.length > COLUMNS_MAX)
    bad(`columns must be a list of 1–${COLUMNS_MAX} columns`);
  const out: ViewColumn[] = [];
  for (const c of cols as unknown[]) {
    const col = typeof c === 'string' ? { field: c } : (c as Partial<ViewColumn> | null);
    const field = col?.field;
    if (typeof field !== 'string' || !isColumn(objects, def, field))
      bad(`'${String(field)}' is not a column of ${def.name}`);
    if (out.some((x) => x.field === field)) bad(`column '${String(field)}' is listed twice`);
    const width = col?.width;
    if (
      width !== undefined &&
      !(Number.isInteger(width) && width >= WIDTH.min && width <= WIDTH.max)
    )
      bad(`width of '${String(field)}' must be ${WIDTH.min}–${WIDTH.max}`);
    out.push(width === undefined ? { field: field! } : { field: field!, width: width! });
  }
  return out;
}

export type SavedFilters = ReturnType<typeof createSavedFilters>;
