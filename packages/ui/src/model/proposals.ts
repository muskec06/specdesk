// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The agent proposals screen (faz-15/05b): shared by `/_proposals` in the app and
 * `render --text /_proposals`.
 */
import type { SpecModel } from '@specdesk/spec/browser';
import { label } from '../i18n.js';
import { t } from '../i18n-more.js';
import {
  currencyDocs,
  proposalWhat,
  proposedLines,
  proposedRecord,
  proposedText,
  valueText,
} from './activity.js';
import { formatValue } from './format.js';
import type { DataSource, ProposalItem } from './source.js';
import { fmtOf, loadTitles, objectDef, type ViewOptions } from './views.js';

export interface ProposalModel {
  id: string;
  object: string;
  /** "Supplier · Acme" or "Supplier · New Supplier". */
  title: string;
  /** The record (or the one an approved insert made). */
  href?: string;
  who: string;
  at: string;
  what: string;
  /** `Label: value` of the proposed values. */
  lines: string[];
  /** A proposed comment's text. */
  body?: string;
  /** The PDF a proposed message takes along. */
  file?: { id: string; view: string; lang: string };
  /** Decided by itself, never with others: somebody outside reads it. */
  alone?: boolean;
  reason: string;
  status: ProposalItem['status'];
  /** "Approved by Bob" for decided ones. */
  decided?: string;
  note?: string;
}

export interface ProposalsViewModel {
  kind: 'proposals';
  title: string;
  /** Open, or the decided ones. */
  decided: boolean;
  items: ProposalModel[];
  empty: string;
}

type Field = ReturnType<typeof objectDef>['fields'][number];
export const AT = { name: 'at', type: 'datetime', label: {}, required: false } as unknown as Field;

/** Proposals as the screen shows them, newest first. */
export async function proposalModels(
  source: DataSource,
  model: SpecModel,
  items: ProposalItem[],
  o: ViewOptions,
): Promise<ProposalModel[]> {
  const known = items.filter((p) => model.objects.some((x) => x.name === p.object));
  const objects = [...new Set(known.map((p) => p.object))];
  const texts = new Map(
    await Promise.all(
      objects.map(
        async (object) =>
          [
            object,
            await valueText(
              source,
              model,
              object,
              known.filter((p) => p.object === object).map((p) => p.values),
              o,
            ),
          ] as const,
      ),
    ),
  );
  const records = new Map(
    await Promise.all(
      objects.map(
        async (object) =>
          [
            object,
            await currencyDocs(
              source,
              objectDef(model, object),
              known.flatMap((p) => (p.object === object && p.record_id ? [p.record_id] : [])),
            ),
          ] as const,
      ),
    ),
  );
  const targets = new Map<string, Set<string>>();
  for (const p of known) {
    const id = p.record_id ?? p.result_id;
    if (id) (targets.get(p.object) ?? targets.set(p.object, new Set()).get(p.object)!).add(id);
  }
  const titles = await loadTitles(source, model, targets);
  const fmt = fmtOf(model, o, titles);
  const person = (u: ProposalItem['proposed_by']) =>
    u ? (u.name ?? u.email) : t('activity.someone', o.lang);
  return known.map((p) => {
    const def = objectDef(model, p.object);
    const objectLabel = label(def.label, o.lang);
    const id = p.record_id ?? p.result_id;
    const name = id
      ? (titles.get(`${p.object}:${id}`) ?? id)
      : t('proposals.newRecord', o.lang, { object: objectLabel });
    const m: ProposalModel = {
      id: p.id,
      object: p.object,
      title: `${objectLabel} · ${name}`,
      who: person(p.proposed_by),
      at: formatValue(AT, p.created_at, fmt),
      what: proposalWhat(model, p.object, p, o.lang),
      lines: proposedLines(
        texts.get(p.object)!,
        p,
        proposedRecord(def, p, records.get(p.object)?.get(p.record_id ?? '')),
      ),
      reason: p.reason,
      status: p.status,
    };
    if (id) m.href = `/${p.object}/${id}`;
    if (p.operation === 'comment' || p.operation === 'send') m.body = proposedText(p);
    if (p.operation === 'send') {
      m.alone = true;
      if (p.record_id)
        m.file = {
          id: p.record_id,
          view: String(p.values['view'] ?? ''),
          lang: String(p.values['lang'] ?? 'en'),
        };
    }
    if (p.status !== 'open')
      m.decided = t(
        p.status === 'approved' ? 'proposals.approvedBy' : 'proposals.rejectedBy',
        o.lang,
        {
          name: person(p.decided_by),
        },
      );
    if (p.note) m.note = p.note;
    return m;
  });
}

export async function loadProposals(
  source: DataSource,
  model: SpecModel,
  o: ViewOptions,
  decided = false,
): Promise<ProposalsViewModel> {
  const all = source.proposals ? await source.proposals({ status: decided ? 'all' : 'open' }) : [];
  const items = decided ? all.filter((p) => p.status !== 'open') : all;
  return {
    kind: 'proposals',
    title: t('proposals.title', o.lang),
    decided,
    items: await proposalModels(source, model, items, o),
    empty: t(decided ? 'proposals.emptyDecided' : 'proposals.empty', o.lang),
  };
}

/** Text lines of one proposal (render and tests). */
export function proposalLines(p: ProposalModel, indent = '  '): string[] {
  return [
    `${indent}${p.title} · ${p.who} ${p.what} · ${p.at}${p.decided ? ` · ${p.decided}` : ''}`,
    ...p.lines.map((l) => `${indent}  ${l}`),
    ...(p.body !== undefined ? [`${indent}  "${p.body.replace(/\s+/g, ' ')}"`] : []),
    `${indent}  ${p.reason.replace(/\s+/g, ' ')}`,
    ...(p.note ? [`${indent}  ${p.note.replace(/\s+/g, ' ')}`] : []),
  ];
}
