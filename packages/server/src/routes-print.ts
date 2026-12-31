// SPDX-License-Identifier: AGPL-3.0-or-later
/** Records as PDF: one, many, reports. */
import { createSendings, type Ctx } from '@specdesk/core';
import { PRINT_MAX, modelFor } from '@specdesk/spec';
import { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { ApiError } from './errors.js';
import type { AppParts } from './route-parts.js';
import { notFound } from './route-parts.js';
import { sendingRoutes } from './sendings.js';

export function printRoutes(
  api: FastifyInstance,
  { db, model, opts, records, object }: AppParts,
): void {
  // A record's print format as PDF (D-114): read permission of the record.
  const pdf = opts.pdf;

  if (pdf) {
    /** What to print, checked: the object, its view, language and paper. */
    const printing = (
      ctx: Ctx,
      name: string,
      o: { view?: unknown; lang?: unknown; paper?: unknown; first?: unknown; zpl?: unknown },
    ) => {
      const def = object(name);
      const { view, lang = 'en', paper = model.app.paper ?? 'A4', first, zpl } = o;
      const spec = modelFor(model, ctx.roles).views?.find(
        (v) => v.type === 'print' && v.object === def.name && (!view || v.name === view),
      );
      if (view !== undefined && !spec)
        throw new ApiError(
          `${def.name}.${String(view)}`,
          'AP003',
          `no print view '${String(view)}' on ${def.name}`,
        );
      if (lang !== 'en' && lang !== 'tr')
        throw new ApiError('lang', 'AP001', `unknown language '${String(lang)}'; en or tr`);
      if (paper !== 'A4' && paper !== 'Letter')
        throw new ApiError('paper', 'AP001', `unknown paper '${String(paper)}'; A4 or Letter`);
      if (first !== undefined) {
        const sheet = spec?.type === 'print' ? spec.sheet : undefined;
        const places = sheet ? sheet.columns * sheet.rows : 1;
        if (!Number.isInteger(first) || Number(first) < 1 || Number(first) > places)
          throw new ApiError(
            'first',
            'AP001',
            sheet ? `a place from 1 to ${places}` : 'this print is no sheet of labels',
          );
      }
      if (zpl !== undefined && zpl !== 203 && zpl !== 300)
        throw new ApiError('zpl', 'AP001', 'dots an inch of the label printer: 203 or 300');
      if (zpl && !(spec?.type === 'print' && spec.paper))
        throw new ApiError('zpl', 'AP001', 'only for a print view with paper: {width, height}');
      return {
        def,
        opts: {
          ...(view === undefined ? {} : { view: String(view) }),
          lang,
          paper: paper as 'A4' | 'Letter',
          ...(first === undefined ? {} : { first: Number(first) }),
          ...(zpl === undefined ? {} : { zpl: zpl as 203 | 300 }),
        },
      };
    };
    const sendPrint = (reply: FastifyReply, bytes: Uint8Array, name: string, zpl?: number) =>
      reply
        .type(zpl ? 'application/zpl' : 'application/pdf')
        .header(
          'content-disposition',
          `${zpl ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(`${name}.${zpl ? 'zpl' : 'pdf'}`)}`,
        )
        .header('x-content-type-options', 'nosniff')
        .header('cache-control', 'private, no-store')
        .send(Buffer.from(bytes));
    const origin = (req: FastifyRequest) => `${req.protocol}://${req.host}`;
    const printPdf = async (
      req: FastifyRequest<{
        Params: { object: string; id: string; view?: string };
        Querystring: { lang?: string; paper?: string; first?: string; zpl?: string };
      }>,
      reply: FastifyReply,
    ) => {
      const { lang, paper, first, zpl } = req.query;
      const { def, opts: o } = printing(req.ctx, req.params.object, {
        view: req.params.view,
        lang,
        paper,
        ...(first === undefined ? {} : { first: Number(first) }),
        ...(zpl === undefined ? {} : { zpl: Number(zpl) }),
      });
      const doc = await records.get(req.ctx, def.name, req.params.id);
      if (!doc) throw notFound(def.name, req.params.id);
      const bytes = await pdf(db, req.ctx, def.name, doc.id, { ...o, origin: origin(req) });
      if (!bytes) throw notFound(def.name, req.params.id);
      return sendPrint(reply, bytes, String(doc.record_name ?? doc.id), o.zpl);
    };
    // The chosen records of a list as one PDF (D-319). A POST for the length of the list only.
    api.post<{ Params: { object: string } }>('/:object/_pdf', async (req, reply) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const { def, opts: o } = printing(req.ctx, req.params.object, body);
      const ids = body['ids'];
      if (
        !Array.isArray(ids) ||
        !ids.length ||
        ids.length > PRINT_MAX ||
        !ids.every((x) => typeof x === 'string')
      )
        throw new ApiError('ids', 'AP001', `1 to ${PRINT_MAX} record ids`);
      // Each one with the caller's rights, before anything is drawn: all of them or none.
      for (const id of new Set(ids as string[]))
        if (!(await records.get(req.ctx, def.name, id))) throw notFound(def.name, id);
      const bytes = await pdf(db, req.ctx, def.name, ids as string[], {
        ...o,
        origin: origin(req),
      });
      if (!bytes) throw notFound(def.name, String(ids[0]));
      return sendPrint(reply, bytes, def.name, o.zpl);
    });
    api.get('/:object/:id/pdf', printPdf);
    api.get('/:object/:id/pdf/:view', printPdf);
    if (opts.emailOutbox) sendingRoutes(api, createSendings(db, model, pdf));
  }
}
