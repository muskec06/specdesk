// SPDX-License-Identifier: AGPL-3.0-or-later
import { can, type SpecModel } from '@specdesk/spec';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { PlatformError } from '../platform/service.js';
import { checkLimits, demand } from './permissions.js';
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
};

export interface SavedFilterInput {
  object: string;
  name: string;
  query: string;
  shared?: boolean;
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
    const def = model.objects.find((o) => o.name === name);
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
  const clean = (ctx: Ctx, object: string, input: Partial<SavedFilterInput>) => {
    const def = objectOf(ctx, object);
    const out: { name?: string; query?: string; shared?: boolean } = {};
    if (input.name !== undefined) {
      const name = String(input.name).trim();
      if (!name || name.length > NAME_MAX)
        throw new PlatformError('filter.name', 'PL008', `name must be 1–${NAME_MAX} characters`);
      out.name = name;
    }
    if (input.query !== undefined) {
      const p = new URLSearchParams(String(input.query));
      p.delete('offset');
      const q = parseQuery(def, p);
      if (Array.isArray(q)) {
        const i = q[0]!;
        throw new PlatformError('filter.query', 'PL008', `${i.target} ${i.code} ${i.message}`);
      }
      out.query = p.toString();
    }
    if (input.shared !== undefined) {
      if (typeof input.shared !== 'boolean')
        throw new PlatformError('filter.shared', 'PL008', 'shared must be true or false');
      if (input.shared && !can(def, ctx.roles, 'create'))
        throw new PlatformError(
          'filter.shared',
          'PL007',
          `sharing needs a role that may create ${def.name}`,
        );
      out.shared = input.shared;
    }
    return out;
  };
  const row = (r: Omit<SavedFilter, 'mine'> & { user_id: string }, me: string): SavedFilter => ({
    id: r.id,
    object: r.object,
    name: r.name,
    query: r.query,
    shared: r.shared,
    mine: r.user_id === me,
  });
  const dup = (e: unknown, name: string): never => {
    if ((e as { code?: string }).code === '23505')
      throw new PlatformError('filter.name', 'PL002', `a filter named '${name}' exists`);
    throw e;
  };
  type Row = Omit<SavedFilter, 'mine'> & { user_id: string };
  const own = async (ctx: Ctx, id: string): Promise<Row> => {
    const me = userOf(ctx);
    const [r] = /^[0-9a-f-]{36}$/i.test(id)
      ? await db.query<Row>(sql`SELECT id, object, name, query, shared, user_id
          FROM sd_core.saved_filters
          WHERE id = ${id} AND tenant_id = ${ctx.tenantId} AND app = ${app} AND user_id = ${me}`)
      : [];
    if (!r) throw new PlatformError('filter', 'PL006', `saved filter ${id} not found`);
    return r;
  };

  return {
    /** The caller's filters and the shared ones of the object, by name. */
    async list(ctx: Ctx, object: string): Promise<SavedFilter[]> {
      objectOf(ctx, object);
      const me = userOf(ctx);
      const rows = await db.query<Row>(sql`SELECT id, object, name, query, shared, user_id
        FROM sd_core.saved_filters
        WHERE tenant_id = ${ctx.tenantId} AND app = ${app} AND object = ${object}
          AND (user_id = ${me} OR shared)
        ORDER BY lower(name), id`);
      return rows.map((r) => row(r, me));
    },

    async create(ctx: Ctx, input: SavedFilterInput): Promise<SavedFilter> {
      const me = userOf(ctx);
      const v = clean(ctx, String(input.object), {
        name: input.name ?? '',
        query: input.query ?? '',
        shared: input.shared ?? false,
      });
      const id = uuidv7();
      await db
        .query(
          sql`INSERT INTO sd_core.saved_filters
          (id, tenant_id, user_id, app, object, name, query, shared)
          VALUES (${id}, ${ctx.tenantId}, ${me}, ${app}, ${input.object}, ${v.name!},
            ${v.query!}, ${v.shared!})`,
        )
        .catch((e: unknown) => dup(e, v.name!));
      return {
        id,
        object: input.object,
        name: v.name!,
        query: v.query!,
        shared: v.shared!,
        mine: true,
      };
    },

    /** Changes the caller's own filter. */
    async update(
      ctx: Ctx,
      id: string,
      patch: Partial<Omit<SavedFilterInput, 'object'>>,
    ): Promise<SavedFilter> {
      const cur = await own(ctx, id);
      const v = { ...cur, ...clean(ctx, cur.object, patch) };
      await db
        .query(
          sql`UPDATE sd_core.saved_filters
          SET name = ${v.name}, query = ${v.query}, shared = ${v.shared}, updated_at = now()
          WHERE id = ${id}`,
        )
        .catch((e: unknown) => dup(e, v.name));
      return row(v, cur.user_id);
    },

    /** Deletes the caller's own filter. */
    async remove(ctx: Ctx, id: string): Promise<void> {
      await own(ctx, id);
      await db.query(sql`DELETE FROM sd_core.saved_filters WHERE id = ${id}`);
    },
  };
}

export type SavedFilters = ReturnType<typeof createSavedFilters>;
