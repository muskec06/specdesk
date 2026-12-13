// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Scheduled hooks of the purchasing app (D-078), named in app.yaml `jobs:`.
 * Each runs once per tenant at its cron time (UTC).
 */
import type { JobContext } from '@specdesk/core';

/** Daily: tells buyers about sent orders whose delivery date has passed. */
export async function flag_overdue(ctx: JobContext): Promise<void> {
  const today = ctx.now.toISOString().slice(0, 10);
  const late = await ctx.records.list('purchase_order', {
    filter: { status: 'sent' },
    where: [{ field: 'delivery_date', op: 'lt', value: today }],
    sort: { field: 'delivery_date' },
    limit: 500,
  });
  for (const po of late.rows)
    await ctx.notify(
      { role: 'buyer' },
      `${po.record_name} is past its delivery date (${String(po['delivery_date'])})`,
      { object: 'purchase_order', id: po.id },
    );
}
