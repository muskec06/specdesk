// SPDX-License-Identifier: AGPL-3.0-or-later
import type { FileService } from '@specdesk/core';
import { DEFAULT_MAX_FILE_SIZE, type ObjectDef, type SpecModel } from '@specdesk/spec';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ApiError } from './errors.js';

/** Types a browser may show in place; anything else (HTML, SVG, ...) is downloaded. */
const INLINE = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf']);

/** An upload is no JSON. */
const RAW = 'POST …/files/<field>?name=photo.jpg, the bytes as body, their type as content-type';

const SMALL = 'PUT …/files/<field>/<file id>/small, a JPEG or WebP of up to 80 KB as body';

type Params = { object: string; id: string; field: string; file?: string };

/**
 * Attachment routes (D-103): the body of an upload is the file itself (any content type),
 * its name in `?name=`. Read and write permissions are those of the record.
 */
export function fileRoutes(
  model: SpecModel,
  files: FileService,
  object: (name: string) => ObjectDef,
  /** Upload cap (demo mode, D-123); the field's max_size applies too. */
  maxUpload?: number,
) {
  const limit = Math.max(
    DEFAULT_MAX_FILE_SIZE,
    ...model.objects.flatMap((o) => o.fields.map((f) => f.max_size ?? 0)),
  );
  return async (api: FastifyInstance) => {
    // Raw bytes for every content type, only in this scope.
    api.removeAllContentTypeParsers();
    api.addContentTypeParser('*', { parseAs: 'buffer', bodyLimit: limit + 1 }, (_req, body, done) =>
      done(null, body),
    );

    api.post<{ Params: Params; Querystring: { name?: string } }>(
      '/:object/:id/files/:field',
      async (req, reply) => {
        const def = object(req.params.object);
        const name = String(req.query.name ?? '').trim();
        if (!name) throw new ApiError('name', 'AP001', 'name the file with ?name=<file name>', RAW);
        const body = req.body;
        if (!Buffer.isBuffer(body) || body.byteLength === 0)
          throw new ApiError('body', 'AP001', 'send the file bytes as the request body', RAW);
        if (maxUpload !== undefined && body.byteLength > maxUpload)
          throw new ApiError('body', 'AP006', `uploads are limited to ${maxUpload} bytes here`);
        const type = String(req.headers['content-type'] ?? '')
          .split(';')[0]!
          .trim()
          .toLowerCase();
        const doc = await files.upload(req.ctx, def.name, req.params.id, req.params.field, {
          name,
          type,
          data: new Uint8Array(body),
        });
        return reply.code(201).header('etag', `"${doc.version}"`).send({ data: doc });
      },
    );

    // The browser of who uploads a picture, or sees it large first, makes the small one (D-346).
    api.put<{ Params: Params & { file: string } }>(
      '/:object/:id/files/:field/:file/small',
      async (req, reply) => {
        const def = object(req.params.object);
        const body = req.body;
        if (!Buffer.isBuffer(body) || body.byteLength === 0)
          throw new ApiError('body', 'AP001', 'send the picture as the request body', SMALL);
        const { id, field, file } = req.params;
        await files.putSmall(req.ctx, def.name, id, field, file, new Uint8Array(body));
        return reply.code(204).send();
      },
    );

    const download = async (
      req: FastifyRequest<{ Params: Params; Querystring: { small?: string } }>,
      reply: FastifyReply,
    ) => {
      const def = object(req.params.object);
      const { ref, data, small } = await files.download(
        req.ctx,
        def.name,
        req.params.id,
        req.params.field,
        req.params.file,
        { small: req.query.small !== undefined },
      );
      const type = small ?? ref.type;
      const how = INLINE.has(type) ? 'inline' : 'attachment';
      // Asked each time, for the right to see it; sent again only when it is another one.
      const etag = `"${ref.id}${small ? '-small' : ''}"`;
      reply.header('cache-control', 'private, max-age=0').header('etag', etag);
      if (req.headers['if-none-match'] === etag) return reply.code(304).send();
      return reply
        .header('content-type', type)
        .header('content-length', String(data.byteLength))
        .header('x-content-type-options', 'nosniff')
        .header('content-disposition', `${how}; filename*=UTF-8''${encodeURIComponent(ref.name)}`)
        .send(Buffer.from(data));
    };
    api.get<{ Params: Params; Querystring: { small?: string } }>(
      '/:object/:id/files/:field',
      download,
    );
    api.get<{ Params: Params; Querystring: { small?: string } }>(
      '/:object/:id/files/:field/:file',
      download,
    );

    const remove = async (req: FastifyRequest<{ Params: Params }>, reply: FastifyReply) => {
      const def = object(req.params.object);
      const doc = await files.remove(
        req.ctx,
        def.name,
        req.params.id,
        req.params.field,
        req.params.file,
      );
      return reply.header('etag', `"${doc.version}"`).send({ data: doc });
    };
    api.delete<{ Params: Params }>('/:object/:id/files/:field', remove);
    api.delete<{ Params: Params }>('/:object/:id/files/:field/:file', remove);
  };
}
