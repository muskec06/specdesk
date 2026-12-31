// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Forms for people without an account (faz-21/04a, D-232): `GET /_forms/<name>` tells what to
 * ask, `POST /_forms/<name>` makes a record as the form's role. The answer says that it was sent
 * and nothing about the record or any other. No session is read, so a signed-in visitor sends as
 * a stranger too. A link is asked with a list (`offer`, D-280): the records its condition meets,
 * with the fields it names, and the same condition holds when the form is sent.
 */
import {
  DataError,
  HookFailure,
  parseQuery,
  readFar,
  ValidationError,
  type Ctx,
  type FileService,
  type Platform,
  type RateStore,
  type RecordService,
  type Upload,
} from '@specdesk/core';
import {
  nearOrFar,
  readsOf,
  type Field,
  type FormOffer,
  type ObjectDef,
  type PublicFormDef,
  type SpecModel,
} from '@specdesk/spec';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { body } from './auth.js';
import { acceptedLang } from './accept-language.js';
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
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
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
  'pattern',
  'pattern_message',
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
  choices: Record<string, Choice[]> = {},
) {
  const fields = form.fields.map((n) => {
    const f = def.fields.find((x) => x.name === n)!;
    const own = form.labels?.[n];
    const offer = form.offer?.[n];
    const target = offer && model.objects.find((x) => x.name === f.to);
    return {
      ...shown(f, (f.required && f.worked === undefined) || form.required.includes(n)),
      ...(own ? { label: own } : {}),
      ...(target
        ? {
            show: offer.show.map((s) => {
              const x = nearOrFar(model.objects, target, s)!;
              const { currency_field } = x;
              return { ...shown(x, false), ...(currency_field ? { currency_field } : {}) };
            }),
            choices: choices[n] ?? [],
          }
        : {}),
    };
  });
  const { bytes, files } = limits;
  // The words of the rules between what is asked, so that the page can say them in its language.
  const rules = (def.checks ?? [])
    .filter((c) => [c.field, ...readsOf(c.must)].every((n) => form.fields.includes(n)))
    .map((c) => c.message);
  return {
    name: form.name,
    label: form.label,
    ...(form.intro ? { intro: form.intro } : {}),
    ...(form.thanks ? { thanks: form.thanks } : {}),
    fields,
    ...(rules.length ? { rules } : {}),
    trap: FORM_TRAP,
    ...(model.app.languages ? { languages: model.app.languages } : {}),
    ...(model.app.timezone ? { timezone: model.app.timezone } : {}),
    ...(model.app.currency ? { currency: model.app.currency } : {}),
    ...(fields.some((f) => f.type === 'attachment') ? { limits: { bytes, files } } : {}),
  };
}

/** A linked record on offer: its id to send, and the values of the fields shown. */
export interface Choice {
  id: string;
  values: Record<string, unknown>;
}
/** The longest list; one with more needs a narrower `where`. */
export const MOST_CHOICES = 200;
/** Lists are read more often than forms are sent. */
const LIST_TIMES = { perAddress: 3, perForm: 10 };

/** The condition a picked record must meet: the form's and the field's own. */
const offerFilter = (def: ObjectDef, link: string, offer: FormOffer): string =>
  [def.fields.find((f) => f.name === link)?.filter, offer.where].filter(Boolean).join('&');

/** Values as a list sorts them: numbers and texts upwards, none last. */
function order(a: unknown, b: unknown): number {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
  const [x, y] = [Number(a), Number(b)];
  if (!Number.isNaN(x) && !Number.isNaN(y)) return x - y;
  return String(a).localeCompare(String(b));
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

  async function count(
    req: FastifyRequest,
    tenantId: string,
    name: string,
    list = false,
  ): Promise<number> {
    const t = now();
    const wait = async (key: string, l: { max: number; windowMs: number }) =>
      (await o.rates.hit(key, l.windowMs, t)) <= l.max
        ? 0
        : Math.ceil((l.windowMs - (t % l.windowMs)) / 1000);
    // An address over its limit does not use up the form's.
    const key = list ? 'form-list' : 'form';
    const times = (k: 'perAddress' | 'perForm') =>
      list ? { ...limits[k], max: limits[k].max * LIST_TIMES[k] } : limits[k];
    const own = await wait(`${key}:${addressKey(req.ip)}`, times('perAddress'));
    return own || wait(`${key}-all:${tenantId}:${name}`, times('perForm'));
  }

  /** The records on offer for each link asked, by the first day shown or else the first field. */
  async function choicesOf({ form, def, tenantId }: Asked): Promise<Record<string, Choice[]>> {
    const lists = Object.entries(form.offer ?? {}).map(async ([link, offer]) => {
      const to = def.fields.find((f) => f.name === link)!.to!;
      const target = model.objects.find((x) => x.name === to)!;
      const shownFields = offer.show.map((s) => nearOrFar(model.objects, target, s)!);
      const day = shownFields.find((f) => f.type === 'date' || f.type === 'datetime');
      const names = [
        ...new Set(
          shownFields.flatMap((f) => [f.name, ...(f.currency_field ? [f.currency_field] : [])]),
        ),
      ];
      const by = (day ?? shownFields[0]!).name;
      const own = !by.includes('.');
      const query = parseQuery(target, new URLSearchParams(offerFilter(def, link, offer)));
      if (Array.isArray(query)) throw new Error(`offer.${link}: ${query[0]!.message}`);
      // Read as the app itself: the form's role may read nothing.
      const { rows } = await o.records.list({ tenantId }, to, {
        ...query,
        ...(own ? { sort: { field: by, dir: 'asc' } } : {}),
        limit: MOST_CHOICES,
      });
      const full: Record<string, unknown>[] = await readFar(
        o.records,
        model,
        { tenantId },
        target,
        rows,
        offer.show,
      );
      // The list cannot sort over a link (`session.starts_at`).
      if (!own) full.sort((a, b) => order(a[by], b[by]));
      const list = full.map((r) => ({
        id: r['id'] as string,
        values: Object.fromEntries(names.map((n) => [n, r[n] ?? null])),
      }));
      return [link, list] as const;
    });
    return Object.fromEntries(await Promise.all(lists));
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

  const gone = (target: string): ApiIssue => ({
    target,
    code: 'DV013',
    message: 'this choice is no longer offered',
  });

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
    // One line per pick: how many conditions it missed would tell about it as well.
    const picks = new Set<string>();
    const told = all.flatMap((i) => {
      const target = field(i.target);
      if (target === undefined) return [];
      // Why a pick is refused would tell about the record picked; what a hook says is meant for them.
      if (!form.offer?.[target] || i.code === 'DV001' || e instanceof HookFailure)
        return [{ target, code: i.code, message: i.message }];
      if (picks.has(target)) return [];
      picks.add(target);
      return [gone(target)];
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

    api.get<Req>('/_forms/:name', async (req, reply) => {
      const asked = await find(req.params.name, req.query.tenant);
      const { form, def, tenantId } = asked;
      if (!form.offer) return { data: formInfo(model, form, def, limits) };
      const wait = await count(req, tenantId, form.name, true);
      if (wait) {
        reply.header('retry-after', String(wait));
        throw new ApiError('form', 'AP008', `asked for too often; retry in ${wait} s`);
      }
      return { data: formInfo(model, form, def, limits, await choicesOf(asked)) };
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
          // Only an id: a name to look up would tell whether there is such a record.
          if (form.offer?.[n] && !empty(v) && !(typeof v === 'string' && UUID.test(v)))
            issues.push(gone(n));
          else if (asks(n, false)) input[n] = v;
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
        const lang = acceptedLang(
          req.headers['accept-language'],
          model.app.languages ?? ['en', 'tr'],
        );
        const ctx: Ctx = { tenantId, roles: [form.role], ...(lang ? { lang } : {}) };
        const offers = Object.fromEntries(
          Object.entries(form.offer ?? {}).map(([n, x]) => [n, offerFilter(def, n, x)]),
        );
        try {
          if (!Object.keys(files).length)
            await o.records.insert(ctx, form.object, input, { offers });
          else if (o.files) await o.files.insert(ctx, form.object, input, files, { offers });
          else throw new Error('the server stores no files');
        } catch (e) {
          throw refusal(req, form, e);
        }
        return done();
      },
    );
  };
}
