// SPDX-License-Identifier: AGPL-3.0-or-later
/** A person's own report emails (faz-21/03); the routes exist only with a mail server. */
import {
  REPORT_EVERY,
  REPORT_FORMATS,
  type BuildReport,
  type Ctx,
  type ReportEvery,
  type ReportFormat,
  type ReportMailInput,
  type ReportMails,
} from '@specdesk/core';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { body, signedIn } from './auth.js';
import { ApiError } from './errors.js';

export function reportMailRoutes(
  api: FastifyInstance,
  mails: ReportMails,
  /** Runs the report for the caller, so that a wrong one is refused at once. */
  run: (ctx: Ctx, object: string, view: string, query: URLSearchParams) => Promise<unknown>,
  /** Makes the email; without it nobody sends one now. */
  build?: BuildReport,
): void {
  /** A leaked key must not set up emails that go on after it is revoked. */
  const person = (req: FastifyRequest): Ctx => {
    signedIn(req, 'report', 'report emails');
    return req.ctx;
  };
  api.get('/_report_mails', async (req) => ({ data: await mails.list(req.ctx) }));
  api.post('/_report_mails', async (req) => {
    const ctx = person(req);
    const b = body(req);
    const text = (k: string, v = b[k]): string => {
      if (typeof v !== 'string' || v.length > 2000)
        throw new ApiError(k, 'AP001', `${k} must be a text`);
      return v;
    };
    if (!REPORT_EVERY.includes(b['every'] as ReportEvery))
      throw new ApiError('every', 'AP001', `every must be one of ${REPORT_EVERY.join(', ')}`);
    const format = (b['format'] ?? 'xlsx') as ReportFormat;
    if (!REPORT_FORMATS.includes(format))
      throw new ApiError('format', 'AP001', `format must be one of ${REPORT_FORMATS.join(', ')}`);
    for (const k of ['skip_empty', 'attach'])
      if (typeof (b[k] ?? false) !== 'boolean')
        throw new ApiError(k, 'AP001', `${k} must be true or false`);
    const input: ReportMailInput = {
      object: text('object'),
      view: text('view'),
      query: text('query', b['query'] ?? '').replace(/^\?/, ''),
      every: b['every'] as ReportEvery,
      skip_empty: b['skip_empty'] === true,
      attach: b['attach'] === true,
      format,
    };
    await run(ctx, input.object, input.view, new URLSearchParams(input.query));
    return { data: await mails.save(ctx, input) };
  });
  if (build)
    api.post<{ Params: { id: string } }>('/_report_mails/:id/_send', async (req) => ({
      data: await mails.sendNow(person(req), req.params.id, build),
    }));
  api.delete<{ Params: { id: string } }>('/_report_mails/:id', async (req, reply) => {
    await mails.remove(person(req), req.params.id);
    return reply.code(204).send();
  });
}
