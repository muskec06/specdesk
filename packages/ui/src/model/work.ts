// SPDX-License-Identifier: AGPL-3.0-or-later
/** What waits for the signed-in user (faz-17/03): shared by `/_work` and `render --text /_work`. */
import type { Field, SpecModel } from '@specdesk/spec/browser';
import { label } from '../i18n.js';
import { t } from '../i18n-more.js';
import { proposalModels, type ProposalModel } from './proposals.js';
import type { DataSource, StandInItem, WorkItems } from './source.js';
import { formatValue } from './format.js';
import { watchModels, type WatchModel } from './watch-texts.js';
import { assignmentModels, inZone, type AssignmentModel } from './form-view.js';
import { objectDef, type ViewOptions } from './views.js';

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
}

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
  const approvals = (work.approvals ?? []).flatMap((a): ApprovalItem[] => {
    const def = model.objects.find((x) => x.name === a.object);
    const step = def?.workflow?.transitions.find((x) => x.name === a.transition);
    if (!def || !step) return [];
    const name = label(step.label, o.lang);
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
