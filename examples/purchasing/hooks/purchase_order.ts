// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Business rules of purchase orders (D-064), bound by name in objects/purchase_order.yaml.
 * Hooks are plain TypeScript (erasable syntax only): the server imports this file as is.
 */
import type { HookContext, HookDoc } from '@specdesk/core';

/** before_save: an order cannot be delivered before it is placed. */
export function check_dates(ctx: HookContext, doc: HookDoc): void {
  const ordered = doc['order_date'];
  const delivery = doc['delivery_date'];
  if (typeof ordered === 'string' && typeof delivery === 'string' && delivery < ordered)
    ctx.fail('delivery_date', 'PO001', `delivery date ${delivery} is before the order date`);
}

/** after_save: items remember the last price they were ordered at. */
export async function remember_prices(ctx: HookContext, doc: HookDoc): Promise<void> {
  const lines = Array.isArray(doc['lines']) ? [...(doc['lines'] as HookDoc[])] : [];
  // In one order for everybody, so two orders saved at once do not wait for each other's items.
  lines.sort((a, b) => String(a['item']).localeCompare(String(b['item'])));
  for (const line of lines) {
    if (typeof line['item'] !== 'string' || line['price'] === null) continue;
    const item = await ctx.records.get('item', line['item']);
    if (item && item['last_price'] !== line['price'])
      await ctx.records.update('item', item.id, { last_price: line['price'] });
  }
}
