// SPDX-License-Identifier: AGPL-3.0-or-later
/** The activity timeline as screens show it (faz-15/03b). */
import type { SpecModel } from '@specdesk/spec/browser';
import { label, t } from '../i18n.js';
import { formatValue } from './format.js';
import type { DataSource, DocLike, TimelineEvent } from './source.js';
import { fmtOf, linkTargets, loadTitles, objectDef, type ViewOptions } from './views.js';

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
}

type Field = ReturnType<typeof objectDef>['fields'][number];
const AT = { name: 'at', type: 'datetime', label: {}, required: false } as unknown as Field;
const DAY = { name: 'due', type: 'date', label: {}, required: false } as unknown as Field;

/** Events as screens show them; link values in changes show their record titles. */
export async function activityModels(
  source: DataSource,
  model: SpecModel,
  object: string,
  events: TimelineEvent[],
  o: ViewOptions,
): Promise<ActivityModel[]> {
  const def = objectDef(model, object);
  const scalar = def.fields.filter((f) => f.type !== 'table');
  const docs: DocLike[] = events.flatMap((e) =>
    [0, 1].map(
      (i) =>
        ({
          id: '',
          version: 0,
          ...Object.fromEntries(Object.entries(e.changes ?? {}).map(([k, v]) => [k, v[i]])),
        }) as DocLike,
    ),
  );
  const titles = await loadTitles(source, model, linkTargets(def, docs, scalar));
  const fmt = fmtOf(model, o, titles);
  const value = (name: string, v: unknown): string => {
    const f = def.fields.find((x) => x.name === name);
    if (v === null || v === undefined || v === '') return '—';
    if (f?.type === 'table') return t('activity.rows', o.lang, { n: String(v) });
    return (f ? formatValue(f, v, fmt) : String(v)) || '—';
  };
  const nameOf = (name: string): string => {
    const f = def.fields.find((x) => x.name === name);
    return f ? label(f.label, o.lang) : name;
  };
  const person = (u: TimelineEvent['user']): string =>
    u ? (u.name ?? u.email) : t('activity.someone', o.lang);
  const due = (e: TimelineEvent): string =>
    e.due_date
      ? ` (${t('assign.dueOn', o.lang, { date: formatValue(DAY, e.due_date, fmt) })})`
      : '';
  const what = (e: TimelineEvent): string => {
    switch (e.kind) {
      case 'transition': {
        const tr = def.workflow?.transitions.find((x) => x.name === e.transition);
        return t('activity.transition', o.lang, {
          name: tr ? label(tr.label, o.lang) : (e.transition ?? ''),
        });
      }
      case 'assigned':
        return t('activity.assigned', o.lang, { name: person(e.assignee ?? null) }) + due(e);
      case 'assignment_done':
        return t('activity.assignment_done', o.lang, { name: person(e.assignee ?? null) });
      case 'unassigned':
        return t('activity.unassigned', o.lang, { name: person(e.assignee ?? null) });
      default:
        return t(`activity.${e.kind}` as 'activity.create', o.lang);
    }
  };
  return events.map((e) => ({
    id: e.id,
    at: formatValue(AT, e.at, fmt),
    who: e.user ? (e.user.name ?? e.user.email) : t('activity.system', o.lang),
    what: what(e),
    changes:
      e.kind === 'create'
        ? []
        : Object.entries(e.changes ?? {}).map(
            ([k, [a, b]]) => `${nameOf(k)}: ${value(k, a)} → ${value(k, b)}`,
          ),
    ...(e.body !== undefined ? { body: e.body } : {}),
    recordId: e.record_id,
    href: `/${object}/${e.record_id}`,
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
