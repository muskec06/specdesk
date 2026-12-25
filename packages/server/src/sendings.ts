// SPDX-License-Identifier: AGPL-3.0-or-later
/** Emailing a record to somebody outside (faz-25/05); only with a mail server and PDFs. */
import type { Sendings } from '@specdesk/core';
import type { FastifyInstance } from 'fastify';
import { body, signedIn } from './auth.js';
import { ApiError } from './errors.js';

export function sendingRoutes(api: FastifyInstance, sendings: Sendings): void {
  api.post<{ Params: { object: string; id: string } }>('/:object/:id/_send', async (req, reply) => {
    // A leaked key must not send mail in the name of the organisation.
    signedIn(req, 'send', 'what leaves by email');
    const b = body(req);
    const text = (k: string, v = b[k]): string => {
      if (typeof v !== 'string') throw new ApiError(k, 'AP001', `${k} must be a text`);
      return v;
    };
    const { to, version } = b;
    if (!Array.isArray(to) || to.length > 50 || !to.every((x) => typeof x === 'string'))
      throw new ApiError('to', 'AP001', 'to must be a list of email addresses');
    if (typeof version !== 'number')
      throw new ApiError('version', 'AP001', 'version must be the version of the record');
    const lang = b['lang'] ?? 'en';
    if (lang !== 'en' && lang !== 'tr') throw new ApiError('lang', 'AP001', 'lang is en or tr');
    const { object, id } = req.params;
    const view = b['view'] === undefined ? undefined : text('view');
    const made = await sendings.send(req.ctx, object, id, {
      view,
      to: to as string[],
      subject: text('subject'),
      text: text('text', b['text'] ?? ''),
      lang,
      version,
    });
    return reply.code(202).send({ data: made });
  });
}
