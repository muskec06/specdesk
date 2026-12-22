// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Rules of tickets, bound by name in objects/ticket.yaml. Written by an agent through
 * hook_write in faz-17/02; typed and given error codes by hand.
 */
import type { HookContext, HookDoc } from '@specdesk/core';

const HOUR = 3_600_000;
const DUE_HOURS: Record<string, number> = { urgent: 4, high: 24, normal: 72, low: 168 };
const ACTIVE = ['new', 'open', 'waiting'];

const time = (v: unknown): number => new Date(v as string).getTime();

/** before_save: due time from the priority, assignee from the category, contact of the customer. */
export async function fill_ticket(ctx: HookContext, doc: HookDoc): Promise<void> {
  if (!doc['due_at']) {
    const start = doc['created_at'] ? time(doc['created_at']) : ctx.now.getTime();
    const hours = DUE_HOURS[doc['priority'] as string] ?? 72;
    doc['due_at'] = new Date(start + hours * HOUR).toISOString();
  }
  if (doc['contact']) {
    const contact = await ctx.records.get('contact', doc['contact'] as string);
    if (contact && contact['customer'] !== doc['customer'])
      ctx.fail('contact', 'HLP001', "the contact does not belong to the ticket's customer");
  }
  if (!doc['assigned_to'] && doc['category']) {
    const category = await ctx.records.get('category', doc['category'] as string);
    if (category?.['default_assignee']) doc['assigned_to'] = category['default_assignee'];
  }
  // Filters cannot compare with the current time, so overdue is stored (see hooks/_jobs.ts).
  doc['overdue'] =
    ACTIVE.includes((doc['status'] as string | undefined) ?? 'new') &&
    time(doc['due_at']) < ctx.now.getTime();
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

/** Transition resolve: the numbers the monthly report averages (100 or 0 reads as a percentage). */
export function measure_resolution(ctx: HookContext, doc: HookDoc): void {
  const end = doc['resolved_at'] ? time(doc['resolved_at']) : ctx.now.getTime();
  doc['resolve_hours'] = Math.round((end - time(doc['created_at'])) / (HOUR / 10)) / 10;
  doc['resolved_in_time'] = doc['due_at'] && end > time(doc['due_at']) ? 0 : 100;
}

/** Transition reopen: the ticket counts as unresolved again. */
export function clear_resolution(_ctx: HookContext, doc: HookDoc): void {
  doc['resolved_at'] = null;
  doc['resolve_hours'] = null;
  doc['resolved_in_time'] = null;
}
