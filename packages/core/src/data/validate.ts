// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  checkText,
  defaultValue,
  didYouMean,
  fits,
  isFileRef,
  type Field,
  type ObjectDef,
} from '@specdesk/spec';
import { DataError } from './errors.js';
import { isUuid, uuidv7 } from './uuid.js';

export const VALIDATION_CODES = {
  DV001: { title: 'value required', hint: 'give a value; required fields cannot be empty' },
  DV002: { title: 'wrong value type', hint: 'give a value of the field type' },
  DV003: { title: 'text too long', hint: 'shorten the text to max_length' },
  DV004: { title: 'value too small', hint: 'give a value >= min' },
  DV005: { title: 'value too large', hint: 'give a value <= max' },
  DV006: { title: 'not an option', hint: 'use one of the select options' },
  DV007: { title: 'invalid format', hint: 'give a valid email, phone number or http(s) URL' },
  DV008: {
    title: 'too many digits',
    hint: 'round to the allowed decimal places or use a smaller number',
  },
  DV009: {
    title: 'field cannot be set',
    hint: 'readonly and computed fields are set by the platform, one with write by the roles named there',
  },
  DV010: {
    title: 'linked record not found',
    hint: 'link to an existing record of the same tenant',
  },
  DV011: { title: 'table needs rows', hint: 'add at least one row' },
  DV012: {
    title: 'invalid date',
    hint: 'a date is 2026-01-31, a time 2026-01-31T09:30Z or with an offset; specdesk data takes 2026-01-31T09:30 on the clock of the app too',
  },
  DV013: {
    title: 'linked record not allowed',
    hint: "pick a record that matches the link field's filter",
  },
  DV014: {
    title: 'changes only through transitions',
    hint: "run a workflow transition: POST /<object>/<id>/_transition/<name>, in a hook or job ctx.records.transition('<object>', id, '<name>')",
  },
  DV015: {
    title: 'transition not from this state',
    hint: 'list allowed ones with GET /<object>/<id>/_transitions',
  },
  DV016: {
    title: 'transition condition not met',
    hint: "change the record so the transition's if holds",
  },
  DV017: {
    title: 'field required for transition',
    hint: 'fill the field, then run the transition again',
  },
  DV018: {
    title: 'files are uploaded, not written',
    hint: 'upload with POST /api/v1/<object>/<id>/files/<field>',
  },
  DV019: {
    title: 'no record with this key',
    hint: 'give the id, record name, title or a unique field value of an existing record',
  },
  DV020: {
    title: 'key matches several records',
    hint: 'give the id or a unique field value',
  },
  DV021: { title: 'value not above the bound', hint: 'give a value > gt' },
  DV022: { title: 'value not below the bound', hint: 'give a value < lt' },
  DV023: {
    title: 'value taken since the delete',
    hint: 'change that record first, then restore this one',
  },
  DV024: { title: 'linked record deleted', hint: 'restore the linked record first' },
  DV025: {
    title: 'record under itself',
    hint: 'pick a parent that is not below this record (a tree view uses the field)',
  },
  DV026: {
    title: 'another correction since',
    hint: 'delete the corrected record that took its place first',
  },
  DV028: {
    title: 'over a limit of a linked record or of this one',
    hint: 'the message names the record and its limit or rule: change that one first, or give this one another value',
  },
  DV029: {
    title: 'a rule of the object is broken',
    hint: 'change one of the values it compares, see checks in the object file',
  },
  DV030: {
    title: 'text does not fit the pattern',
    hint: 'see pattern of the field in the object file',
  },
  DV031: {
    title: 'needs a second person',
    hint: 'somebody who did not prepare the record runs it, see not_by of the transition',
  },
  DV027: { title: 'waits for others', hint: 'somebody else has to approve it, see _transitions' },
} as const;
export type ValidationCode = keyof typeof VALIDATION_CODES;

export interface FieldIssue {
  /** `object.field` or `object.table[i].field` */
  target: string;
  code: ValidationCode;
  message: string;
}

export function formatFieldIssue(i: FieldIssue): string {
  return `${i.target} ${i.code} ${i.message}\n  hint: ${VALIDATION_CODES[i.code].hint}`;
}

/** All problems of one write, reported together so the caller can fix them in one go. */
export class ValidationError extends Error {
  constructor(readonly issues: FieldIssue[]) {
    super(issues.map((i) => `${i.target} ${i.code} ${i.message}`).join('\n'));
    this.name = 'ValidationError';
  }

  format(): string {
    return this.issues.map(formatFieldIssue).join('\n');
  }
}

/** A link value to check against the database (same tenant, not deleted). */
export interface LinkRef {
  target: string;
  object: string;
  id: string;
  /** The link field's filter (D-058), enforced on save (D-067). */
  filter?: string;
  /** On offer to anybody (D-280): found whoever asks, and must still meet this condition. */
  offered?: string;
  /** The values written beside the link (a child row, else the record), for `{field}` (D-194). */
  row?: Record<string, unknown>;
}

export interface Validated {
  values: Record<string, unknown>;
  issues: FieldIssue[];
  links: LinkRef[];
}

export interface WriteOptions {
  /** Update: over the newest state, whatever its version (hooks, faz-21/04c). */
  latest?: boolean;
  /** Update: one that would change nothing is taken back, and the record is returned as it was. */
  keepSame?: boolean;
  /** Platform writes (hooks, workflow) may set readonly fields. */
  system?: boolean;
  /** Clock for defaults (tests). */
  now?: Date;
  /** Set by the workflow runtime: the only writer of the workflow field (D-073). */
  transition?: boolean;
  /** Update of a locked record (D-253), by the transition that needs these values. */
  unlock?: boolean;
  /** Insert by a public form: links picked from its `offer`, with the condition of each ('' = all). */
  offers?: Readonly<Record<string, string>>;
  /**
   * Insert of a row from an old database (faz-31/02): the id computed for it, which the caller
   * knows to be free, and the state it was in, which no transition can give it.
   */
  moved?: {
    id?: string;
    state?: string;
    /** Fields only the platform sets may be given, as an admin brings them along (faz-44/02). */
    readonly?: boolean;
  };
  /** Set by the file service: the only writer of attachment fields besides `system` (D-103). */
  files?: boolean;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;
const NUMBER_RE = /^-?(\d+)(?:\.(\d+))?$/;
const FORMATS = {
  // Dots only between the parts of the domain: linear on any text (D-233).
  email: /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/,
  phone: /^\+?[0-9][0-9 ()./-]{3,24}$/,
  url: /^https?:\/\/[^\s]+$/,
} as const;

/** Longest text looked at as a number: far above any that can be stored. */
const NUMBER_CHARS = 100;
/** Longest email address there is (RFC 5321). */
const EMAIL_CHARS = 254;

const MONEY = { precision: 18, scale: 4 };
const DECIMAL = { precision: 18, scale: 6 };
/** Decimal places of a number field. */
export const scaleOf = (f: Field): number =>
  f.type === 'money' ? MONEY.scale : (f.scale ?? DECIMAL.scale);

function validDate(s: string): boolean {
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return (
    d.getUTCFullYear() >= 1 &&
    d.getUTCFullYear() === Number(m[1]) &&
    d.getUTCMonth() + 1 === Number(m[2]) &&
    d.getUTCDate() === Number(m[3])
  );
}

/** A text without a pattern fits, and so does an empty one. */
export const fitsPattern = (f: Field, v: unknown): boolean =>
  f.pattern === undefined || typeof v !== 'string' || v === '' || fits(f.pattern, v) === 'yes';
/** What the app says about a text that does not fit. */
export const patternText = (f: Field): string =>
  f.pattern_message ? checkText({ message: f.pattern_message }) : `'${f.name}' does not fit`;

/**
 * Checks and normalizes one value. Returns [value, issue?]; numbers stay exact
 * (decimal/money as strings), datetimes become ISO UTC strings.
 */
export function checkValue(f: Field, v: unknown, target: string): [unknown, FieldIssue?] {
  const bad = (code: ValidationCode, message: string): [unknown, FieldIssue] => [
    v,
    { target, code, message },
  ];
  const typeErr = (want: string) =>
    bad('DV002', `'${f.name}' must be ${want}, got ${v === null ? 'null' : typeof v}`);
  switch (f.type) {
    case 'text':
    case 'longtext':
    case 'select': {
      if (typeof v !== 'string') return typeErr('text');
      if (f.type === 'select' && !f.options?.some((o) => o.value === v)) {
        return bad(
          'DV006',
          `'${v}' is not an option of '${f.name}' (${f.options?.map((o) => o.value).join('|')})`,
        );
      }
      if (v.includes('\0'))
        return bad('DV007', `'${f.name}' has a character that cannot be stored`);
      if (f.required && v.trim() === '') return bad('DV001', `'${f.name}' is required`);
      if (f.max_length !== undefined && [...v].length > f.max_length) {
        return bad('DV003', `'${f.name}' has ${[...v].length} characters, max ${f.max_length}`);
      }
      const tooLong = f.format === 'email' && v.length > EMAIL_CHARS;
      if (
        f.format &&
        f.format !== 'percent' &&
        v !== '' &&
        (tooLong || !FORMATS[f.format].test(v))
      ) {
        return bad('DV007', `'${f.name}' is not a valid ${f.format}`);
      }
      if (!fitsPattern(f, v)) return bad('DV030', patternText(f));
      return [v];
    }
    case 'multiselect': {
      if (!Array.isArray(v) || !v.every((x) => typeof x === 'string'))
        return typeErr('a list of options');
      const values = (f.options ?? []).map((o) => o.value);
      const wrong = v.find((x) => !values.includes(x));
      if (wrong !== undefined)
        return bad('DV006', `'${wrong}' is not an option of '${f.name}' (${values.join('|')})`);
      if (f.required && !v.length) return bad('DV001', `'${f.name}' is required`);
      // One form per choice: options in their order, each once; none is no value.
      return [v.length ? values.filter((x) => v.includes(x)) : null];
    }
    case 'int':
    case 'decimal':
    case 'money': {
      const text =
        typeof v === 'number' && Number.isFinite(v)
          ? String(v)
          : typeof v === 'string'
            ? v.trim()
            : undefined;
      const m = text === undefined ? null : NUMBER_RE.exec(text);
      if (!m || text === undefined) return typeErr('a number');
      if (text.length > NUMBER_CHARS) return bad('DV005', `'${f.name}' is too long`);
      if (f.type === 'int' && m[2] !== undefined) return typeErr('a whole number');
      if (f.type !== 'int') {
        const { precision, scale } =
          f.type === 'money'
            ? MONEY
            : { precision: f.precision ?? DECIMAL.precision, scale: f.scale ?? DECIMAL.scale };
        const decimals = (m[2] ?? '').replace(/0+$/, '').length;
        const whole = m[1]!.replace(/^0+(?=\d)/, '').length;
        if (decimals > scale) return bad('DV008', `'${f.name}' allows ${scale} decimal places`);
        if (whole > precision - scale)
          return bad('DV008', `'${f.name}' allows ${precision - scale} digits before the point`);
      }
      const n = Number(text);
      if (f.type === 'int' && !Number.isSafeInteger(n))
        return bad('DV005', `'${f.name}' is too large`);
      if (f.min !== undefined && n < f.min)
        return bad('DV004', `'${f.name}' is ${text}, min ${f.min}`);
      if (f.max !== undefined && n > f.max)
        return bad('DV005', `'${f.name}' is ${text}, max ${f.max}`);
      if (f.gt !== undefined && !(n > f.gt))
        return bad('DV021', `'${f.name}' is ${text}, must be above ${f.gt}`);
      if (f.lt !== undefined && !(n < f.lt))
        return bad('DV022', `'${f.name}' is ${text}, must be below ${f.lt}`);
      return [f.type === 'int' ? n : text];
    }
    case 'bool':
      return typeof v === 'boolean' ? [v] : typeErr('true or false');
    case 'date':
      if (typeof v !== 'string') return typeErr('a date text');
      return validDate(v) ? [v] : bad('DV012', `'${f.name}' is not a valid date: '${v}'`);
    case 'datetime': {
      if (typeof v !== 'string') return typeErr('a datetime text');
      const d = new Date(v);
      const year = d.getUTCFullYear(); // the time zone can move it out of the range
      if (!DATETIME_RE.test(v) || !(year >= 1 && year <= 9999) || !validDate(v.slice(0, 10))) {
        return bad('DV012', `'${f.name}' is not a valid datetime: '${v}'`);
      }
      return [d.toISOString()];
    }
    case 'link':
      return isUuid(v) ? [v] : typeErr('a record id');
    case 'attachment':
      return (f.multiple ? Array.isArray(v) && v.every(isFileRef) : isFileRef(v))
        ? [v]
        : typeErr(f.multiple ? 'a list of files' : 'a file');
    case 'table':
      return [v];
  }
}

/** What the record service fills when it is empty, and asks for afterwards. */
const later = (f: Field): boolean => f.fetch !== undefined || f.worked !== undefined;

/** A field nobody writes by hand that a record under way has all the same: when it was finished. */
export const broughtAlong = (f: Field): boolean =>
  f.readonly &&
  f.computed === undefined &&
  !f.rollup &&
  !f.live &&
  f.worked === undefined &&
  f.type !== 'attachment' &&
  f.type !== 'table';

function checkFields(
  fields: readonly Field[],
  input: Record<string, unknown>,
  prefix: string,
  mode: 'insert' | 'update',
  opts: WriteOptions,
  out: Validated,
  values: Record<string, unknown>,
  zone: string | undefined,
): void {
  const now = opts.now ?? new Date();
  for (const f of fields) {
    const target = `${prefix}.${f.name}`;
    const given = Object.hasOwn(input, f.name);
    let v = input[f.name];
    if (
      given &&
      (f.computed !== undefined ||
        (f.readonly && !opts.system && !(opts.moved?.readonly && broughtAlong(f))))
    ) {
      out.issues.push({
        target,
        code: 'DV009',
        message: `'${f.name}' is ${f.computed !== undefined ? 'computed' : 'readonly'}`,
      });
      continue;
    }
    if (given && f.type === 'attachment' && !opts.files && !opts.system) {
      out.issues.push({
        target,
        code: 'DV018',
        message: `'${f.name}' is an attachment; upload files instead of writing the value`,
      });
      continue;
    }
    if (!given) {
      if (mode === 'update') continue;
      v = defaultValue(f, now, zone);
      if (v === undefined) {
        // Fetched fields are checked after the fetch (records service).
        if (f.required && f.computed === undefined && !later(f)) {
          out.issues.push({
            target,
            code: f.type === 'table' ? 'DV011' : 'DV001',
            message:
              f.type === 'table' ? `'${f.name}' needs at least one row` : `'${f.name}' is required`,
          });
        }
        continue;
      }
    }
    if (v === null || v === undefined) {
      if (f.required && !later(f))
        out.issues.push({ target, code: 'DV001', message: `'${f.name}' is required` });
      else values[f.name] = null;
      continue;
    }
    if (f.type === 'table') {
      if (!Array.isArray(v)) {
        out.issues.push({ target, code: 'DV002', message: `'${f.name}' must be a list of rows` });
        continue;
      }
      if (f.required && v.length === 0) {
        out.issues.push({ target, code: 'DV011', message: `'${f.name}' needs at least one row` });
      }
      values[f.name] = v.map((row: unknown, i) => {
        const r = (typeof row === 'object' && row !== null ? row : {}) as Record<string, unknown>;
        const rowValues: Record<string, unknown> = {};
        if (r['id'] !== undefined) rowValues['id'] = r['id'];
        for (const k of Object.keys(r))
          if (k !== 'id' && k !== 'idx' && !f.fields?.some((c) => c.name === k))
            rowValues[k] = r[k];
        checkFields(
          f.fields ?? [],
          r,
          `${prefix}.${f.name}[${i}]`,
          'insert',
          opts,
          out,
          rowValues,
          zone,
        );
        return rowValues;
      });
      continue;
    }
    const [norm, issue] = checkValue(f, v, target);
    if (issue) out.issues.push(issue);
    else {
      values[f.name] = norm;
      if (f.type === 'link')
        out.links.push({
          target,
          object: f.to!,
          id: norm as string,
          ...(f.filter === undefined ? {} : { filter: f.filter, row: values }),
        });
    }
  }
}

/**
 * Validates a write against the object's spec. Insert applies defaults and requires
 * required fields; update checks only the given fields. Unknown keys are passed
 * through untouched (the record service rejects them).
 */
export function validateRecord(
  object: ObjectDef,
  input: Record<string, unknown>,
  mode: 'insert' | 'update',
  opts: WriteOptions = {},
): Validated {
  const out: Validated = { values: {}, issues: [], links: [] };
  const wf = object.workflow?.field;
  if (wf !== undefined && Object.hasOwn(input, wf) && !opts.transition) {
    const steps = object.workflow!.transitions;
    const step = steps.find((t) => t.to === input[wf]) ?? steps[0];
    out.issues.push({
      target: `${object.name}.${wf}`,
      code: 'DV014',
      message: `'${wf}' changes only through transitions (${steps.map((t) => t.name).join(', ')})${
        opts.system && step ? `: ctx.records.transition('${object.name}', id, '${step.name}')` : ''
      }`,
    });
    input = Object.fromEntries(Object.entries(input).filter(([k]) => k !== wf));
  }
  const known = new Set(object.fields.map((f) => f.name));
  for (const k of Object.keys(input)) if (!known.has(k)) out.values[k] = input[k];
  checkFields(object.fields, input, object.name, mode, opts, out, out.values, object.timezone);
  return out;
}

/**
 * Checks input against the spec alone, before it is stored for later (a proposal, faz-17/01):
 * throws DA002 for the first unknown field, else a ValidationError with every issue. Whether
 * links exist is left to the write itself; a link may still be a key (D-135 looks it up then).
 */
export function checkInput(
  def: ObjectDef,
  input: Record<string, unknown>,
  mode: 'insert' | 'update',
): void {
  const placeholder = uuidv7();
  const keyed = (
    fields: readonly Field[],
    row: Record<string, unknown>,
    at: string,
    sub = false,
  ) => {
    const out: Record<string, unknown> = { ...row };
    for (const [k, v] of Object.entries(row)) {
      if (sub && (k === 'id' || k === 'idx')) continue;
      const f = fields.find((x) => x.name === k);
      if (!f) {
        const names = fields
          .filter((x) => !x.readonly && x.computed === undefined && x.type !== 'attachment')
          .map((x) => x.name);
        const guess = didYouMean(k, names);
        throw new DataError(`${at}.${k}`, 'DA002', `unknown field '${k}'`, {
          hint: `${guess ? `${guess} ` : ''}fields: ${names.join(', ')}`,
        });
      }
      if (f.type === 'link' && typeof v === 'string' && v.trim() && f.to !== 'user')
        out[k] = placeholder;
      if (f.type === 'table' && Array.isArray(v))
        out[k] = v.map((r: unknown, i) => {
          const at2 = `${at}.${k}[${i}]`;
          if (typeof r !== 'object' || r === null || Array.isArray(r))
            throw new DataError(at2, 'DA015', 'a row must be an object of field values');
          return keyed(f.fields ?? [], r as Record<string, unknown>, at2, true);
        });
    }
    return out;
  };
  const { issues } = validateRecord(def, keyed(def.fields, input, def.name), mode);
  if (issues.length) throw new ValidationError(issues);
}
