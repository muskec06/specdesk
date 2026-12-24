// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Forms for people without an account (faz-21/04a, D-232): `GET /_forms/<name>` tells what to
 * ask, `POST /_forms/<name>` makes a record as the form's role. The answer says that it was sent
 * and nothing about the record or any other. No session is read, so a signed-in visitor sends as
 * a stranger too.
 */
import {
  DataError,
  HookFailure,
  ValidationError,
  type Ctx,
  type FileService,
  type Platform,
  type RateStore,
  type RecordService,
  type Upload,
} from '@specdesk/core';
import type { Field, ObjectDef, PublicFormDef, SpecModel } from '@specdesk/spec';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { body } from './auth.js';
import { ApiError, FormError, type ApiIssue } from './errors.js';

/** A field people do not see: only a program fills it in. No spec field can have this name. */
export const FORM_TRAP = '_website';
/** The part with the values as JSON when a form is sent with files (multipart/form-data). */
export const FORM_VALUES = '_values';

export interface FormLimits {
  /** Tries per address, the refused ones included. */
  perAddress: { max: number; windowMs: number };
  /** Tries per form and tenant from everybody together. */
  perForm: { max: number; windowMs: number };
  /** Bytes of one submission, all files together, and files in one field. */
  bytes: number;
  files: number;
  /** Submissions with files received at the same time, per server process. */
  uploads: number;
}
export const FORM_LIMITS: FormLimits = {
  perAddress: { max: 20, windowMs: 10 * 60_000 },
  perForm: { max: 500, windowMs: 60 * 60_000 },
  bytes: 10 * 1024 * 1024,
  files: 5,
  uploads: 20,
};
/** Time to send a submission with files. */
const UPLOAD_MS = 120_000;
/** Text of a submission without files. */
const TEXT_BYTES = 256 * 1024;

/** One counter per IPv4 address or IPv6 /64: a single line usually gets a whole /64. */
export function addressKey(ip: string): string {
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
  if (v4) return v4[1]!;
  const [head = '', tail] = ip.toLowerCase().split('%')[0]!.split('::');
  const left = head.split(':').filter(Boolean);
  const right = tail?.split(':').filter(Boolean) ?? [];
  const zeros = Array.from({ length: Math.max(0, 8 - left.length - right.length) }, () => '0');
  return [...left, ...zeros, ...right].slice(0, 4).join(':');
}

const SHOWN = [
  'name',
  'type',
  'label',
  'description',
  'default',
  'max_length',
  'format',
  'min',
  'max',
  'gt',
  'lt',
  'precision',
  'scale',
  'options',
  'accept',
  'max_size',
  'multiple',
] as const satisfies readonly (keyof Field)[];

/** A field as a stranger needs it: nothing about roles, hooks or components. */
function shown(f: Field, required: boolean): Partial<Field> {
  return {
    ...Object.fromEntries(SHOWN.flatMap((k) => (f[k] === undefined ? [] : [[k, f[k]]]))),
    required,
  };
}

/** What `GET /_forms/<name>` tells: all a page needs to show the form, and no more. */
export function formInfo(
  model: SpecModel,
  form: PublicFormDef,
  def: ObjectDef,
  limits: Pick<FormLimits, 'bytes' | 'files'> = FORM_LIMITS,
) {
  const fields = form.fields.map((n) => {
    const f = def.fields.find((x) => x.name === n)!;
    const own = form.labels?.[n];
    return { ...shown(f, f.required || form.required.includes(n)), ...(own ? { label: own } : {}) };
  });
  const { bytes, files } = limits;
  return {
    name: form.name,
    label: form.label,
    ...(form.intro ? { intro: form.intro } : {}),
    ...(form.thanks ? { thanks: form.thanks } : {}),
    fields,
    trap: FORM_TRAP,
    ...(model.app.languages ? { languages: model.app.languages } : {}),
    ...(model.app.timezone ? { timezone: model.app.timezone } : {}),
    ...(model.app.currency ? { currency: model.app.currency } : {}),
    ...(fields.some((f) => f.type === 'attachment') ? { limits: { bytes, files } } : {}),
  };
}

const empty = (v: unknown) =>
  v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);

export interface FormRouteOptions {
  model: SpecModel;
  platform: Platform;
  records: RecordService;
  files: FileService | undefined;
  rates: RateStore;
  limits?: Partial<FormLimits>;
  now?: () => number;
}

export function formRoutes(o: FormRouteOptions) {
  const limits = { ...FORM_LIMITS, ...o.limits };
  const now = o.now ?? Date.now;
  const { model } = o;
  type Asked = { form: PublicFormDef; def: ObjectDef; tenantId: string };
  type Req = { Params: { name: string }; Querystring: { tenant?: string } };

  /** The same answer for an unknown form, an unknown tenant and a missing one. */
  async function find(name: string, tenant: string | undefined): Promise<Asked> {
    const form = model.app.forms?.find((f) => f.name === name);
    const tenants = form ? await o.platform.listTenants() : [];
    const one = tenant ? tenants.find((t) => t.id === tenant) : tenants[0];
    if (!form || !one || (!tenant && tenants.length > 1))
      throw new ApiError('form', 'AP003', 'no such form');
    return { form, def: model.objects.find((x) => x.name === form.object)!, tenantId: one.id };
  }

  const found = new WeakMap<FastifyRequest, Asked>();
  /** Submissions with files being received: each may hold `bytes` in memory. */
  let uploads = 0;

  /** Seconds to wait before receiving another one; else takes a place until the answer is out. */
  function receive(req: FastifyRequest, reply: FastifyReply): number {
    if (!String(req.headers['content-type']).toLowerCase().startsWith('multipart/')) return 0;
    if (uploads >= limits.uploads) return 5;
    uploads++;
    // Sending slowly must not keep the place.
    const slow = setTimeout(() => {
      if (!req.raw.complete) req.raw.destroy();
    }, UPLOAD_MS).unref();
    let held = true;
    const release = () => {
      if (held) uploads--;
      held = false;
      clearTimeout(slow);
    };
    reply.raw.once('finish', release).once('close', release);
    return 0;
  }

  async function count(req: FastifyRequest, tenantId: string, name: string): Promise<number> {
    const t = now();
    const wait = async (key: string, l: { max: number; windowMs: number }) =>
      (await o.rates.hit(key, l.windowMs, t)) <= l.max
        ? 0
        : Math.ceil((l.windowMs - (t % l.windowMs)) / 1000);
    // An address over its limit does not use up the form's.
    const own = await wait(`form:${addressKey(req.ip)}`, limits.perAddress);
    return own || wait(`form-all:${tenantId}:${name}`, limits.perForm);
  }

  /** Values and files of a request, whichever way it was sent. */
  async function sent(req: FastifyRequest): Promise<{
    values: Record<string, unknown>;
    files: Record<string, Upload[]>;
  }> {
    if (!Buffer.isBuffer(req.body)) return { values: body(req), files: {} };
    const bad = (m: string) => new ApiError('body', 'AP001', m);
    let form: FormData;
    try {
      form = await new Response(new Uint8Array(req.body), {
        headers: { 'content-type': String(req.headers['content-type']) },
      }).formData();
    } catch {
      throw bad('the body is not valid multipart/form-data');
    }
    let values: unknown = {};
    const files: Record<string, Upload[]> = Object.create(null) as Record<string, Upload[]>;
    for (const [name, v] of form.entries()) {
      if (typeof v !== 'string') {
        // A file input left empty sends a file without a name.
        if (!v.name && !v.size) continue;
        const data = new Uint8Array(await v.arrayBuffer());
        (files[name] ??= []).push({
          name: v.name,
          type: v.type.split(';')[0]!.trim().toLowerCase(),
          data,
        });
      } else if (name === FORM_VALUES) {
        if (v.length > TEXT_BYTES) throw new ApiError('body', 'AP006', 'too much text');
        try {
          values = JSON.parse(v);
        } catch {
          throw bad(`${FORM_VALUES} is not JSON`);
        }
      } else throw bad(`'${name.slice(0, 40)}' must be a file; values go into ${FORM_VALUES}`);
    }
    if (values === null || typeof values !== 'object' || Array.isArray(values))
      throw bad(`${FORM_VALUES} must be a JSON object`);
    return { values: values as Record<string, unknown>, files };
  }

  /** What the visitor may know of why a record was refused: only about the fields asked. */
  function refusal(req: FastifyRequest, form: PublicFormDef, e: unknown): Error {
    const field = (target: string) => {
      const [object, name = ''] = target.split('.');
      return object === form.object && form.fields.includes(name) ? name : undefined;
    };
    const all: ApiIssue[] =
      e instanceof ValidationError
        ? e.issues
        : e instanceof HookFailure || (e instanceof DataError && e.code === 'DA013')
          ? [{ target: e.target, code: e.code, message: e.detail }]
          : [];
    const told = all.flatMap((i) => {
      const target = field(i.target);
      return target === undefined ? [] : [{ target, code: i.code, message: i.message }];
    });
    if (told.length) return new FormError(told);
    const refused =
      e instanceof ValidationError || e instanceof HookFailure || e instanceof DataError;
    req.log[refused ? 'warn' : 'error']({ form: form.name, err: e }, 'form not accepted');
    return refused
      ? new ApiError('form', 'AP007', 'the form could not be accepted')
      : new ApiError('form', 'AP500', 'internal error');
  }

  return async (api: FastifyInstance) => {
    // The whole body in memory, up to the limit, only in this scope.
    api.addContentTypeParser(
      'multipart/form-data',
      { parseAs: 'buffer', bodyLimit: limits.bytes },
      (_req, data, done) => done(null, data),
    );

    api.addContentTypeParser(
      'application/json',
      { parseAs: 'string', bodyLimit: TEXT_BYTES },
      api.getDefaultJsonParser('error', 'error'),
    );

    api.get<Req>('/_forms/:name', async (req) => {
      const { form, def } = await find(req.params.name, req.query.tenant);
      return { data: formInfo(model, form, def, limits) };
    });

    api.post<Req>(
      '/_forms/:name',
      {
        // Counted before the body is read.
        onRequest: async (req, reply) => {
          // Pages of other sites could make their visitors use up the limit.
          if (req.headers['sec-fetch-site'] === 'cross-site')
            throw new ApiError('form', 'AU011', 'this request came from another site');
          const asked = await find(req.params.name, req.query.tenant);
          found.set(req, asked);
          const wait = (await count(req, asked.tenantId, asked.form.name)) || receive(req, reply);
          if (!wait) return;
          reply.header('retry-after', String(wait));
          throw new ApiError('form', 'AP008', `too many forms sent; retry in ${wait} s`);
        },
      },
      async (req, reply) => {
        const { form, def, tenantId } = found.get(req)!;
        const done = () => reply.code(201).send({ data: { sent: true } });
        const { values, files } = await sent(req);
        if (!empty(values[FORM_TRAP])) {
          req.log.info({ form: form.name }, 'form dropped: hidden field filled in');
          return done();
        }
        const type = new Map(def.fields.map((f) => [f.name, f.type]));
        const asks = (n: string, file: boolean) =>
          form.fields.includes(n) && (type.get(n) === 'attachment') === file;
        const input: Record<string, unknown> = { ...form.set };
        const issues: ApiIssue[] = [];
        for (const [n, v] of Object.entries(values)) {
          if (n === FORM_TRAP) continue;
          if (asks(n, false)) input[n] = v;
          else issues.push({ target: n.slice(0, 64), code: 'AP001', message: 'not on this form' });
        }
        for (const [n, list] of Object.entries(files)) {
          if (!asks(n, true))
            issues.push({ target: n.slice(0, 64), code: 'AP001', message: 'not on this form' });
          else if (list.length > limits.files)
            issues.push({ target: n, code: 'DA013', message: `at most ${limits.files} files` });
        }
        for (const n of form.required)
          if (type.get(n) === 'attachment' ? !files[n]?.length : empty(input[n]))
            issues.push({ target: n, code: 'DV001', message: 'required' });
        if (issues.length) throw new FormError(issues.slice(0, 20));
        const ctx: Ctx = { tenantId, roles: [form.role] };
        try {
          if (!Object.keys(files).length) await o.records.insert(ctx, form.object, input);
          else if (o.files) await o.files.insert(ctx, form.object, input, files);
          else throw new Error('the server stores no files');
        } catch (e) {
          throw refusal(req, form, e);
        }
        return done();
      },
    );
  };
}
