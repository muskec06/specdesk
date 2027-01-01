// SPDX-License-Identifier: AGPL-3.0-or-later
/** Reminders nobody got because their record came too late, in words (faz-43/03a). */
import { createEmailRules, lateReminders, sql, type Db, type LateRule } from '@specdesk/core';
import type { SpecModel } from '@specdesk/spec';
import { oneLine } from './email-text.js';

/** The command that sends them, from the day of the first one. */
export const sinceHint = (
  found: readonly LateRule[],
  dir: string,
  /** No more than was counted. */
  only: { rule?: string | undefined; tenantId?: string | undefined } = {},
): string =>
  `  send them: specdesk jobs run ${dir} reminders --since ${found.map((l) => l.first).sort()[0]!}${only.rule ? ` --only ${only.rule}` : ''}${only.tenantId ? ` --tenant ${only.tenantId}` : ''} --apply (--dry-run shows them first)`;

/** One line for each rule and organisation, and how to send them; emails that are on only. */
export async function lateLines(
  db: Db,
  model: SpecModel,
  dir: string,
  now: Date,
  of: { object?: string; tenantId?: string } = {},
): Promise<string[]> {
  const all = await lateReminders(
    db,
    model,
    now,
    (object, tenantId) =>
      (of.object === undefined || of.object === object) &&
      (of.tenantId === undefined || tenantId === undefined || of.tenantId === tenantId),
  );
  if (!all.length) return [];
  const on = new Set<string>();
  const rules = createEmailRules(db, model, true);
  for (const tenantId of new Set(all.filter((l) => l.email).map((l) => l.tenantId)))
    for (const r of (await rules.list(tenantId)).rules)
      if (r.on) on.add(`${tenantId}/${r.object}/${r.rule.name}`);
  const found = all.filter((l) => !l.email || on.has(`${l.tenantId}/${l.object}/${l.name}`));
  if (!found.length) return [];
  const names = await db.query<{ id: string; name: string }>(
    sql`SELECT id, name FROM sd_core.tenants`,
  );
  const who = (id: string) =>
    names.length > 1 ? `${oneLine(names.find((t) => t.id === id)?.name ?? id)}: ` : '';
  return [
    ...found.map(
      (l) =>
        `! ${who(l.tenantId)}${l.object}.${l.name}: ${l.n} ${l.email ? 'email' : 'reminder'}(s) of ${l.first} and later are too old to go by themselves`,
    ),
    sinceHint(found, dir, {
      rule: of.object,
      tenantId: names.length > 1 ? of.tenantId : undefined,
    }),
  ];
}
