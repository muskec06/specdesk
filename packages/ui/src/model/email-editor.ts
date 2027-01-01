// SPDX-License-Identifier: AGPL-3.0-or-later
/** Studio: emails to people outside that go by themselves (`emails`, D-277), as rows and ops. */
import type { SpecModel } from '@specdesk/spec/browser';
import { isMap, parseDocument } from 'yaml';
import {
  farRows,
  nameFrom,
  readNoticeText,
  type FieldRow,
  type NoticeText,
  type PatchOp,
} from './object-editor.js';

/** `when`: `create`, `before` or `after` a date, or `on` a transition. */
export interface EmailRow {
  name: string;
  when: 'create' | 'on' | 'before' | 'after';
  on: string;
  date: string;
  days: number;
  where: string;
  to: string[];
  /** The field that says the language; '' when none does. */
  lang: string;
  subject: NoticeText;
  text: NoticeText;
  print: string;
}
export const EMAIL_SETTINGS = [
  'on',
  'date',
  'before',
  'after',
  'where',
  'to',
  'lang',
  'subject',
  'text',
  'print',
] as const;

const str = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? `${v}` : '');

export function emailsOf(text: string): EmailRow[] {
  const map = parseDocument(text).get('emails', true);
  if (!isMap(map)) return [];
  return Object.entries(map.toJSON() as Record<string, Record<string, unknown> | null>).map(
    ([name, e]) => {
      const on = str(e?.['on']);
      return {
        name,
        when:
          on === 'create'
            ? 'create'
            : on || e?.['date'] === undefined
              ? 'on'
              : e['after'] === undefined
                ? 'before'
                : 'after',
        on: on === 'create' ? '' : on,
        date: str(e?.['date']),
        days: Number(e?.['after'] ?? e?.['before'] ?? 0),
        where: str(e?.['where']),
        to: [e?.['to'] ?? []].flat().map(str).filter(Boolean),
        lang: str(e?.['lang']),
        subject: readNoticeText(e?.['subject']),
        text: readNoticeText(e?.['text']),
        print: str(e?.['print']),
      };
    },
  );
}

const trimmed = (x: NoticeText): NoticeText => (typeof x === 'string' ? x.trim() : x);

/** Ops for one email; without `next` it goes, and the last one takes the key along. */
export function emailOps(all: EmailRow[], name: string, next?: EmailRow): PatchOp[] {
  if (!next) return [{ at: all.length > 1 ? `emails.${name}` : 'emails', remove: true }];
  const dated = next.when === 'before' || next.when === 'after';
  const set = {
    ...(dated
      ? { date: next.date, [next.when]: next.days }
      : { on: next.when === 'create' ? 'create' : next.on }),
    ...(next.where.trim() ? { where: next.where.trim() } : {}),
    to: next.to.length === 1 ? next.to[0]! : next.to,
    ...(next.lang ? { lang: next.lang } : {}),
    subject: trimmed(next.subject),
    text: trimmed(next.text),
    ...(next.print ? { print: next.print } : {}),
  };
  return [all.length ? { at: `emails.${name}`, set } : { at: 'emails', set: { [name]: set } }];
}

/** Another name: admins and the activity read it. Nothing when it is taken or no name. */
export function emailNameOps(all: EmailRow[], name: string, label: string): PatchOp[] {
  const next = nameFrom(label);
  return !next || all.some((e) => e.name === next) ? [] : [{ at: `emails.${name}`, rename: next }];
}

/** A new email after the first step that has none, or for a new record. */
export function newEmail(
  all: EmailRow[],
  to: string,
  transitions: string[],
  words: { subject: string; text: string },
): EmailRow {
  const on = transitions.find((x) => !all.some((e) => e.on === x)) ?? '';
  const base = on || 'new_record';
  let name = base;
  for (let i = 2; all.some((e) => e.name === name); i++) name = `${base}_${i}`;
  return {
    name,
    when: on ? 'on' : 'create',
    on,
    date: '',
    days: 0,
    where: '',
    to: [to],
    lang: '',
    print: '',
    ...words,
  };
}

/** Text fields an address can come from, of the record and of those it links to; mail first. */
export function addressFields(
  rows: Pick<FieldRow, 'name' | 'type' | 'settings'>[],
  model: SpecModel,
): string[] {
  const own = rows.filter((r) => r.type === 'text').map((r) => r.name);
  const linked = farRows(
    rows
      .filter((r) => r.type === 'link')
      .map((r) => ({ name: r.name, to: r.settings['to'] ?? '', text: '' })),
    model.objects,
    'en',
  )
    .filter((f) => f.field.type === 'text')
    .map((f) => f.ref);
  return [...own, ...linked].sort((a, b) => Number(/mail/.test(b)) - Number(/mail/.test(a)));
}

/** Fields that can say the language of the reader: a select with `en` or `tr` among its options. */
export function languageFields(
  rows: Pick<FieldRow, 'name' | 'type' | 'settings'>[],
  model: SpecModel,
): string[] {
  const says = (options: readonly string[]) => options.some((x) => x === 'en' || x === 'tr');
  return [
    ...rows
      .filter((r) => r.type === 'select' && says((r.settings['options'] ?? '').split('|')))
      .map((r) => r.name),
    ...farRows(
      rows
        .filter((r) => r.type === 'link')
        .map((r) => ({ name: r.name, to: r.settings['to'] ?? '', text: '' })),
      model.objects,
      'en',
    )
      .filter((f) => says(f.field.options?.map((o) => o.value) ?? []))
      .map((f) => f.ref),
  ];
}

/** The emails follow a field that is renamed; one that loses its address or date goes. */
export function followEmails(all: EmailRow[], ops: PatchOp[]): PatchOp[] {
  const out: PatchOp[] = [];
  let rows = all;
  for (const op of ops) {
    const field = /^fields\.([a-z0-9_]+)$/.exec(op.at)?.[1];
    if (field === undefined || (!op.rename && !op.remove)) continue;
    for (const e of rows) {
      const next = op.rename ? renamed(e, field, op.rename) : without(e, field);
      if (next && JSON.stringify(next) === JSON.stringify(e)) continue;
      out.push(...emailOps(rows, e.name, next));
      rows = next ? rows.map((x) => (x === e ? next : x)) : rows.filter((x) => x !== e);
    }
  }
  return out;
}

function renamed(e: EmailRow, field: string, to: string): EmailRow {
  const ref = (r: string) => (r.split('.')[0] === field ? to + r.slice(field.length) : r);
  const one = (s: string) => s.replace(/\{([a-z0-9_.]+)\}/g, (_, r: string) => `{${ref(r)}}`);
  const text = (x: NoticeText): NoticeText =>
    typeof x === 'string'
      ? one(x)
      : Object.fromEntries(Object.entries(x).map(([k, v]) => [k, one(v)]));
  return {
    ...e,
    date: ref(e.date),
    to: e.to.map(ref),
    lang: ref(e.lang),
    subject: text(e.subject),
    text: text(e.text),
    where: e.where
      .split('&')
      .map((x) => (new RegExp(`^${field}(?=[=[])`).test(x) ? to + x.slice(field.length) : x))
      .join('&'),
  };
}

/** Words that name the field stay: the check says where. */
function without(e: EmailRow, field: string): EmailRow | undefined {
  const to = e.to.filter((r) => r.split('.')[0] !== field);
  return to.length && !(e.date === field && (e.when === 'before' || e.when === 'after'))
    ? { ...e, to, lang: e.lang.split('.')[0] === field ? '' : e.lang }
    : undefined;
}
