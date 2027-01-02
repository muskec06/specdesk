// SPDX-License-Identifier: AGPL-3.0-or-later
/** What a route takes and gives, held against the fields app.yaml names (D-420). */
import { defaultValue, didYouMean, ROUTE_ROWS, type Field, type RouteDef } from '@specdesk/spec';
import { DataError } from '../data/errors.js';
import { checkValue, scaleOf, ValidationError, type FieldIssue } from '../data/validate.js';

/** A value of the address is text; this is what it says. */
function fromText(f: Field, v: unknown): unknown {
  if (typeof v !== 'string') return v;
  if (v === '') return null;
  if (f.type === 'bool') return v === 'true' ? true : v === 'false' ? false : v;
  return f.type === 'multiselect' ? v.split(',') : v;
}

/**
 * Every field of `takes`, in its form: one that was not given has its default, else null. Throws
 * DA002 for a name the route does not take, else a ValidationError with all that is wrong.
 */
export function readTakes(
  route: RouteDef,
  raw: Record<string, unknown>,
  o: { now: Date; zone?: string | undefined },
): Record<string, unknown> {
  const names = route.takes.map((f) => f.name);
  for (const k of Object.keys(raw))
    if (!names.includes(k))
      throw new DataError(`${route.name}.${k}`, 'DA002', `unknown field '${k}'`, {
        hint: names.length
          ? [didYouMean(k, names), `it takes: ${names.join(', ')}`].filter(Boolean).join('; ')
          : 'this route takes nothing',
      });
  const issues: FieldIssue[] = [];
  const out: Record<string, unknown> = {};
  for (const f of route.takes) {
    const target = `${route.name}.${f.name}`;
    const given = Object.hasOwn(raw, f.name) ? raw[f.name] : undefined;
    const sent = route.method === 'get' ? fromText(f, given) : given;
    // Nothing sent and nothing in it are the same: the function never meets null where a default is.
    const v = sent ?? defaultValue(f, o.now, o.zone);
    out[f.name] = null;
    if (v === undefined || v === null) {
      if (f.required) issues.push({ target, code: 'DV001', message: `'${f.name}' is required` });
      continue;
    }
    const [value, issue] = checkValue(f, v, target);
    if (issue) issues.push(issue);
    else out[f.name] = value;
  }
  if (issues.length) throw new ValidationError(issues);
  return out;
}

/** A number somebody worked out has more places than the field: 0.1 + 0.2. */
function rounded(f: Field, v: unknown): unknown {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString();
  if (typeof v !== 'number' || (f.type !== 'decimal' && f.type !== 'money')) return v;
  if (!Number.isFinite(v)) return v;
  return v.toFixed(scaleOf(f)).replace(/^-(?=[0.]+$)/, '');
}

/**
 * The answer as app.yaml says it. Whatever does not fit is a mistake of the function, never of who
 * asks: nothing it gives beside the named fields goes out.
 */
export function readGives(route: RouteDef, raw: unknown): unknown {
  const names = route.gives.map((f) => f.name);
  const row = (v: unknown, at: string): Record<string, unknown> => {
    if (typeof v !== 'object' || v === null || Array.isArray(v))
      throw new Error(
        `${at} is ${v === null ? 'null' : Array.isArray(v) ? 'a list' : typeof v}, not { ${names.join(', ')} }`,
      );
    const given = v as Record<string, unknown>;
    const more = Object.keys(given).find((k) => !names.includes(k) && given[k] !== undefined);
    if (more !== undefined)
      throw new Error(`${at} has '${more}', which gives: in app.yaml does not name`);
    return Object.fromEntries(
      route.gives.map((f) => {
        const value = rounded(f, given[f.name]);
        if (value === undefined || value === null) {
          if (f.required) throw new Error(`${at} has no '${f.name}', which is required`);
          return [f.name, null];
        }
        const [out, issue] = checkValue(f, value, f.name);
        if (issue) throw new Error(`${at}: ${issue.code} ${issue.message}`);
        return [f.name, out];
      }),
    );
  };
  if (!route.many) return row(raw ?? (names.length ? raw : {}), 'what it gives');
  if (!Array.isArray(raw)) throw new Error('it gives no list, as many: true in app.yaml says');
  if (raw.length > ROUTE_ROWS)
    throw new Error(`it gives ${raw.length} rows; ${ROUTE_ROWS} are the most`);
  return raw.map((v, i) => row(v, `row ${i + 1}`));
}
