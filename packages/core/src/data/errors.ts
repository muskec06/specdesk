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
  DA017: {
    title: 'cannot be corrected',
    hint: "the object's workflow.amend says from which states and by whom",
  },
  DA018: {
    title: 'replaced record',
    hint: 'work on the corrected record that took its place',
  },
  DA019: {
    title: 'locked record',
    hint: "workflow.locked names this state: run a transition out of it, or correct the record with '_amend'",
  },
  DA020: {
    title: 'key used before',
    hint: 'the record it made was deleted or is not yours; send a new Idempotency-Key',
  },
  DA021: {
    title: 'import cannot be taken back',
    hint: 'its records must be as the import left them; correct the ones that changed by hand',
  },
  DA022: {
    title: 'too many rows for one file',
    hint: 'filter the list, or export it as CSV',
  },
  DA023: {
    title: 'signal value not taken',
    hint: 'the message says what is wrong with it; specdesk schema signals',
  },
  DA024: {
    title: 'code too fine for the label printer',
    hint: 'its bars or squares would be under what a reader takes: a printer of 300 dpi, a larger label, or a shorter text',
  },
  DA025: {
    title: 'other records need it',
    hint: 'delete or relink those first; with belongs: true on their link they go along',
  },
  DA011: { title: 'value required', hint: 'give a value for the field' },
  DA012: {
    title: 'linked record not found',
    hint: 'link to an existing record id of the target object',
  },
  DA013: {
    title: 'value breaks a rule',
    hint: 'check length, range or allowed options in the spec',
  },
  DA014: {
    title: 'value not unique',
    hint: 'another record already has this value, or these values together',
  },
  DA015: { title: 'invalid value', hint: 'give a value of the field type' },
  DA016: {
    title: 'no exchange rate',
    hint: 'add the rate of that currency for that day or an earlier one',
  },
  IM001: { title: 'unknown column', hint: 'name a field (or its label) in the header row' },
  IM002: {
    title: 'column cannot be imported',
    hint: 'child tables are not imported; leave the column out',
  },
  IM003: { title: 'cannot read value', hint: 'write the value as the export does' },
  IM004: {
    title: 'linked record not found',
    hint: 'use the id or the exact title of an existing record',
  },
  IM005: { title: 'link title is not unique', hint: 'use the record id instead of the title' },
  IM006: {
    title: 'bad CSV',
    hint: 'one header row, then one row per record; quote cells with , or "',
  },
  IM008: {
    title: 'Excel file not taken',
    hint: 'plain values on the first sheet of an .xlsx file: no formulas, macros or links to files',
  },
  IM007: {
    title: 'bad upsert key',
    hint: 'upsert by record_name or a unique field, with a value in every row',
  },
  PE001: {
    title: 'permission denied',
    hint: "the spec's permissions decide which roles may do this",
  },
  PE002: {
    title: 'outside the key limits',
    hint: 'the integration key lists the objects it may read and write; issue one with more',
  },
  PE004: {
    title: 'outside your rows',
    hint: "a record you write must meet your permission's where rule",
  },
  PE003: {
    title: 'agents only propose',
    hint: 'send the change as a proposal (POST /_proposals); a person approves it',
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
