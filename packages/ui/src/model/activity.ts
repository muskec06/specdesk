// SPDX-License-Identifier: AGPL-3.0-or-later
/** The activity timeline as screens show it (faz-15/03b). */
import { humanize, type SpecModel } from '@specdesk/spec/browser';
import { label, t } from '../i18n.js';
import { formatValue } from './format.js';
import { stepName, withOld } from './old-names.js';
import { lineTexts } from './lines.js';
import type {
  Changes,
  DataSource,
  DocLike,
  OldNames,
  TimelineEvent,
  TimelinePage,
} from './source.js';
import { fieldOf, fmtOf, linkTargets, loadTitles, objectDef, type ViewOptions } from './views.js';

/** One event: when, who, what, and the field changes as `Label: old → new`. */
export interface ActivityModel {
  id: string;
  at: string;
  who: string;
  what: string;
  changes: string[];
  /** Comment text. */
  body?: string;
  recordId: string;
  href: string;
  /** An open proposal people may decide here (faz-15/05b). */
  proposal?: string;
}

type Field = ReturnType<typeof objectDef>['fields'][number];
const AT = { name: 'at', type: 'datetime', label: {}, required: false } as unknown as Field;
const DAY = { name: 'due', type: 'date', label: {}, required: false } as unknown as Field;

/**
 * Field values of `object` as text (`Label`, formatted value; links show their record
 * titles, tables a row count), for the values found in `docs`.
 */
export async function valueText(
  source: DataSource,
  model: SpecModel,
  object: string,
  docs: Record<string, unknown>[],
  o: ViewOptions,
) {
  const def = objectDef(model, object);
  const all = docs.map((d) => ({ id: '', version: 0, ...d }) as DocLike);
  const titles = await loadTitles(source, model, linkTargets(def, all));
  const fmt = fmtOf(model, o, titles);
  return {
    fmt,
    /** `record` says the currency of its amounts. */
    value(name: string, v: unknown, record?: object, old?: OldNames): string {
      const f = def.fields.find((x) => x.name === name);
      if (v === null || v === undefined || v === '') return '—';
      if (f?.type === 'table')
        return t('activity.rows', o.lang, { n: String(Array.isArray(v) ? v.length : v) });
      return (
        (f
          ? formatValue(withOld(f, v, old), v, fmt, record)
          : typeof v === 'object'
            ? JSON.stringify(v)
            : String(v)) || '—'
      );
    },
    /** What changed in the rows of a table; undefined for other fields. */
    lines: (
      name: string,
      change: Changes[string],
      trail?: readonly [before?: object | undefined, after?: object | undefined],
      old?: OldNames,
    ) =>
      lineTexts(
        def.fields.find((x) => x.name === name),
        change,
        fmt,
        trail,
        old,
      ),
    nameOf(name: string): string {
      const f =
        name === 'record_name'
          ? fieldOf(def, name, o.lang)
          : def.fields.find((x) => x.name === name);
      return f ? label(f.label, o.lang) : name;
    },
  };
}

/** What a proposal would do, e.g. "proposed changes" or "proposed Approve". */
export function proposalWhat(
  model: SpecModel,
  object: string,
  p: { operation: string; transition?: string | null },
  lang: ViewOptions['lang'],
  old?: OldNames,
): string {
  if (p.operation === 'transition')
    return t('proposal.transition', lang, {
      name: stepName(objectDef(model, object), p.transition ?? '', lang, old),
    });
  return t(`proposal.${p.operation}` as 'proposal.insert', lang);
}

/** The text a proposed comment or message holds. */
export const proposedText = (p: { operation: string; values: Record<string, unknown> }): string =>
  String(p.values[p.operation === 'send' ? 'text' : 'body'] ?? '');

/** `Label: value` lines of proposed values (not a comment's body). */
export function proposedLines(
  text: Awaited<ReturnType<typeof valueText>>,
  p: { operation: string; values: Record<string, unknown> },
  record?: object,
  old?: OldNames,
): string[] {
  if (p.operation === 'comment') return [];
  if (p.operation === 'send')
    return [
      `${t('send.to', text.fmt.lang)}: ${[p.values['to']].flat().join(', ')}`,
      `${t('send.subject', text.fmt.lang)}: ${String(p.values['subject'] ?? '')}`,
    ];
  return Object.entries(p.values)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .flatMap(([k, v]) => {
      const rows =
        Array.isArray(v) && v.length
          ? text.lines(
              k,
              [0, v.length, v.map((r, i) => ({ n: i + 1, is: r as Record<string, unknown> }))],
              [undefined, record],
              old,
            )
          : undefined;
      // The rows as they would stand there, each a line of its own under their number.
      return [`${text.nameOf(k)}: ${text.value(k, v, record, old)}`, ...(rows ?? [])];
    });
}

/**
 * What a record's currency field held before and after each of its changes (newest first), from
 * what it holds now: an old amount keeps the sign it had (D-248).
 */
export function currencyTrail(
  field: string | undefined,
  now: object | undefined,
  changes: readonly (Record<string, readonly [unknown, unknown, ...unknown[]]> | undefined)[],
): [before: object | undefined, after: object | undefined][] {
  if (!field) return changes.map(() => [undefined, undefined]);
  let doc = now;
  return changes.map((c) => {
    const own = c?.[field];
    const after = own ? { [field]: own[1] } : doc;
    doc = own ? { [field]: own[0] } : doc;
    return [doc, after];
  });
}

/** The records whose currency field tells the sign of amounts, by id. */
export async function currencyDocs(
  source: DataSource,
  def: ReturnType<typeof objectDef>,
  ids: Iterable<string>,
): Promise<Map<string, DocLike>> {
  if (!def.currency) return new Map();
  const docs = await source.lookup(def.name, [...new Set(ids)]);
  return new Map(docs.map((d) => [d.id, d]));
}

/** The record a proposal is about, with its values: what its amounts are in. */
export function proposedRecord(
  def: ReturnType<typeof objectDef>,
  p: { operation: string; values: Record<string, unknown> },
  record: object | undefined,
): object | undefined {
  const field = def.currency?.field;
  if (!field) return undefined;
  if (field in p.values) return p.values;
  if (p.operation !== 'insert') return record;
  return { [field]: def.fields.find((f) => f.name === field)?.default ?? null };
}

/** Events as screens show them; link values in changes show their record titles. */
export async function activityModels(
  source: DataSource,
  model: SpecModel,
  object: string,
  events: TimelineEvent[],
  o: ViewOptions,
): Promise<ActivityModel[]> {
  const docs = events.flatMap((e) => [
    ...[0, 1].map((i) =>
      Object.fromEntries(Object.entries(e.changes ?? {}).map(([k, v]) => [k, v[i]])),
    ),
    // Rows of tables, for the titles of what they link to.
    Object.fromEntries(
      Object.entries(e.changes ?? {}).map(([k, v]) => [
        k,
        (v[2] ?? []).flatMap((l) => ('n' in l ? [l.was, l.is].filter((x) => x) : [])),
      ]),
    ),
    ...(e.proposal && e.proposal.operation !== 'comment' ? [e.proposal.values] : []),
  ]);
  const text = await valueText(source, model, object, docs, o);
  const { fmt, value, nameOf, lines } = text;
  const def = objectDef(model, object);
  const records = await currencyDocs(
    source,
    def,
    events.map((e) => e.record_id),
  );
  const trails = new Map<string, ReturnType<typeof currencyTrail>[number]>();
  for (const id of new Set(events.map((e) => e.record_id))) {
    const own = events.filter((e) => e.record_id === id);
    const trail = currencyTrail(
      def.currency?.field,
      records.get(id),
      own.map((e) => e.changes),
    );
    own.forEach((e, i) => trails.set(e.id, trail[i]!));
  }
  const person = (u: TimelineEvent['user']): string =>
    u ? (u.name ?? u.email) : t('activity.someone', o.lang);
  const due = (e: TimelineEvent): string =>
    e.due_date
      ? ` (${t('assign.dueOn', o.lang, { date: formatValue(DAY, e.due_date, fmt) })})`
      : '';
  const what = (e: TimelineEvent): string => {
    switch (e.kind) {
      case 'transition':
      case 'approval':
        return t(`activity.${e.kind}`, o.lang, {
          name: stepName(def, e.transition ?? '', o.lang, e.names),
        });
      case 'amend':
        return t(e.changes?.['replaced_by']?.[1] ? 'activity.amend' : 'activity.unamend', o.lang);
      case 'sent':
        if (e.sending!.rule !== undefined)
          return (
            t('activity.emailed', o.lang, { name: humanize(e.sending!.rule) }) +
            (e.sending!.to.length ? `: ${e.sending!.to.join(', ')}` : '') +
            (e.sending!.file ? ` (${e.sending!.file})` : '')
          );
        return t('activity.sent', o.lang, {
          file: e.sending!.file,
          to: e.sending!.to.join(', '),
        });
      case 'assigned':
        return t('activity.assigned', o.lang, { name: person(e.assignee ?? null) }) + due(e);
      case 'assignment_done':
        return t('activity.assignment_done', o.lang, { name: person(e.assignee ?? null) });
      case 'unassigned':
        return t('activity.unassigned', o.lang, { name: person(e.assignee ?? null) });
      case 'proposed':
        return proposalWhat(
          model,
          object,
          { ...e.proposal!, transition: e.transition ?? null },
          o.lang,
          e.names,
        );
      default:
        return t(`activity.${e.kind}` as 'activity.create', o.lang);
    }
  };
  return events.map((e) => ({
    id: e.id,
    at: formatValue(AT, e.at, fmt),
    // An email that went by itself is nobody's message.
    who:
      e.user && e.sending?.rule === undefined
        ? (e.user.name ?? e.user.email)
        : t('activity.system', o.lang),
    what:
      what(e) +
      (e.behalf_of ? ` ${t('approval.for', o.lang, { person: person(e.behalf_of) })}` : '') +
      (e.sending && e.sending.status !== 'sent'
        ? ` · ${t(`send.${e.sending.status}`, o.lang)}`
        : '') +
      (e.import ? ` · ${t('activity.import', o.lang, { file: e.import })}` : ''),
    changes:
      e.kind === 'proposed'
        ? [
            ...proposedLines(
              text,
              e.proposal!,
              proposedRecord(def, e.proposal!, trails.get(e.id)?.[1]),
              e.names,
            ),
            t('proposal.reason', o.lang, { text: e.proposal!.reason }),
          ]
        : e.kind === 'proposal_rejected' && e.proposal?.note
          ? [t('proposal.note', o.lang, { text: e.proposal.note })]
          : e.kind === 'create' || e.kind === 'amend'
            ? []
            : e.kind === 'erase'
              ? Object.keys(e.changes ?? {}).map(nameOf)
              : Object.entries(e.changes ?? {}).flatMap(
                  ([k, change]) =>
                    lines(k, change, trails.get(e.id), e.names) ?? [
                      `${nameOf(k)}: ${value(k, change[0], trails.get(e.id)?.[0], e.names)} → ${value(k, change[1], trails.get(e.id)?.[1], e.names)}`,
                    ],
                ),
    ...(e.body !== undefined ? { body: e.body } : {}),
    ...(e.kind === 'proposed' &&
    (e.proposal?.operation === 'comment' || e.proposal?.operation === 'send')
      ? { body: proposedText(e.proposal) }
      : {}),
    recordId: e.record_id,
    href: `/${object}/${e.record_id}`,
    ...(e.kind === 'proposed' && e.proposal?.status === 'open' ? { proposal: e.proposal.id } : {}),
  }));
}

/** `who what · at` and indented changes/comment lines, for text renders. */
export function activityLines(items: ActivityModel[], indent = '  '): string[] {
  return items.flatMap((a) => [
    `${indent}${a.at} · ${a.who} ${a.what}`,
    ...a.changes.map((c) => `${indent}  ${c}`),
    ...(a.body !== undefined ? [`${indent}  "${a.body.replace(/\s+/g, ' ')}"`] : []),
  ]);
}

/** What a reader is told about a history that somebody changed in the database (faz-32/08). */
export function tamperedText(
  model: SpecModel,
  bad: NonNullable<TimelinePage['tampered']>,
  o: ViewOptions,
): string {
  return t('activity.tampered', o.lang, { what: faultText(model, bad, o) });
}

/** What does not fit in a history, as part of a sentence. */
export function faultText(
  model: SpecModel,
  bad: Pick<NonNullable<TimelinePage['tampered']>, 'fault' | 'at'>,
  o: Pick<ViewOptions, 'lang'>,
): string {
  const at = bad.at ? formatValue(AT, bad.at, fmtOf(model, o, new Map())) : '—';
  return t(`activity.fault.${bad.fault}`, o.lang, { at });
}
