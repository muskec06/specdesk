// SPDX-License-Identifier: AGPL-3.0-or-later

export const DATA_CODES = {
  DA001: { title: 'unknown object', hint: 'use an object name from the spec' },
  DA002: {
    title: 'unknown field',
    hint: "remove the field or check its name with 'specdesk schema'",
  },
  DA003: { title: 'record not found', hint: 'check the id; deleted records are not found' },
  DA004: { title: 'version conflict', hint: 'reload the record and apply the change again' },
  DA005: {
    title: 'invalid query',
    hint: 'filter and sort on scalar fields or id, record_name, created_at, updated_at',
  },
  DA006: { title: 'invalid id', hint: 'ids are UUIDs' },
  DA007: { title: 'unknown transition', hint: "use a transition name from the object's workflow" },
  DA011: { title: 'value required', hint: 'give a value for the field' },
  DA012: {
    title: 'linked record not found',
    hint: 'link to an existing record id of the target object',
  },
  DA013: {
    title: 'value breaks a rule',
    hint: 'check length, range or allowed options in the spec',
  },
  DA014: { title: 'value not unique', hint: 'another record already has this value' },
  DA015: { title: 'invalid value', hint: 'give a value of the field type' },
  PE001: {
    title: 'permission denied',
    hint: "the spec's permissions decide which roles may do this",
  },
} as const;
export type DataCode = keyof typeof DATA_CODES;

/** A data-layer error located at `object.field` (or `object` / `object.table[i].field`). */
export class DataError extends Error {
  constructor(
    readonly target: string,
    readonly code: DataCode,
    readonly detail: string,
    private readonly opts: { hint?: string } = {},
  ) {
    super(`${target} ${code} ${detail}`);
    this.name = 'DataError';
  }

  get hint(): string {
    return this.opts.hint ?? DATA_CODES[this.code].hint;
  }

  /** `target CODE message` plus an indented hint line. */
  format(): string {
    return `${this.message}\n  hint: ${this.hint}`;
  }
}
