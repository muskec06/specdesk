// SPDX-License-Identifier: AGPL-3.0-or-later
/** Runs the function of a route of the app (D-420): one transaction, the rights of who asks. */
import { localDate, type RouteDef, type SpecModel } from '@specdesk/spec';
import { createRecordService, type Ctx, type RecordService } from '../data/records.js';
import { DataError } from '../data/errors.js';
import { ValidationError, type FieldIssue } from '../data/validate.js';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import { createHookCalls } from '../hooks/calls.js';
import { dayTools } from '../hooks/days.js';
import { hookRecords, ONLY_READS } from '../hooks/records.js';
import {
  HookError,
  HookFailure,
  type DayTools,
  type HookRecords,
  type Untyped,
} from '../hooks/types.js';
import { createNotifier, membersWithRole, type Notifier } from '../notify/notify.js';
import { inLang, saidTitle } from '../notify/title.js';
import { readGives, readTakes } from './values.js';

/** What the function of a route gets; `RouteContext<Objects>` knows the fields, as `HookContext` does. */
export interface RouteContext<M = Untyped> extends DayTools {
  tenantId: string;
  userId?: string;
  roles: string[];
  now: Date;
  /** The date at `now` in the app's time zone (YYYY-MM-DD). */
  today: string;
  route: string;
  /**
   * In the transaction of the route, with the rights of who asks: what they may not see is not
   * there, what they may not write is refused. Fields, states and locks are kept as in a form.
   */
  records: HookRecords<M>;
  /** The same with full access, as hooks have: what comes of it is for the function to answer for. */
  fullAccess: HookRecords<M>;
  /**
   * Stops the route and takes back what it wrote: 422 `<route>.<field> <code> <message>`.
   * `field`: one it takes, or null. `message`: a text, or one for each language (`{ en, tr }`).
   */
  fail(field: string | null, code: string, message: string | Record<string, string>): never;
  /** Notifies a user or every member with a role; never who asks. Not in a `get`. */
  notify(
    to: { user: string } | { role: string },
    title: string | Record<string, string>,
    record?: { object: keyof M & string; id: string },
  ): Promise<void>;
}

/** What it takes is checked; what it gives is held against app.yaml. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type RouteFn = (ctx: RouteContext<any>, takes: any) => unknown;
/** Route name → its function. */
export type Routes = Map<string, RouteFn>;

/** A mistake of the function: the log says which, who asks only that the route failed. */
export class RouteFault extends Error {
  constructor(
    readonly route: string,
    cause: unknown,
  ) {
    const first = (cause instanceof Error ? cause.message : String(cause)).split('\n')[0];
    super(`route ${route} failed: ${first}`, { cause });
    this.name = 'RouteFault';
  }
}

export interface RunRoute {
  db: Db;
  model: SpecModel;
  route: RouteDef;
  fn: RouteFn;
  /** Who asks; `roles` are theirs. */
  ctx: Ctx & { roles: string[] };
  /** The values as they came. */
  raw: Record<string, unknown>;
  records?: (tx: Db) => RecordService;
  notifier?: Notifier;
  clock?: () => Date;
}

/** Links it takes to what is not there, or not for who asks. */
async function missing(
  tx: Db,
  records: RecordService,
  route: RouteDef,
  ctx: Ctx,
  takes: Record<string, unknown>,
): Promise<FieldIssue[]> {
  const out: FieldIssue[] = [];
  for (const f of route.takes) {
    const id = takes[f.name];
    if (f.type !== 'link' || typeof id !== 'string') continue;
    const there =
      f.to === 'user'
        ? (
            await tx.query(sql`SELECT 1 AS x FROM sd_core.memberships
              WHERE tenant_id = ${ctx.tenantId} AND user_id = ${id}`)
          ).length > 0
        : await records.get(ctx, f.to!, id).catch((e: unknown) => {
            if (e instanceof DataError) return undefined;
            throw e;
          });
    if (!there)
      out.push({
        target: `${route.name}.${f.name}`,
        code: 'DV010',
        message: `${f.to} ${id} not found`,
      });
  }
  return out;
}

export async function runRoute(o: RunRoute): Promise<unknown> {
  const { route, model, ctx } = o;
  const now = (o.clock ?? (() => new Date()))();
  const zone = model.app.timezone;
  const notifier = o.notifier ?? createNotifier();
  const first = model.app.languages?.[0];
  const reads = route.method === 'get';
  const takes = readTakes(route, o.raw, { now, zone });
  return o.db.transaction(async (tx) => {
    // `get` is asked by links, by agents that may only read, and again after a lost answer.
    if (reads) await tx.exec('SET TRANSACTION READ ONLY');
    const service =
      o.records?.(tx) ??
      createRecordService(tx, model, { notifier, ...(o.clock ? { clock: o.clock } : {}) });
    const issues = await missing(tx, service, route, ctx, takes);
    if (issues.length) throw new ValidationError(issues);
    const calls = createHookCalls();
    const sys: Ctx = {
      tenantId: ctx.tenantId,
      ...(ctx.userId === undefined ? {} : { userId: ctx.userId }),
      ...(ctx.lang === undefined ? {} : { lang: ctx.lang }),
    };
    const rctx: RouteContext = {
      tenantId: ctx.tenantId,
      ...(ctx.userId === undefined ? {} : { userId: ctx.userId }),
      roles: [...ctx.roles],
      now,
      today: localDate(now, zone),
      ...dayTools,
      route: route.name,
      records: hookRecords(service, ctx, calls, undefined, {
        at: 'ctx.records',
        caller: true,
        reads,
      }),
      fullAccess: hookRecords(service, sys, calls, undefined, { at: 'ctx.fullAccess', reads }),
      fail: (field, code, message) => {
        const text =
          typeof message === 'string'
            ? message
            : (message[ctx.lang ?? ''] ?? inLang(message, first ?? 'en'));
        throw new HookFailure(field === null ? route.name : `${route.name}.${field}`, code, text);
      },
      notify: (to, title, record) =>
        calls.call('ctx.notify', async () => {
          if (reads) throw new Error(`ctx.notify: ${ONLY_READS}`);
          const userIds =
            'role' in to ? await membersWithRole(tx, ctx.tenantId, to.role) : [to.user];
          await notifier.notify(
            tx,
            {
              tenantId: ctx.tenantId,
              userIds,
              app: model.app.name,
              object: record?.object ?? '_route',
              ...saidTitle(title, first),
              ...(record ? { recordId: record.id, link: `/${record.object}/${record.id}` } : {}),
            },
            ctx.userId,
          );
        }),
    };
    try {
      let given: unknown;
      await calls.run(async () => {
        given = await o.fn(rctx, takes);
      });
      return readGives(route, given);
    } catch (e) {
      if (
        e instanceof HookFailure ||
        e instanceof HookError ||
        e instanceof ValidationError ||
        e instanceof DataError
      )
        throw e;
      throw new RouteFault(route.name, e);
    } finally {
      calls.close();
    }
  });
}
