// SPDX-License-Identifier: AGPL-3.0-or-later
/** What the routes of the app share: the services they ask, and small pieces that read a request or write an answer. */
import type { Notifier, RecordService } from '@specdesk/core';
import {
  DataError,
  PARTS_MAX,
  createAssignments,
  createComments,
  createInbox,
  createPartSaves,
  createProposals,
  createRateStore,
  createSavedFilters,
  createTimeline,
  type Ctx,
  type Db,
  type Density,
  type Doc,
  type ExportFormat,
  type ImportOptions,
  type PartRows,
  type ReportFormat,
  type SavedFilterInput,
  type ViewColumn,
} from '@specdesk/core';
import type { ObjectDef, SpecModel } from '@specdesk/spec';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ServerOptions } from './app.js';
import { XLSX_TYPE } from './constants.js';
import { ApiError } from './errors.js';
import type { Shell } from './pwa.js';

/** Version from the body or an `If-Match: "<n>"` header. */
export function versionOf(req: FastifyRequest, body: Record<string, unknown>): number | undefined {
  if (typeof body['version'] === 'number') return body['version'];
  const m = /^(?:W\/)?"?(\d+)"?$/.exec(String(req.headers['if-match'] ?? '').trim());
  return m ? Number(m[1]) : undefined;
}

/** Columns and density of a saved view as sent (null clears them); checked by the service. */
export function viewPart(
  b: Record<string, unknown>,
): Pick<SavedFilterInput, 'columns' | 'density'> {
  const out: Pick<SavedFilterInput, 'columns' | 'density'> = {};
  if (b['columns'] !== undefined) out.columns = b['columns'] as (ViewColumn | string)[] | null;
  if (b['density'] !== undefined) out.density = b['density'] as Density | null;
  return out;
}

export function bodyObject(req: FastifyRequest): Record<string, unknown> {
  const b = req.body;
  if (b === null || typeof b !== 'object' || Array.isArray(b)) {
    throw new ApiError('body', 'AP001', 'body must be a JSON object');
  }
  return b as Record<string, unknown>;
}

/** What a body gives for the record itself, and the rows of what belongs to it (`_parts`). */
export function splitParts(
  body: Record<string, unknown>,
  object: string,
): { input: Record<string, unknown>; parts: PartRows | undefined } {
  const { _parts, ...input } = body;
  if (_parts === undefined) return { input, parts: undefined };
  const bad = (message: string): never => {
    throw new ApiError(`${object}._parts`, 'AP001', message);
  };
  const plain = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v);
  if (!plain(_parts)) return bad('_parts is {<object>: [{<field>: <value>}]}');
  let n = 0;
  for (const [name, rows] of Object.entries(_parts)) {
    if (!Array.isArray(rows) || !rows.every(plain)) return bad(`${name} is a list of rows`);
    for (const r of rows) {
      if (r['id'] !== undefined && typeof r['id'] !== 'string') return bad('id of a row is text');
      if (r['version'] !== undefined && !Number.isInteger(r['version']))
        return bad('version of a row is a whole number');
      if (r['_delete'] === true && r['id'] === undefined) return bad('_delete needs the id');
    }
    n += rows.length;
  }
  if (n > PARTS_MAX) return bad(`${n} rows; at most ${PARTS_MAX} at once`);
  return { input, parts: _parts as PartRows };
}

export function sendDoc(reply: FastifyReply, doc: Doc, status = 200): FastifyReply {
  return reply.code(status).header('etag', `"${doc.version}"`).send({ data: doc });
}

/** A Fastify app serving one app spec as a REST API (D-032). */
/** The file of an import, alone or with the fields and options chosen for its columns and cells. */
export const XLSX = XLSX_TYPE;

/** Makes the file of a report with the rights of `ctx`. */
export type ReportFile = (
  db: Db,
  ctx: Ctx,
  report: { object: string; view: string; query: string },
  o: { format: ReportFormat; lang: string | null; paper?: 'A4' | 'Letter' },
) => Promise<Buffer>;

export const EXPORT_TYPES: Record<ExportFormat, string> = {
  csv: 'text/csv; charset=utf-8',
  json: 'application/json; charset=utf-8',
  xlsx: XLSX,
};

/** The file of an import: as it is, or in JSON with the chosen columns and values. */
export function importBody(
  body: unknown,
): { data: string | Buffer } & Pick<ImportOptions, 'columns' | 'values'> {
  if (typeof body === 'string' || Buffer.isBuffer(body)) return { data: body };
  const map = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v);
  const file = map(body) ? (body['xlsx'] ?? body['csv']) : undefined;
  if (!map(body) || typeof file !== 'string')
    throw new ApiError(
      'body',
      'AP001',
      'send the file (text/csv or .xlsx), or { csv | xlsx (base64), columns, values }',
    );
  const { columns, values } = body;
  if (
    columns !== undefined &&
    !(map(columns) && Object.values(columns).every((v) => v === null || typeof v === 'string'))
  )
    throw new ApiError('columns', 'AP001', 'columns: { <header>: <field> or null }');
  if (
    values !== undefined &&
    !(
      map(values) &&
      Object.values(values).every(
        (m) => map(m) && Object.values(m).every((v) => typeof v === 'string'),
      )
    )
  )
    throw new ApiError('values', 'AP001', 'values: { <field>: { <text>: <option> } }');
  return {
    data: body['xlsx'] === undefined ? file : Buffer.from(file, 'base64'),
    ...(columns ? { columns: columns as Record<string, string | null> } : {}),
    ...(values ? { values: values as Record<string, Record<string, string>> } : {}),
  };
}

/** Same error as the record service gives for update/remove (no existence leak). */
export function notFound(object: string, id: string): DataError {
  return new DataError(object, 'DA003', `record ${id} not found`);
}

/** What a server hands to its routes. */
export interface AppParts {
  db: Db;
  model: SpecModel;
  opts: ServerOptions;
  notifier: Notifier;
  records: RecordService;
  /** Saves of a record with those that belong to it. */
  withParts: ReturnType<typeof createPartSaves>;
  inbox: ReturnType<typeof createInbox>;
  filters: ReturnType<typeof createSavedFilters>;
  comments: ReturnType<typeof createComments>;
  assignments: ReturnType<typeof createAssignments>;
  proposals: ReturnType<typeof createProposals>;
  timeline: ReturnType<typeof createTimeline>;
  /** The object of an address, or the error that says there is none. */
  object: (name: string) => ObjectDef;
  /** Errors with the words of the app, in the language of who asks. */
  worded: <T extends { target?: string; code: string; message: string }>(
    errors: readonly T[],
    req: FastifyRequest,
    object?: string,
  ) => (T & { text?: string })[];
  page: (reply: FastifyReply, s: Shell) => FastifyReply;
  rates: ReturnType<typeof createRateStore>;
  limitOf: (req: FastifyRequest) => number;
}
