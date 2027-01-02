// SPDX-License-Identifier: AGPL-3.0-or-later
/** What waits for the signed-in user (faz-17/03): shared by `/_work` and `render --text /_work`. */
import { can, type Field, type SpecModel } from '@specdesk/spec/browser';
import { label } from '../i18n.js';
import { t } from '../i18n-more.js';
import { proposalModels, type ProposalModel } from './proposals.js';
import type { DataSource, StandInItem, WorkItems } from './source.js';
import { formatValue } from './format.js';
import { watchModels, type WatchModel } from './watch-texts.js';
import { assignmentModels, inZone, type AssignmentModel } from './form-view.js';
import {
  cellOf,
  defaultColumns,
  fieldAt,
  findView,
  fmtOf,
  LIST_SKIP,
  loadShown,
  objectDef,
  type ViewOptions,
} from './views.js';

export interface WorkItem extends AssignmentModel {
  object: string;
  recordId: string;
  /** "Purchase Order · PO-0042". */
  title: string;
  href: string;
}

/** A record whose transition waits for the user's approval (D-254). */
export interface ApprovalItem {
  key: string;
  title: string;
  /** "Approve", or "Approve for Ada". */
  what: string;
  href: string;
  /** What to decide by: the first columns of the object's list that say something, and its amount. */
  facts: { label: string; text: string }[];
  /** What can be done from here; a step that leads on to an email is run on the record. */
  buttons: ApprovalButton[];
}

export interface ApprovalButton {
  object: string;
  recordId: string;
  version: number;
  name: string;
  label: string;
  /** The approval itself, rather than another way out. */
  main: boolean;
  /** Run for somebody the user stands in for: their id. */
  behalf?: string;
  /** Another way out that leads to an end: asked before it runs. */
  ends?: true;
}

const FACTS = 4;

export interface WorkViewModel {
  kind: 'work';
  title: string;
  assignments: WorkItem[];
  overdue: number;
  approvals: ApprovalItem[];
  proposals: ProposalModel[];
  /** Numbers past their limit the user is told of (faz-31/07b). */
  watches: WatchModel[];
  /** Who stands in for the user (faz-24/03c). */
  away?: string;
  /** Whom they stand in for. */
  standing: string[];
  /** Longer than the server sends: the screen says so. */
  more: boolean;
  empty: string;
}

const NOTHING: WorkItems = { assignments: [], proposals: [], more: false };

export async function loadWork(
  source: DataSource,
  model: SpecModel,
  o: ViewOptions,
): Promise<WorkViewModel> {
  const work = source.work ? await source.work() : NOTHING;
  // An extra: the screen still shows when it cannot be read.
  const away = await source.standIn?.().catch(() => undefined);
  const fmt = inZone(model, o);
  const day = (v: string) =>
    formatValue({ name: 'day', type: 'date', label: {}, required: false } as Field, v, fmt);
  const inWords = (key: 'away.mine' | 'away.for', x: StandInItem) =>
    t(key, o.lang, { person: x.user.name ?? x.user.email, from: day(x.from), to: day(x.to) });
  const facts = await factsOf(source, model, work.approvals ?? [], o);
  const approvals = (work.approvals ?? []).flatMap((a): ApprovalItem[] => {
    const def = model.objects.find((x) => x.name === a.object);
    const step = def?.workflow?.transitions.find((x) => x.name === a.transition);
    if (!def || !step) return [];
    const name = label(step.label, o.lang);
    const at = { object: a.object, recordId: a.record_id, version: a.version };
    const run = { ...at, name: a.transition, main: true };
    const buttons: ApprovalButton[] = step.send
      ? []
      : a.for
        ? a.for.map((p) => ({
            ...run,
            label: t('approval.forButton', o.lang, { name, person: p.name ?? p.email }),
            behalf: p.id,
          }))
        : [{ ...run, label: name }];
    for (const x of a.others ?? []) {
      const other = def.workflow!.transitions.find((s) => s.name === x);
      if (!other || other.send) continue;
      buttons.push({
        ...at,
        name: x,
        label: label(other.label, o.lang),
        main: false,
        ...(def.workflow!.final.includes(other.to) ? { ends: true as const } : {}),
      });
    }
    return [
      {
        key: `${a.record_id}/${a.transition}`,
        title: `${label(def.label, o.lang)} · ${a.title}`,
        what: a.for
          ? a.for
              .map((p) => t('approval.forButton', o.lang, { name, person: p.name ?? p.email }))
              .join(', ')
          : name,
        href: `/${a.object}/${a.record_id}`,
        facts: facts.get(a.record_id) ?? [],
        buttons,
      },
    ];
  });
  const known = work.assignments.filter((a) => model.objects.some((x) => x.name === a.object));
  const shown = assignmentModels(known, inZone(model, o));
  const assignments = known.map((a, i) => ({
    ...shown[i]!,
    object: a.object,
    recordId: a.record_id,
    title: `${label(objectDef(model, a.object).label, o.lang)} · ${a.title}`,
    href: `/${a.object}/${a.record_id}`,
  }));
  return {
    kind: 'work',
    title: t('work.title', o.lang),
    assignments,
    overdue: assignments.filter((a) => a.overdue).length,
    approvals,
    standing: (away?.for ?? []).map((x) => inWords('away.for', x)),
    ...(away?.mine ? { away: inWords('away.mine', away.mine) } : {}),
    proposals: await proposalModels(source, model, work.proposals, o),
    watches: await watchModels(source, model, work.watches ?? [], o),
    more: work.more,
    empty: t('work.empty', o.lang),
  };
}

/** What a list of each object says first about the records, by their ids. */
async function factsOf(
  source: DataSource,
  model: SpecModel,
  items: NonNullable<WorkItems['approvals']>,
  o: ViewOptions,
): Promise<Map<string, ApprovalItem['facts']>> {
  const out = new Map<string, ApprovalItem['facts']>();
  await Promise.all(
    model.objects
      .filter((d) => items.some((a) => a.object === d.name) && can(d, o.roles, 'read'))
      .map(async (def) => {
        const list = findView(model, def.name, 'list');
        const own = list?.type === 'list' ? list.columns : undefined;
        const columns = own ?? defaultColumns(def);
        const fields = columns
          .filter((n) => ![def.title_field, def.workflow?.field, 'record_name'].includes(n))
          .map((n) => fieldAt(model, def, n, o.lang))
          .filter((f) => !LIST_SKIP.has(f.type));
        // Money is decided by its amount, which a list tends to have last, or not at all.
        const money = (list: readonly Field[]) =>
          list.filter((f) => f.type === 'money' && !f.hidden).at(-1);
        const amount = (own && money(fields)) ?? money(def.fields);
        const ids = items.filter((a) => a.object === def.name).map((a) => a.record_id);
        // An extra: what waits is shown without it too.
        const docs = await source.lookup(def.name, [...new Set(ids)]).catch(() => []);
        const names = fields.map((f) => f.name);
        const { rows, titles } = await loadShown(source, model, def, docs, names);
        const fmt = fmtOf(model, o, titles);
        for (const d of rows) {
          const say = (f: Field) => {
            const { text } = cellOf(def, f, d[f.name], fmt, d);
            return text ? [{ label: label(f.label, o.lang), text }] : [];
          };
          const sum = amount ? say(amount) : [];
          const rest = fields.filter((f) => f.name !== amount?.name).flatMap(say);
          out.set(d.id, [...rest.slice(0, FACTS - sum.length), ...sum]);
        }
      }),
  );
  return out;
}
