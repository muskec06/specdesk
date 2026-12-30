// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Studio API (Phase 7, D-091): reads and writes the app's spec files for the browser editor.
 * The server only routes and guards; the file work is a `StudioBackend` the CLI provides, so
 * the studio and the MCP tools share one YAML writer and one check.
 */
import type { ProposedObject } from '@specdesk/core';
import type { SpecModel } from '@specdesk/spec';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { signedIn } from './auth.js';
import { ApiError } from './errors.js';

/** One check message, with the file relative to the app directory. */
export interface StudioDiagnostic {
  file: string;
  line: number;
  code: string;
  message: string;
  hint: string;
}

export interface StudioFile {
  path: string;
  /** Content tag: changes whenever the file text changes. */
  tag: string;
}

export interface StudioWriteResult {
  /** True when the app checks clean with the new text. */
  ok: boolean;
  /** False for a dry run. */
  written: boolean;
  /** Tag of the new text (the file's tag after a real write). */
  tag: string;
  /** The new file text, so an editor can show the result of a dry run. */
  text: string;
  /** What a patch changed, e.g. `added fields.qty.min`. */
  changes: string[];
  diagnostics: StudioDiagnostic[];
}

export interface PatchOp {
  at: string;
  set?: unknown;
  remove?: boolean;
  /** Rename the map key at `at` in place (D-094). */
  rename?: string;
  /** Move the item at `at` by this many places (D-094). */
  move?: number;
}

/** Thrown by a backend for a request it refuses; mapped to ST001 (400), ST002 (409), ST004 (404). */
export class StudioError extends Error {
  constructor(
    readonly code: 'ST001' | 'ST002' | 'ST004',
    readonly target: string,
    readonly detail: string,
  ) {
    super(`${target} ${code} ${detail}`);
    this.name = 'StudioError';
  }
}

export interface StudioBackend {
  files(): Promise<StudioFile[]>;
  read(path: string): Promise<StudioFile & { text: string }>;
  patch(
    path: string,
    ops: PatchOp[],
    opts: { dryRun: boolean; base?: string },
  ): Promise<StudioWriteResult>;
  write(
    path: string,
    yaml: string,
    opts: { dryRun: boolean; base?: string },
  ): Promise<StudioWriteResult>;
  check(): Promise<{
    ok: boolean;
    summary: string;
    diagnostics: StudioDiagnostic[];
    /** Problems that do not stop the app, e.g. IN001 missing translations (D-115). */
    warnings?: StudioDiagnostic[];
    /** Roles in app.yaml as saved; the app runs with the old ones until the next apply. */
    roles?: string[];
  }>;
  /** The model of the files as saved; unset while they do not load (faz-21/05). */
  model?(): Promise<SpecModel | undefined>;
  /**
   * `render --text` of `route` with the patched file and sample data (D-095); `code` 1 with
   * the check lines when the patched spec does not load.
   */
  /** `as`: a role whose eyes to see the screen with (faz-20/03). */
  preview(
    path: string,
    ops: PatchOp[],
    route: string,
    as?: string,
  ): Promise<{ code: number; text: string }>;
  /**
   * Starts the app of the spec with `ops` applied to one file (nothing written) on sample
   * records, for a preview of real screens (faz-22/03a); `lines` say why it cannot start.
   */
  sandbox?(
    path: string,
    ops: PatchOp[],
    as?: string,
  ): Promise<{ id: string } | { lines: string[] }>;
  /** What that app answers to `GET /api/v1<url>`; undefined when it is not kept any more. */
  sandboxGet?(id: string, url: string): Promise<SandboxAnswer | undefined>;
  /** Gives back what previews hold. */
  close?(): Promise<void>;
  /** New object from the compact field form of `scaffold object` (`a:text!,b:link>x`). */
  /** `access`: who may change and who may read; without it every role may do everything. */
  createObject(
    name: string,
    fields: string,
    access?: { change: string[]; read: string[] },
  ): Promise<StudioWriteResult>;
  /** Objects proposed from sheets (faz-25/03b); nothing is written. */
  propose?(files: SheetFile[]): Promise<SheetObject[]>;
  /** Writes objects people looked through, all of them or none. */
  createObjects?(
    objects: unknown,
    access: { change: string[]; read: string[] },
  ): Promise<{ names: string[] }>;
  /** Deletes an object with its views and menu entries; refused while something needs it. */
  deleteObject(name: string): Promise<{ deleted: string[] }>;
  /** Migration plan of the files on disk against the database; unset without a database. */
  plan?(
    /** Who asks: values are told of this tenant only; undefined: the server itself. */
    tenant: string | undefined,
  ): Promise<StudioPlan>;
  /** Records of `tenant` that break a rule of the object file with `ops` applied (faz-29/01b). */
  broken?(
    path: string,
    ops: PatchOp[],
    tenant: string,
  ): Promise<{ check: string; count: number; example: string; more?: boolean }[]>;
  /** Applies the plan; destructive steps only with `allowDestructive` (D-097). */
  apply?(opts: { allowDestructive: boolean; tenantId: string }): Promise<StudioPlan>;
}

/** A sheet as it was chosen: CSV text or the bytes of an Excel file. */
export interface SheetFile {
  name: string;
  data: string | Buffer;
}

/** A proposed object and the sheet its rows are in. */
export interface SheetObject extends Omit<ProposedObject, 'table'> {
  /** Position in the files sent. */
  file: number;
  /** Name of the sheet in an Excel file with several. */
  sheet?: string;
}

/** An answer of a preview's app, passed on as it is. */
export interface SandboxAnswer {
  status: number;
  headers: Record<string, string>;
  body: Buffer;
}

/** A migration plan (or its result) as the `db plan` / `db apply` lines. */
export interface StudioPlan {
  /** False when the spec does not load or a step is refused or fails. */
  ok: boolean;
  /** True when the database is behind the spec. */
  pending: boolean;
  /** True when this was an apply that changed the database. */
  applied: boolean;
  /** Plan steps, then refused steps and errors as `code message` lines. */
  lines: string[];
  /** e.g. `2 changes planned, 1 refused`. */
  summary: string;
}

export interface StudioOptions {
  backend: StudioBackend;
  /** Role that may use the studio (default `admin`). */
  role?: string;
  /** Called after an apply changed the database, e.g. to serve the new model (D-097). */
  onApplied?: () => Promise<void>;
  /** Called after a write that checks clean, e.g. to serve new views when no migration is due. */
  onWritten?: () => Promise<void>;
}

function body(req: FastifyRequest): Record<string, unknown> {
  const b = req.body;
  if (b === null || typeof b !== 'object' || Array.isArray(b))
    throw new ApiError('body', 'AP001', 'body must be a JSON object');
  return b as Record<string, unknown>;
}

function str(b: Record<string, unknown>, key: string): string {
  const v = b[key];
  if (typeof v !== 'string') throw new ApiError(key, 'AP001', `'${key}' must be a string`);
  return v;
}

function writeOpts(b: Record<string, unknown>): { dryRun: boolean; base?: string } {
  const base = b['base'];
  if (base !== undefined && typeof base !== 'string')
    throw new ApiError('base', 'AP001', "'base' must be the file tag string");
  return { dryRun: b['dry_run'] === true, ...(base !== undefined ? { base } : {}) };
}

function asApi(e: unknown): never {
  if (e instanceof StudioError) throw new ApiError(e.target, e.code, e.detail);
  throw e;
}

/** Registers `/_studio/*` on the authenticated API scope. */
export function studioRoutes(api: FastifyInstance, opts: StudioOptions): void {
  const role = opts.role ?? 'admin';
  const b = opts.backend;
  const written = async (r: StudioWriteResult) => {
    if (r.written && r.ok) await opts.onWritten?.();
    return r;
  };
  const noSandbox = () => new ApiError('preview', 'ST006', 'this preview is not kept any more');
  api.register(async (s) => {
    s.addHook('onRequest', async (req) => {
      if (!req.ctx.roles?.includes(role))
        throw new ApiError('studio', 'ST003', `the studio needs role '${role}'`);
      if (req.method !== 'GET' && req.method !== 'HEAD') signedIn(req, 'studio', 'the app');
    });
    s.get('/_studio/files', async () => ({ data: await b.files() }));
    s.get<{ Querystring: { path?: string } }>('/_studio/file', async (req) => {
      const path = req.query.path;
      if (!path) throw new ApiError('path', 'AP001', 'pass ?path=<file>');
      return { data: await b.read(path).catch(asApi) };
    });
    s.post('/_studio/patch', async (req) => {
      const bd = body(req);
      const ops = bd['ops'];
      if (!Array.isArray(ops) || ops.length === 0)
        throw new ApiError('ops', 'AP001', "'ops' must be a non-empty list");
      for (const op of ops as PatchOp[])
        if (
          op === null ||
          typeof op !== 'object' ||
          typeof op.at !== 'string' ||
          (op.rename !== undefined && typeof op.rename !== 'string') ||
          (op.move !== undefined && typeof op.move !== 'number')
        )
          throw new ApiError(
            'ops',
            'AP001',
            'each op needs at: "<path>" and set, remove, rename or move',
          );
      return {
        data: await written(
          await b.patch(str(bd, 'path'), ops as PatchOp[], writeOpts(bd)).catch(asApi),
        ),
      };
    });
    s.put('/_studio/file', async (req) => {
      const bd = body(req);
      return {
        data: await written(
          await b.write(str(bd, 'path'), str(bd, 'yaml'), writeOpts(bd)).catch(asApi),
        ),
      };
    });
    s.get('/_studio/check', async () => ({ data: await b.check() }));
    s.get('/_studio/model', async () => ({ data: (await b.model?.()) ?? null }));
    s.post('/_studio/preview', async (req) => {
      const bd = body(req);
      const ops = bd['ops'] ?? [];
      if (!Array.isArray(ops)) throw new ApiError('ops', 'AP001', "'ops' must be a list");
      const as = bd['as'] === undefined ? undefined : str(bd, 'as');
      return {
        data: await b.preview(str(bd, 'path'), ops as PatchOp[], str(bd, 'route'), as).catch(asApi),
      };
    });
    s.post('/_studio/sandbox', async (req) => {
      if (!b.sandbox) throw noSandbox();
      const bd = body(req);
      const ops = bd['ops'] ?? [];
      if (!Array.isArray(ops)) throw new ApiError('ops', 'AP001', "'ops' must be a list");
      const as = bd['as'] === undefined ? undefined : str(bd, 'as');
      return { data: await b.sandbox(str(bd, 'path'), ops as PatchOp[], as).catch(asApi) };
    });
    s.route<{ Params: { id: string; '*': string } }>({
      method: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      url: '/_studio/sandbox/:id/*',
      // A write is refused whatever its body is.
      onRequest: async (req) => {
        if (req.method !== 'GET' && req.method !== 'HEAD')
          throw new ApiError('preview', 'ST005', 'the preview changes nothing');
      },
      handler: async (req, reply) => {
        // The address as sent: decoding a part and coding it again could change it.
        const url = req.url.slice(req.url.indexOf(`/sandbox/${req.params.id}/`));
        const rest = url.slice(`/sandbox/${req.params.id}`.length);
        // An open stream never ends; nothing changes in a preview anyway.
        const r = /^\/_live\b/.test(rest) ? undefined : await b.sandboxGet?.(req.params.id, rest);
        if (!r) throw noSandbox();
        return reply.code(r.status).headers(r.headers).send(r.body);
      },
    });
    const noDb = () => new ApiError('database', 'ST004', 'the studio has no database to migrate');
    s.get('/_studio/plan', async (req) => {
      if (!b.plan) throw noDb();
      return { data: await b.plan(req.ctx.tenantId) };
    });
    s.post('/_studio/broken', async (req) => {
      if (!b.broken) throw noDb();
      const bd = body(req);
      const ops = bd['ops'] ?? [];
      if (!Array.isArray(ops)) throw new ApiError('ops', 'AP001', "'ops' must be a list");
      const path = str(bd, 'path');
      return { data: await b.broken(path, ops as PatchOp[], req.ctx.tenantId).catch(asApi) };
    });
    s.post('/_studio/apply', async (req) => {
      if (!b.apply) throw noDb();
      const bd = req.body === undefined || req.body === null ? {} : body(req);
      const r = await b.apply({
        allowDestructive: bd['allow_destructive'] === true,
        tenantId: req.ctx.tenantId,
      });
      if (r.applied) await opts.onApplied?.();
      return { data: r };
    });
    s.delete<{ Params: { name: string } }>('/_studio/object/:name', async (req) => {
      const r = await b.deleteObject(req.params.name).catch(asApi);
      await opts.onWritten?.();
      return { data: r };
    });
    const accessOf = (v: unknown) => {
      if (typeof v !== 'object' || !v)
        throw new ApiError('access', 'AP001', "'access' must be { change: [..], read: [..] }");
      const names = (key: string): string[] => {
        const roles = (v as Record<string, unknown>)[key] ?? [];
        if (!Array.isArray(roles) || !roles.every((r) => typeof r === 'string'))
          throw new ApiError(`access.${key}`, 'AP001', `'access.${key}' must be a list of roles`);
        return roles;
      };
      return { change: names('change'), read: names('read') };
    };
    // Sheets come as base64, like in `_import`.
    s.post('/_studio/propose', { bodyLimit: 22 * 1024 * 1024 }, async (req) => {
      const files = body(req)['files'];
      if (!b.propose || !Array.isArray(files) || !files.length || files.length > 20)
        throw new ApiError('files', 'AP001', 'files: 1 to 20 of { name, csv | xlsx (base64) }');
      const sheets = (files as Record<string, unknown>[]).map((f) => ({
        name: str(f ?? {}, 'name'),
        data: f['xlsx'] === undefined ? str(f, 'csv') : Buffer.from(str(f, 'xlsx'), 'base64'),
      }));
      return { data: await b.propose(sheets).catch(asApi) };
    });
    s.post('/_studio/objects', async (req) => {
      const bd = body(req);
      if (!b.createObjects) throw new ApiError('objects', 'ST004', 'not offered here');
      const r = await b.createObjects(bd['objects'], accessOf(bd['access'])).catch(asApi);
      await opts.onWritten?.();
      return { data: r };
    });
    s.post('/_studio/object', async (req) => {
      const bd = body(req);
      const access = bd['access'] === undefined ? undefined : accessOf(bd['access']);
      return {
        data: await written(
          await b.createObject(str(bd, 'name'), str(bd, 'fields'), access).catch(asApi),
        ),
      };
    });
  });
}
