// SPDX-License-Identifier: AGPL-3.0-or-later
import type { JobContext } from '@specdesk/core';

/** Every 15 minutes: marks tickets whose due time has passed since their last save. */
export async function mark_overdue(ctx: JobContext): Promise<void> {
  const late = await ctx.records.list('ticket', {
    filter: { overdue: false },
    where: [
      { field: 'due_at', op: 'lt', value: ctx.now.toISOString() },
      { field: 'status', op: 'in', value: ['new', 'open', 'waiting'] },
    ],
    limit: 500,
  });
  for (const t of late.rows)
    await ctx.records.update('ticket', t.id, { overdue: true, version: t.version });
}
