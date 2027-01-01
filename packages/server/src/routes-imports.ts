// SPDX-License-Identifier: AGPL-3.0-or-later
/** Files of rows read into an object, and undone. */
import {
  createImports,
  createRecordService,
  formatImport,
  importFile,
  type Db,
} from '@specdesk/core';
import type { FastifyInstance } from 'fastify';
import type { AppParts } from './route-parts.js';
import { XLSX, importBody } from './route-parts.js';

export function importRoutes(
  api: FastifyInstance,
  { db, model, opts, notifier, object, worded }: AppParts,
): void {
  const writing = (tx: Db) =>
    createRecordService(tx, model, opts.hooks ? { hooks: opts.hooks, notifier } : { notifier });

  // Imports as one thing, to take back (faz-25/02b).
  const imports = createImports(db, model, writing);

  api.get<{ Params: { object: string } }>('/:object/_imports', async (req) => ({
    data: await imports.list(req.ctx, object(req.params.object).name),
  }));

  api.post<{ Params: { object: string; id: string } }>(
    '/:object/_imports/:id/_undo',
    async (req) => {
      const def = object(req.params.object);
      const r = await imports.undo(req.ctx, def.name, req.params.id);
      return { data: { ...r, problems: worded(r.problems, req, def.name) } };
    },
  );

  // CSV import (D-106): the body is the file; the answer is the report, written or not.
  api.register(async (csv) => {
    csv.addContentTypeParser(
      ['text/csv', 'text/plain'],
      { parseAs: 'string', bodyLimit: 20 * 1024 * 1024 },
      (_req, body, done) => done(null, body),
    );
    csv.addContentTypeParser(
      XLSX,
      { parseAs: 'buffer', bodyLimit: 15 * 1024 * 1024 },
      (_req, body, done) => done(null, body),
    );
    // With chosen columns and values: { csv, columns, values } (faz-25/02a).
    csv.removeContentTypeParser('application/json');
    csv.addContentTypeParser(
      'application/json',
      { parseAs: 'string', bodyLimit: 22 * 1024 * 1024 },
      csv.getDefaultJsonParser('error', 'error'),
    );
    csv.post<{
      Params: { object: string };
      Querystring: {
        dry_run?: string;
        upsert?: string;
        file?: string;
        sheet?: string;
        under_way?: string;
      };
    }>('/:object/_import', async (req) => {
      const def = object(req.params.object);
      const { data, ...choices } = importBody(req.body);
      const result = await importFile(db, model, writing, req.ctx, def.name, data, {
        dryRun: req.query.dry_run === 'true',
        ...(req.query.upsert ? { key: req.query.upsert } : {}),
        ...(req.query.under_way === 'true' ? { underWay: true } : {}),
        ...(req.query.file ? { file: req.query.file } : {}),
        ...(req.query.sheet ? { sheet: req.query.sheet } : {}),
        ...choices,
      });
      return {
        data: {
          ...result,
          issues: worded(result.issues, req, def.name),
          text: formatImport(result, req.query.file ?? 'import.csv'),
        },
      };
    });
  });
}
