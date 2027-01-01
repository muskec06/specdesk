// SPDX-License-Identifier: AGPL-3.0-or-later
/** Lists of records, their sums, reports, and what is exported of them. */
import {
  EXPORT_FORMATS,
  LIST_LIMIT,
  REPORT_FORMATS,
  createCalendarFeeds,
  fitQuery,
  createReportMails,
  exportRows,
  exportXlsx,
  limitedRows,
  parseAggregate,
  parseQuery,
  rowTexts,
  runReport,
  type Ctx,
  type Doc,
  type ExportFormat,
  type ListQuery,
  createPlatform,
} from '@specdesk/core';
import { localDate, modelFor, type ObjectDef } from '@specdesk/spec';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { Readable } from 'node:stream';
import { PARTS, holding } from './answers.js';
import {
  FEED_ENTRIES,
  calendarFeedRoutes,
  feedEntries,
  feedQueries,
  labelOf,
  toIcs,
} from './calendar-feeds.js';
import { ApiError, QueryError } from './errors.js';
import { addressKey } from './forms.js';
import { reportMailRoutes } from './report-mails.js';
import type { AppParts } from './route-parts.js';
import { EXPORT_TYPES, XLSX } from './route-parts.js';

export function listRoutes(
  api: FastifyInstance,
  { db, model, opts, records, object, rates, limitOf }: AppParts,
): void {
  const platform = createPlatform(db);
  /** An object as the caller sees it: a message never names a field hidden from them. */
  const seenObject = (ctx: Ctx, name: string): ObjectDef => {
    object(name);
    return modelFor(model, ctx.roles).objects.find((o) => o.name === name)!;
  };

  const report = async (ctx: Ctx, of: string, name: string, query: URLSearchParams) => {
    const def = seenObject(ctx, of);
    const view = modelFor(model, ctx.roles).views?.find(
      (v) => v.object === def.name && v.name === name,
    );
    if (view?.type !== 'report')
      throw new ApiError(`${def.name}.${name}`, 'AP003', `no report '${name}' on ${def.name}`);
    const r = await runReport(
      records,
      ctx,
      def,
      view,
      query,
      undefined,
      modelFor(model, ctx.roles).objects,
    );
    if (Array.isArray(r)) throw new QueryError(r);
    return r;
  };

  // Calendars for other programs (faz-24/05); a demo gives out no lasting keys.
  if (!opts.demo)
    calendarFeedRoutes(api, createCalendarFeeds(db, model.app.name), {
      rates,
      address: (req) => addressKey(req.ip),
      empty: () => toIcs(labelOf(model.app.label, 'en'), []),
      read: async (ctx, f, req) => {
        const def = seenObject(ctx, f.object);
        const view = modelFor(model, ctx.roles).views?.find(
          (v) => v.object === def.name && v.name === f.view,
        );
        if (view?.type !== 'calendar')
          throw new ApiError(
            `${def.name}.${f.view}`,
            'AP003',
            `no calendar '${f.view}' on ${def.name}`,
          );
        const rows = new Map<string, Doc>();
        // An address in use goes on when a condition has gone, and its name says so.
        const { query, gone } = f.id ? fitQuery(model, def.name, f.query, ctx) : { ...f, gone: [] };
        for (const q of feedQueries(def, view, query, model.app.timezone)) {
          const parsed = parseQuery(
            def,
            new URLSearchParams(q),
            ctx,
            modelFor(model, ctx.roles).objects,
          );
          if (Array.isArray(parsed)) throw new QueryError(parsed);
          for (let offset = 0; rows.size < FEED_ENTRIES; offset += LIST_LIMIT.max) {
            const page = await records.list(ctx, def.name, {
              ...parsed,
              limit: LIST_LIMIT.max,
              offset,
            });
            for (const d of page.rows) if (rows.size < FEED_ENTRIES) rows.set(d.id, d);
            if (page.rows.length < LIST_LIMIT.max) break;
          }
        }
        const lang = f.lang ?? 'en';
        const docs = [...rows.values()];
        const people = new Map(
          (view.show ? await platform.membersOf(ctx.tenantId, true) : []).map((u) => [
            u.id,
            u.full_name ?? u.email,
          ]),
        );
        const says = view.show
          ? await rowTexts(records, model, ctx, def.name, view.show, docs, lang, people)
          : undefined;
        const lost = gone.length
          ? ` (${lang === 'tr' ? 'artık yok' : 'gone'}: ${gone.join(', ')})`
          : '';
        return toIcs(
          `${labelOf(model.app.label, lang)} · ${labelOf(view.label, lang)}${lost}`,
          feedEntries(def, view, docs, {
            app: model.app.name,
            zone: model.app.timezone,
            url: (id) => `${req.protocol}://${req.host}/${def.name}/${id}`,
            says: (d) => says?.get(d.id)?.join(' · '),
          }),
        );
      },
    });

  if (opts.emailOutbox)
    reportMailRoutes(api, createReportMails(db, model.app), report, opts.reportEmail);

  api.get<{ Params: { object: string; view: string } }>(
    '/_reports/:object/:view',
    async (req, reply) => {
      const query = new URLSearchParams(req.url.split('?')[1] ?? '');
      const { object: o, view } = req.params;
      const format = query.get('format');
      if (format === null) return { data: await report(req.ctx, o, view, query) };
      const kind = REPORT_FORMATS.find((x) => x === format);
      if (!kind || !opts.reportFile)
        throw new ApiError('format', 'AP001', `a report has no format '${format}'`);
      const lang = query.get('lang');
      const paper = query.get('paper') ?? model.app.paper ?? 'A4';
      if (paper !== 'A4' && paper !== 'Letter')
        throw new ApiError('paper', 'AP001', 'paper is A4 or Letter');
      for (const k of ['format', 'lang', 'paper']) query.delete(k);
      // Refuses a wrong one with a status, before the file is made.
      await report(req.ctx, o, view, query);
      const file = await opts.reportFile(
        db,
        req.ctx,
        { object: o, view, query: query.toString() },
        { format: kind, lang, paper },
      );
      const stamp = localDate(new Date(), model.app.timezone);
      return reply
        .header('content-type', kind === 'pdf' ? 'application/pdf' : XLSX)
        .header('content-disposition', `attachment; filename="${o}-${view}-${stamp}.${kind}"`)
        .header('cache-control', 'no-store')
        .send(file);
    },
  );

  api.get<{ Params: { object: string } }>('/:object/_aggregate', async (req) => {
    const def = seenObject(req.ctx, req.params.object);
    const q = parseAggregate(
      def,
      new URLSearchParams(req.url.split('?')[1] ?? ''),
      req.ctx,
      modelFor(model, req.ctx.roles).objects,
    );
    if (Array.isArray(q)) throw new QueryError(q);
    return { data: await records.aggregate(req.ctx, def.name, q) };
  });

  const listed = async (
    req: FastifyRequest,
    def: ObjectDef,
    params: URLSearchParams,
    more: Pick<ListQuery, 'deleted' | 'tree'> = {},
  ) => {
    const q = parseQuery(def, params, req.ctx, modelFor(model, req.ctx.roles).objects);
    if (Array.isArray(q)) throw new QueryError(q);
    const r = await records.list(req.ctx, def.name, { ...q, ...more });
    return {
      data: r.rows,
      total: r.total,
      limit: q.limit ?? LIST_LIMIT.default,
      offset: q.offset ?? 0,
      ...(r.children ? { children: r.children } : {}),
      ...(r.loops?.length ? { loops: r.loops } : {}),
      ...(r.groups ? { groups: r.groups } : {}),
      ...(r.totals ? { totals: r.totals } : {}),
      ...(r.totals_problem ? { totals_problem: r.totals_problem } : {}),
    };
  };

  api.get<{ Params: { object: string } }>('/:object', async (req, reply) => {
    const def = seenObject(req.ctx, req.params.object);
    const qs = new URLSearchParams(req.url.split('?')[1] ?? '');
    if (qs.has('format')) return sendExport(req, reply, def, qs);
    return listed(req, def, qs);
  });

  // Deleted records (faz-21/02a), for who may delete them.
  api.get<{ Params: { object: string } }>('/:object/_deleted', async (req) =>
    listed(
      req,
      seenObject(req.ctx, req.params.object),
      new URLSearchParams(req.url.split('?')[1] ?? ''),
      { deleted: true },
    ),
  );

  // One level of a tree view (faz-22/04): `under` a record, or the top of the tree.
  api.get<{ Params: { object: string; field: string } }>('/:object/_tree/:field', async (req) => {
    const params = new URLSearchParams(req.url.split('?')[1] ?? '');
    const under = params.get('under');
    params.delete('under');
    const def = seenObject(req.ctx, req.params.object);
    return listed(req, def, params, {
      tree: { field: req.params.field, ...(under === null ? {} : { under }) },
    });
  });

  /** `GET /<object>?format=csv|json|xlsx` (D-105, D-261): every matching row, streamed. */
  const sendExport = async (
    req: FastifyRequest,
    reply: FastifyReply,
    def: ObjectDef,
    qs: URLSearchParams,
  ) => {
    const format = qs.get('format')!;
    if (!(EXPORT_FORMATS as readonly string[]).includes(format))
      throw new ApiError(
        'format',
        'AP001',
        `unknown export format '${format}' (use ${EXPORT_FORMATS.join(' or ')})`,
      );
    const headers = qs.get('headers') === 'names' ? 'names' : 'labels';
    const lang = qs.get('lang') ?? 'en';
    const columns = qs.get('columns')?.split(',').filter(Boolean);
    const view = qs.get('_view');
    const lines = qs.get('_lines');
    for (const k of 'format headers lang columns _view _lines limit offset'.split(' '))
      qs.delete(k);
    const q = parseQuery(def, qs, req.ctx, modelFor(model, req.ctx.roles).objects);
    if (Array.isArray(q)) throw new QueryError(q);
    const how = {
      headers,
      lang,
      ...(columns?.length ? { columns } : {}),
      ...(view ? { view } : {}),
      ...(lines ? { lines } : {}),
    } as const;
    const rows: AsyncGenerator<string | Buffer> =
      format === 'xlsx'
        ? await exportXlsx(records, model, req.ctx, def.name, q, how)
        : exportRows(records, model, req.ctx, def.name, q, {
            ...how,
            format: format === 'json' ? 'json' : 'csv',
          });
    // The first chunk runs the permission check and the first query, so errors still
    // answer with a status and a body instead of a cut-off download.
    const head = await rows.next();
    const stream = Readable.from(
      (async function* () {
        if (!head.done) yield head.value;
        yield* limitedRows(limitOf(req), rows);
      })(),
    );
    // Some hundred rows of long texts are more than a part should be: what is held is counted.
    const first = head.done ? 0 : head.value.length;
    holding(stream, Math.max(PARTS.rows, 2 * first));
    const stamp = localDate(new Date(), def.timezone);
    return reply
      .header('content-type', EXPORT_TYPES[format as ExportFormat])
      .header('content-disposition', `attachment; filename="${def.name}-${stamp}.${format}"`)
      .header('cache-control', 'no-store')
      .send(stream);
  };
}
