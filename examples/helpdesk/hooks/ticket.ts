// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Rules of tickets, bound by name in objects/ticket.yaml. Written by an agent through
 * hook_write in faz-17/02; typed and given error codes by hand.
 */
import type { HookContext, HookDoc } from '@specdesk/core';

const HOUR = 3_600_000;
const DUE_HOURS: Record<string, number> = { urgent: 4, high: 24, normal: 72, low: 168 };

const time = (v: unknown): number => new Date(v as string).getTime();

/** before_save: customer from the sender, due time from the priority, assignee from the category. */
export async function fill_ticket(ctx: HookContext, doc: HookDoc): Promise<void> {
  if (!doc['customer']) {
    const email = doc['from_email'] as string | null | undefined;
    if (!email) ctx.fail('customer', 'HD001', 'choose the customer');
    // Anybody can type any address: the ticket is filed under the contact, nobody is told so.
    const known = await ctx.records.list('contact', { filter: { email }, limit: 1 });
    if (known.rows[0]) {
      doc['contact'] = known.rows[0].id;
      doc['customer'] = known.rows[0]['customer'];
    }
  }
  if (!doc['due_at']) {
    const start = doc['created_at'] ? time(doc['created_at']) : ctx.now.getTime();
    const hours = DUE_HOURS[doc['priority'] as string] ?? 72;
    doc['due_at'] = new Date(start + hours * HOUR).toISOString();
  }
  if (!doc['assigned_to'] && doc['category']) {
    const category = await ctx.records.get('category', doc['category'] as string);
    if (category?.['default_assignee']) doc['assigned_to'] = category['default_assignee'];
  }
}

/** after_save: the assigned user hears about a new ticket. */
export async function announce_ticket(
  ctx: HookContext,
  doc: HookDoc,
  prev?: HookDoc,
): Promise<void> {
  if (!prev && doc['assigned_to'])
    await ctx.notify({ user: doc['assigned_to'] as string }, `New ticket: ${doc['subject']}`);
}

/** Transition reopen: the ticket counts as unresolved again. */
export function clear_resolution(_ctx: HookContext, doc: HookDoc): void {
  doc['resolved_at'] = null;
}
