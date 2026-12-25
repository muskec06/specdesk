// SPDX-License-Identifier: AGPL-3.0-or-later
/** The organisation's own details (faz-25/04): members read them, admins write them. */
import {
  ADMIN_ROLE,
  LOGO_BYTES,
  ORGANISATION_TEXTS,
  type OrganisationText,
  type Organisations,
} from '@specdesk/core';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { body, signedIn } from './auth.js';
import { ApiError } from './errors.js';

export function organisationRoutes(api: FastifyInstance, orgs: Organisations, demo: boolean): void {
  const admin = (req: FastifyRequest) => {
    if (demo) throw new ApiError('organisation', 'AP005', 'these details are fixed in demo mode');
    if (!req.ctx.roles?.includes(ADMIN_ROLE))
      throw new ApiError('organisation', 'AU006', `needs the ${ADMIN_ROLE} role`);
    signedIn(req, 'organisation', 'the organisation');
    return { tenantId: req.ctx.tenantId, userId: req.ctx.userId };
  };
  api.get('/_organisation', async (req) => ({ data: await orgs.get(req.ctx.tenantId) }));
  api.patch('/_organisation', async (req) => {
    const who = admin(req);
    const b = body(req);
    const bad = Object.keys(b).find((k) => !Object.hasOwn(ORGANISATION_TEXTS, k));
    if (bad !== undefined)
      throw new ApiError(bad, 'AP001', `send ${Object.keys(ORGANISATION_TEXTS).join(', ')}`);
    for (const [k, v] of Object.entries(b))
      if (v !== null && typeof v !== 'string')
        throw new ApiError(k, 'AP001', `${k} must be a text`);
    return { data: await orgs.save(who, b as Partial<Record<OrganisationText, string | null>>) };
  });
  // The picture is a known PNG or JPEG (checked by its bytes), so a browser may show it in place.
  api.get('/_organisation/logo', async (req, reply) => {
    const logo = await orgs.logo(req.ctx.tenantId);
    if (!logo) throw new ApiError('organisation.logo', 'AP003', 'the organisation has no logo');
    return reply
      .type(logo.type)
      .header('x-content-type-options', 'nosniff')
      .header('cache-control', 'private, max-age=3600')
      .header('etag', `"${logo.tag}"`)
      .send(logo.data);
  });
  api.delete('/_organisation/logo', async (req) => ({
    data: await orgs.setLogo(admin(req), null),
  }));
  void api.register(async (s) => {
    // The body is the file itself, whatever it is called.
    s.removeAllContentTypeParsers();
    s.addContentTypeParser(
      '*',
      { parseAs: 'buffer', bodyLimit: LOGO_BYTES + 1 },
      (_r, data, done) => done(null, data),
    );
    s.put('/_organisation/logo', async (req) => {
      const who = admin(req);
      if (!Buffer.isBuffer(req.body) || !req.body.length)
        throw new ApiError('logo', 'AP001', 'send the picture as the request body');
      return { data: await orgs.setLogo(who, req.body) };
    });
  });
}
