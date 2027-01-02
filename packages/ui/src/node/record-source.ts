// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  createOrganisations,
  createInbox,
  createPlatform,
  createRecordService,
  createRepeats,
  createSavedFilters,
  createComments,
  createAssignments,
  createTimeline,
  createProposals,
  createStandIns,
  createOpenWatches,
  createSignalSilence,
  lastHistoryCheck,
  myApprovals,
  myWork,
  parseAggregate,
  parseQuery,
  runReport,
  runRoute,
  searchApp,
  type QueryIssue,
  type SearchGroup,
  type Ctx,
  type ListQuery,
  type Routes,
  type Db,
} from '@specdesk/core';
import { QueryError, toHttp } from '@specdesk/server';
import { modelFor, type SpecModel } from '@specdesk/spec';
import { SourceError, type DataSource, type DocLike } from '../model/source.js';

/**
 * DataSource over the record service, without HTTP (tests, `specdesk render`).
 * Errors come out exactly as the API would send them. `now`: the clock of `$now` in filters.
 */
export function createRecordSource(
  db: Db,
  model: SpecModel,
  ctx: Ctx,
  now?: Date,
  /** The functions of hooks/_routes.ts, where there are any (D-421). */
  routes?: Routes,
): DataSource {
  const who = () => ({ userId: ctx.userId, now });
  const records = createRecordService(db, model);
  const platform = createPlatform(db);
  const saved = createSavedFilters(db, model);
  const notes = createComments(db, model);
  const tasks = createAssignments(db, model);
  const rhythms = createRepeats(db, model, () => now ?? new Date());
  const events = createTimeline(db, model);
  const ideas = createProposals(db, model, {
    records: (tx) => createRecordService(tx, model),
    comments: (tx) => createComments(tx, model),
  });
  const def = (object: string) => {
    const d = model.objects.find((o) => o.name === object);
    if (!d)
      throw new SourceError(404, [
        { target: object, code: 'AP003', message: `object '${object}' is not in the spec` },
      ]);
    return d;
  };
  async function wrap<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof SourceError) throw e;
      const { status, errors } = toHttp(e);
      if (status >= 500) throw e;
      throw new SourceError(status, errors);
    }
  }

  const inbox = createInbox(db);
  const away = createStandIns(db, model);
  const watched = createOpenWatches(db, model);
  const quiet = createSignalSilence(db, model);
  const page = (object: string, query: string, more: Pick<ListQuery, 'deleted' | 'tree'> = {}) =>
    wrap(async () => {
      const q = parseQuery(
        def(object),
        new URLSearchParams(query.replace(/^\?/, '')),
        who(),
        modelFor(model, ctx.roles).objects,
      );
      if (Array.isArray(q)) throw new QueryError(q);
      const r = await records.list(ctx, object, { ...q, ...more });
      return {
        rows: r.rows as DocLike[],
        total: r.total,
        limit: q.limit ?? 50,
        offset: q.offset ?? 0,
        ...(r.children ? { children: r.children } : {}),
        ...(r.loops?.length ? { loops: r.loops } : {}),
        ...(r.groups ? { groups: r.groups } : {}),
        ...(r.totals ? { totals: r.totals } : {}),
        ...(r.totals_problem ? { totals_problem: r.totals_problem } : {}),
      };
    });
  return {
    historyCheck: () =>
      wrap(async () => (await lastHistoryCheck(db, ctx.tenantId, model.app.name)) ?? null),
    organisation: () => wrap(() => createOrganisations(db).get(ctx.tenantId)),
    route: ({ name }, raw) =>
      wrap(async () => {
        const route = model.app.routes?.find((r) => r.name === name);
        const fn = routes?.get(name);
        if (!route || !fn) throw new Error(`route ${name} has no function here`);
        return runRoute({
          db,
          model,
          route,
          fn,
          ctx: { ...ctx, roles: ctx.roles ?? [] },
          // As an address has them: what fits there fits here.
          raw:
            route.method === 'post'
              ? raw
              : Object.fromEntries(
                  Object.entries(raw)
                    .filter(([, v]) => v !== undefined && v !== null)
                    .map(([k, v]) => [k, String(v)]),
                ),
          ...(now ? { clock: () => now } : {}),
        });
      }),
    list: (object, query = '') => page(object, query),
    deleted: (object, query = '') => page(object, query, { deleted: true }),
    tree: (object, field, query, under) =>
      page(object, query, { tree: { field, ...(under ? { under } : {}) } }),
    repeats: (object) => wrap(() => rhythms.list(ctx, object)),
    repeat: (object, id) => wrap(() => rhythms.get(ctx, object, id)),
    setRepeat: (object, id, input) => wrap(() => rhythms.set(ctx, object, id, input)),
    endRepeat: (object, id) => wrap(() => rhythms.remove(ctx, object, id)),
    restore: (object, id) => wrap(async () => (await records.restore(ctx, object, id)) as DocLike),
    get: (object, id) =>
      wrap(async () => (await records.get(ctx, object, id)) as DocLike | undefined),
    insert: (object, input, key) =>
      wrap(
        async () =>
          (await records.insert(ctx, object, input, key === undefined ? {} : { key })) as DocLike,
      ),
    update: (object, id, patch) =>
      wrap(async () => (await records.update(ctx, object, id, patch)) as DocLike),
    remove: (object, id, version) => wrap(() => records.remove(ctx, object, id, version)),
    transitions: (object, id) => wrap(() => records.transitions(ctx, object, id)),
    transition: (object, id, name, version, behalf) =>
      wrap(
        async () =>
          (await records.transition(ctx, object, id, name, version, {
            ...(behalf ? { for: behalf } : {}),
          })) as DocLike,
      ),
    standIn: () => wrap(() => away.get(ctx)),
    setStandIn: (input) => wrap(() => away.set(ctx, input)),
    endStandIn: () => wrap(() => away.end(ctx)),
    amend: (object, id, version) =>
      wrap(async () => (await records.amend(ctx, object, id, version)) as DocLike),
    history: (object, id) => wrap(() => records.history(ctx, object, id)),
    comments: (object, id) => wrap(() => notes.list(ctx, object, id)),
    addComment: (object, id, body) => wrap(() => notes.add(ctx, object, id, body)),
    editComment: (object, id, comment, body) =>
      wrap(() => notes.edit(ctx, object, id, comment, body)),
    deleteComment: (object, id, comment) => wrap(() => notes.remove(ctx, object, id, comment)),
    assignments: (object, id) => wrap(() => tasks.list(ctx, object, id)),
    assign: (object, id, input) => wrap(() => tasks.assign(ctx, object, id, input)),
    updateAssignment: (object, id, a, patch) => wrap(() => tasks.update(ctx, object, id, a, patch)),
    removeAssignment: (object, id, a) => wrap(() => tasks.remove(ctx, object, id, a)),
    timeline: (object, id, opts = {}) => wrap(() => events.record(ctx, object, id, opts)),
    activity: (object, opts = {}) => wrap(() => events.object(ctx, object, opts)),
    search: (q, limit) =>
      wrap(async () => {
        const r = await searchApp(records, model, ctx, q, limit);
        if (r.length && 'code' in r[0]!) throw new SourceError(422, r as QueryIssue[]);
        return r as SearchGroup[];
      }),
    watches: (object, view) => wrap(() => watched.list(ctx, { object, view })),
    silenceWatch: (id, hours) => wrap(() => watched.silence(ctx, id, hours)),
    silence: (object, id) => wrap(async () => (await quiet.get(ctx, object, id)) ?? null),
    setSilence: (object, id, hours) => wrap(() => quiet.set(ctx, object, id, hours)),
    keySilences: () => wrap(() => quiet.keys(ctx)),
    setKeySilence: (signal, keys, hours) => wrap(() => quiet.setKeys(ctx, signal, keys, hours)),
    work: () =>
      wrap(() =>
        myWork(ctx, {
          assignments: tasks,
          proposals: ideas,
          watches: watched,
          approvals: (c) => myApprovals(db, model, records, c),
        }),
      ),
    proposals: (q = {}) =>
      wrap(() =>
        ideas.list(ctx, {
          ...(q.object ? { object: q.object } : {}),
          ...(q.id ? { id: q.id } : {}),
          ...(q.status ? { status: q.status } : {}),
        }),
      ),
    approveProposal: (id) => wrap(async () => (await ideas.approve(ctx, id)).proposal),
    rejectProposal: (id, note) => wrap(() => ideas.reject(ctx, id, note)),
    lookup: (object, ids) =>
      wrap(async () => {
        if (!ids.length) return [];
        const r = await records.list(ctx, object, {
          where: [{ field: 'id', op: 'in', value: ids }],
          limit: 500,
        });
        return r.rows as DocLike[];
      }),
    aggregate: (object, query) =>
      wrap(async () => {
        const q = parseAggregate(
          def(object),
          new URLSearchParams(query.replace(/^\?/, '')),
          who(),
          modelFor(model, ctx.roles).objects,
        );
        if (Array.isArray(q)) throw new QueryError(q);
        return records.aggregate(ctx, object, q);
      }),
    report: (object, view, query) =>
      wrap(async () => {
        const d = def(object);
        const v = modelFor(model, ctx.roles).views?.find(
          (x) => x.object === object && x.name === view,
        );
        if (v?.type !== 'report')
          throw new SourceError(404, [
            {
              target: `${object}.${view}`,
              code: 'AP003',
              message: `no report '${view}' on ${object}`,
            },
          ]);
        const r = await runReport(
          records,
          ctx,
          d,
          v,
          new URLSearchParams(query.replace(/^\?/, '')),
          now,
          modelFor(model, ctx.roles).objects,
        );
        if (Array.isArray(r)) throw new QueryError(r);
        return r;
      }),
    // Without a user (e.g. `specdesk render` on sample data) there are no saved filters.
    filters: (object) => wrap(async () => (ctx.userId ? saved.list(ctx, object) : [])),
    saveFilter: (input) => wrap(() => saved.create(ctx, input)),
    updateFilter: (id, patch) => wrap(() => saved.update(ctx, id, patch)),
    setDefaultFilter: (id) => wrap(() => saved.setDefault(ctx, id)),
    clearDefaultFilter: (object) => wrap(() => saved.clearDefault(ctx, object)),
    deleteFilter: (id) => wrap(() => saved.remove(ctx, id)),
    notifications: (opts = {}) => wrap(async () => (ctx.userId ? inbox.list(ctx, opts) : [])),
    unreadCount: () => wrap(async () => (ctx.userId ? inbox.unread(ctx) : 0)),
    markRead: (id) => wrap(() => inbox.markRead(ctx, id)),
    markAllRead: () =>
      wrap(async () => {
        await inbox.markAllRead(ctx);
      }),
    members: (all = false) =>
      wrap(async () =>
        (await platform.membersOf(ctx.tenantId, all)).map((u) => ({
          id: u.id,
          email: u.email,
          full_name: u.full_name,
          ...(u.active ? {} : { active: false }),
        })),
      ),
    me: () =>
      wrap(async () => {
        const u = ctx.userId ? await platform.getUser(ctx.userId) : undefined;
        return {
          user: u
            ? { id: u.id, email: u.email, full_name: u.full_name }
            : { id: '', email: '', full_name: null },
          tenant_id: ctx.tenantId,
          roles: ctx.roles ?? [],
        };
      }),
  };
}
