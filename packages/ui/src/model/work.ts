// SPDX-License-Identifier: AGPL-3.0-or-later
/** What waits for the signed-in user (faz-17/03): shared by `/_work` and `render --text /_work`. */
import type { SpecModel } from '@specdesk/spec/browser';
import { label, t } from '../i18n.js';
import { proposalModels, type ProposalModel } from './proposals.js';
import type { DataSource } from './source.js';
import {
  assignmentModels,
  inZone,
  objectDef,
  type AssignmentModel,
  type ViewOptions,
} from './views.js';

export interface WorkItem extends AssignmentModel {
  object: string;
  recordId: string;
  /** "Purchase Order · PO-0042". */
  title: string;
  href: string;
}

export interface WorkViewModel {
  kind: 'work';
  title: string;
  assignments: WorkItem[];
  overdue: number;
  proposals: ProposalModel[];
  /** Longer than the server sends: the screen says so. */
  more: boolean;
  empty: string;
}

export async function loadWork(
  source: DataSource,
  model: SpecModel,
  o: ViewOptions,
): Promise<WorkViewModel> {
  const work = source.work ? await source.work() : { assignments: [], proposals: [], more: false };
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
    proposals: await proposalModels(source, model, work.proposals, o),
    more: work.more,
    empty: t('work.empty', o.lang),
  };
}
