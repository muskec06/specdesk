// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The message a record leaves with (faz-25/05): addresses, subject and text from the `send` of a
 * print view, filled with what the person may see; they read and change it before it goes.
 */
import { SEND_REF, SEND_TO_MAX, type PrintViewDef, type SpecModel } from '@specdesk/spec/browser';
import { label, type Lang } from '../i18n.js';
import { formatValue } from './format.js';
import { printViews } from './print.js';
import type { DataSource, DocLike, Organisation } from './source.js';
import { fieldOf, fmtOf, linkTargets, loadTitles, objectDef, type ViewOptions } from './views.js';

type SendView = PrintViewDef & { send: NonNullable<PrintViewDef['send']> };

export interface MessageDraft {
  object: string;
  view: string;
  lang: Lang;
  recordName: string;
  to: string[];
  subject: string;
  text: string;
  /** Name of the attached PDF. */
  file: string;
  version: number;
}

/** Print views of an object that can go out by email. */
export const sendViews = (model: SpecModel, object: string): SendView[] =>
  printViews(model, object).filter((v): v is SendView => v.send !== undefined);

/** The addresses in a text field: people separate them with commas, semicolons or blanks. */
export const addressesIn = (text: string): string[] => [
  ...new Set(text.split(/[\s,;]+/).filter(Boolean)),
];

/** The message for record `id`; undefined when the record is hidden or no view can send it. */
export async function loadMessage(
  source: DataSource,
  model: SpecModel,
  object: string,
  id: string,
  view: string | undefined,
  o: ViewOptions,
): Promise<MessageDraft | undefined> {
  const spec = sendViews(model, object).find((v) => !view || v.name === view);
  if (!spec) return undefined;
  const { send } = spec;
  const def = objectDef(model, object);
  const subject = send.subject && label(send.subject, o.lang);
  const text = send.text && label(send.text, o.lang);
  const m = await fillMessage(source, model, object, id, { to: send.to, subject, text }, o);
  if (!m) return undefined;
  return {
    object,
    view: spec.name,
    lang: o.lang,
    recordName: m.recordName,
    to: m.to,
    subject: subject ? m.subject : `${label(spec.title ?? def.label, o.lang)} ${m.recordName}`,
    text: m.text,
    file: `${m.recordName}.pdf`,
    version: m.version,
  };
}

/** Addresses, subject and text with the values of record `id`; undefined when it is hidden. */
export async function fillMessage(
  source: DataSource,
  model: SpecModel,
  object: string,
  id: string,
  send: { to: string[]; subject?: string | undefined; text?: string | undefined },
  o: ViewOptions,
): Promise<
  { recordName: string; to: string[]; subject: string; text: string; version: number } | undefined
> {
  const def = objectDef(model, object);
  const doc = await source.get(object, id);
  if (!doc) return undefined;
  const refs = [
    ...send.to,
    ...[send.subject, send.text].flatMap((x) =>
      x ? [...x.matchAll(SEND_REF)].map((m) => m[1]!) : [],
    ),
  ];
  // Records behind the links the templates go through; one the person cannot read stays empty.
  const linked = new Map<string, DocLike | undefined>();
  for (const name of new Set(refs.filter((r) => r.includes('.')).map((r) => r.split('.')[0]!))) {
    const f = def.fields.find((x) => x.name === name);
    const target = doc[name];
    if (f?.to && typeof target === 'string')
      linked.set(name, await source.get(f.to, target).catch(() => undefined));
  }
  const own: Organisation | undefined = refs.some((r) => r.startsWith('company.'))
    ? await source.organisation?.()
    : undefined;
  const fmt = fmtOf(model, o, await loadTitles(source, model, linkTargets(def, [doc])));
  const value = (ref: string): string => {
    const [first = '', field] = ref.split('.');
    if (field === undefined) return formatValue(fieldOf(def, first, o.lang), doc[first], fmt, doc);
    if (first === 'company') {
      const from = (own?.filled ? own : model.app.company) as Record<string, unknown> | undefined;
      return String(from?.[field] ?? (field === 'name' ? own?.name : undefined) ?? '');
    }
    const other = linked.get(first);
    const to = def.fields.find((x) => x.name === first)?.to;
    if (!other || !to) return '';
    return formatValue(fieldOf(objectDef(model, to), field, o.lang), other[field], fmt, other);
  };
  const fill = (text: string) => text.replace(SEND_REF, (_, ref: string) => value(ref));
  return {
    recordName: String(doc.record_name ?? doc.id),
    to: [...new Set(send.to.flatMap((r) => addressesIn(value(r))))].slice(0, SEND_TO_MAX),
    subject: fill(send.subject ?? '')
      .replace(/\s+/g, ' ')
      .trim(),
    text: fill(send.text ?? '').trim(),
    version: Number(doc['version']),
  };
}
