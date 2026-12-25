// SPDX-License-Identifier: AGPL-3.0-or-later
/** Record access checks shared by comments and assignments (faz-15). */
import { access, hiddenFields, type ObjectDef, type SpecModel } from '@specdesk/spec';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { publishLive, rowOf } from '../live/live.js';
import { DataError } from './errors.js';
import { covers } from './linked.js';
import { withinLimits } from './permissions.js';
import { createRecordService, type Ctx } from './records.js';
import { isUuid } from './uuid.js';

/** The record as `ctx` sees it; DA003 when it does not exist or `ctx` may not read it. */
export async function readableRecord(
  tx: Db,
  model: SpecModel,
  ctx: Ctx,
  def: ObjectDef,
  id: string,
): Promise<Record<string, unknown>> {
  if (!isUuid(id)) throw new DataError(def.name, 'DA003', `record ${id} not found`);
  const doc = await createRecordService(tx, model).get(ctx, def.name, id);
  if (!doc) throw new DataError(def.name, 'DA003', `record ${id} not found`);
  return doc;
}

/** Whether `ctx` may update this record: the role grants update on it. */
export async function mayUpdate(
  tx: Db,
  def: ObjectDef,
  ctx: Ctx,
  doc: Record<string, unknown>,
): Promise<boolean> {
  if (!withinLimits(ctx, def.name, 'update')) return false;
  return covers(tx, def, access(def, ctx.roles, 'update'), doc, { userId: ctx.userId });
}

/**
 * The active member of the tenant with this email (case ignored) or id who may read the
 * record; undefined otherwise.
 */
export async function memberWhoCanRead(
  tx: Db,
  model: SpecModel,
  ctx: Ctx,
  def: ObjectDef,
  id: string,
  who: { email: string } | { id: string },
): Promise<{ id: string; email: string } | undefined> {
  const m = await memberView(tx, model, ctx, def, id, who);
  return m && { id: m.id, email: m.email };
}

/** An active member who may read the record, and the record as they see it. */
export async function memberView(
  tx: Db,
  model: SpecModel,
  ctx: Ctx,
  def: ObjectDef,
  id: string,
  who: { email: string } | { id: string },
): Promise<{ id: string; email: string; doc: Record<string, unknown> } | undefined> {
  if ('id' in who && !isUuid(who.id)) return undefined;
  const [u] = await tx.query<{ id: string; email: string; roles: string[] }>(sql`
    SELECT u.id, u.email, m.roles FROM sd_core.users u
    JOIN sd_core.memberships m ON m.user_id = u.id AND m.tenant_id = ${ctx.tenantId}
      AND m.active
    WHERE u.active AND ${'id' in who ? sql`u.id = ${who.id}` : sql`lower(u.email) = ${who.email.toLowerCase()}`}`);
  if (!u) return undefined;
  const doc = await readableRecord(
    tx,
    model,
    { tenantId: ctx.tenantId, userId: u.id, roles: u.roles },
    def,
    id,
  ).catch(() => undefined);
  return doc && { id: u.id, email: u.email, doc };
}

/** A record's title for notices: its title field, else its record name, else the id. */
export function recordTitle(def: ObjectDef, doc: Record<string, unknown>, id: string): string {
  return String((def.title_field && doc[def.title_field]) || doc['record_name'] || id);
}

/** The display name of a user (full name, else email). */
export async function userName(tx: Db, userId: string | undefined): Promise<string | undefined> {
  if (!userId) return undefined;
  const [r] = await tx.query<{ name: string }>(
    sql`SELECT coalesce(full_name, email) AS name FROM sd_core.users WHERE id = ${userId}`,
  );
  return r?.name;
}

/** Announces a comment or assignment change of a record to live clients (faz-15/04a). */
export async function announce(
  tx: Db,
  model: SpecModel,
  ctx: Ctx,
  def: ObjectDef,
  doc: Record<string, unknown>,
  id: string,
  kind: 'comment' | 'assignment',
  action: string,
): Promise<void> {
  // `where` rules of other readers may name fields this caller cannot read.
  const full = hiddenFields(def, ctx.roles).length
    ? await readableRecord(tx, model, { tenantId: ctx.tenantId }, def, id)
    : doc;
  await publishLive(tx, {
    tenant: ctx.tenantId,
    app: model.app.name,
    object: def.name,
    id,
    kind,
    action,
    by: ctx.userId ?? null,
    ...(await rowOf(tx, def, [full])),
  });
}
