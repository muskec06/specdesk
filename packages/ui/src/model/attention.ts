// SPDX-License-Identifier: AGPL-3.0-or-later
/** The block `attention` (faz-32/03, D-317): which records need somebody, and why. */
import { can, currentOnly, type AttentionSource, type SpecModel } from '@specdesk/spec/browser';
import { label } from '../i18n.js';
import { t } from '../i18n-more.js';
import { recordTitle } from './format.js';
import type { DataSource, WorkItems } from './source.js';
import { watchModels } from './watch-texts.js';
import {
  cellOf,
  fieldAt,
  findView,
  fmtOf,
  loadShown,
  objectDef,
  type ViewOptions,
} from './views.js';

export interface AttentionRow {
  key: string;
  /** "Purchase Order · PO-0042"; without the object when all are of one. */
  title: string;
  why: string;
  tone: 'warning' | 'danger';
  /** Its values, without the empty ones. */
  details: { label: string; text: string }[];
  href: string;
}

export interface AttentionPart {
  why: string;
  tone: 'warning' | 'danger';
  /** All of them, also those not shown. */
  count: number;
  /** The server looked at some records only: there may be more. */
  more?: true;
  href: string;
}

export interface AttentionList {
  total: number;
  more?: true;
  rows: AttentionRow[];
  parts: AttentionPart[];
}

type Found = AttentionPart & { rows: AttentionRow[] };

/** Undefined when the reader may not see any of what it looks at. */
export async function loadAttention(
  source: DataSource,
  model: SpecModel,
  from: readonly AttentionSource[],
  limit: number,
  o: ViewOptions,
): Promise<AttentionList | undefined> {
  const mine = from.filter((s) => can(objectDef(model, s.object), o.roles, 'read'));
  // Asked once, however many objects wait for approval.
  const work = source.work && mine.some((s) => s.kind === 'approvals') ? source.work() : undefined;
  const found = (
    await Promise.all(
      mine.map((s) =>
        s.kind === 'records'
          ? records(source, model, s, limit, o)
          : s.kind === 'report'
            ? limits(source, model, s, o)
            : work && approvals(model, s, work, o),
      ),
    )
  ).filter((x): x is Found => x !== undefined);
  if (!found.length) return undefined;
  // Each source has its turn, so that a long one does not hide the others.
  const taken = found.map(() => 0);
  for (let left = limit, had = true; left > 0 && had;) {
    had = false;
    found.forEach((f, i) => {
      if (left === 0 || taken[i]! >= f.rows.length) return;
      taken[i]!++;
      left--;
      had = true;
    });
  }
  const shown = found.flatMap((f, i) => f.rows.slice(0, taken[i]));
  const more = found.some((f) => f.more);
  return {
    total: found.reduce((n, f) => n + f.count, 0),
    ...(more ? { more: true as const } : {}),
    rows: [
      ...shown.filter((r) => r.tone === 'danger'),
      ...shown.filter((r) => r.tone !== 'danger'),
    ],
    parts: found.flatMap((f) => {
      const { why, tone, count, href } = f;
      return count ? [{ why, tone, count, href, ...(f.more ? { more: f.more } : {}) }] : [];
    }),
  };
}

const titled = (model: SpecModel, s: AttentionSource, title: string, o: ViewOptions) =>
  `${label(objectDef(model, s.object).label, o.lang)} · ${title}`;

async function records(
  source: DataSource,
  model: SpecModel,
  s: Extract<AttentionSource, { kind: 'records' }>,
  limit: number,
  o: ViewOptions,
): Promise<Found> {
  const def = objectDef(model, s.object);
  const filter = currentOnly(def, s.filter);
  const sort = `sort=${s.sort ?? 'created_at'}`;
  const page = await source.list(s.object, `${filter}&${sort}&limit=${limit}`);
  const { rows, titles } = await loadShown(source, model, def, page.rows, s.show);
  const fmt = fmtOf(model, o, titles);
  const fields = s.show.map((n) => fieldAt(model, def, n, o.lang));
  const why = label(s.why, o.lang);
  return {
    why,
    tone: s.tone,
    count: page.total,
    href: `/${s.object}?${filter}`,
    rows: rows.map((d) => ({
      key: `${s.object}/${d.id}/${why}`,
      title: titled(model, s, recordTitle(def, d), o),
      why,
      tone: s.tone,
      details: fields.flatMap((f) => {
        const { text } = cellOf(def, f, d[f.name], fmt, d);
        return text ? [{ label: label(f.label, o.lang), text }] : [];
      }),
      href: `/${s.object}/${d.id}`,
    })),
  };
}

/** Rows of a report past their limit; those somebody silenced are quiet here too (D-311). */
async function limits(
  source: DataSource,
  model: SpecModel,
  s: Extract<AttentionSource, { kind: 'report' }>,
  o: ViewOptions,
): Promise<Found | undefined> {
  const view = findView(model, s.object, s.view);
  if (view?.type !== 'report' || !source.watches) return undefined;
  const open = (await source.watches(s.object, s.view)).filter(
    (w) => !w.closed_at && !w.muted_until,
  );
  const why = label(s.why ?? view.label, o.lang);
  const link = view.group_by.length === 1 ? view.group_by[0]!.field : undefined;
  const to =
    link === undefined ? undefined : fieldAt(model, objectDef(model, s.object), link, o.lang).to;
  const target = model.objects.find((d) => d.name === to);
  const keys = new Map(open.map((w) => [w.id, w.keys[0]]));
  const models = await watchModels(source, model, open, o);
  return {
    why,
    tone: models.some((w) => w.tone === 'danger') ? 'danger' : 'warning',
    count: models.length,
    href: `/${s.object}/views/${s.view}`,
    rows: models.map((w) => {
      const id = keys.get(w.id);
      return {
        key: w.id,
        // A row about one record leads to it, any other to the report.
        ...(target && id && can(target, o.roles, 'read')
          ? { title: `${label(target.label, o.lang)} · ${w.name}`, href: `/${to}/${id}` }
          : { title: w.name, href: w.href }),
        why,
        tone: w.tone,
        details: [{ label: '', text: w.value }],
      };
    }),
  };
}

/** What waits for the approval of the reader, as on "My work" (D-254). */
async function approvals(
  model: SpecModel,
  s: Extract<AttentionSource, { kind: 'approvals' }>,
  work: Promise<WorkItems>,
  o: ViewOptions,
): Promise<Found> {
  const { approvals: all = [], more } = await work;
  const def = objectDef(model, s.object);
  const mine = all.filter((a) => a.object === s.object);
  const why = s.why ? label(s.why, o.lang) : t('attention.approval', o.lang);
  return {
    why,
    tone: s.tone,
    count: mine.length,
    ...(more ? { more: true as const } : {}),
    href: '/_work',
    rows: mine.map((a) => {
      const step = def.workflow?.transitions.find((x) => x.name === a.transition);
      return {
        key: `${a.record_id}/${a.transition}`,
        title: titled(model, s, a.title, o),
        why,
        tone: s.tone,
        details: step ? [{ label: '', text: label(step.label, o.lang) }] : [],
        href: `/${s.object}/${a.record_id}`,
      };
    }),
  };
}

/** "12", or "12+" when there may be more. */
export const countText = (x: { count: number; more?: true }): string =>
  `${x.count}${x.more ? '+' : ''}`;
