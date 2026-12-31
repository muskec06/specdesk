// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Business rules of purchase orders (D-064), bound by name in objects/purchase_order.yaml.
 * Hooks are plain TypeScript (erasable syntax only): the server imports this file as is.
 * The fields are known to the compiler from _types.d.ts, which `specdesk types` writes.
 */
import type { HookContext, HookDoc } from '@specdesk/core';
import type { Objects } from './_types.d.ts';

type Ctx = HookContext<Objects, 'purchase_order'>;

/** before_save: an order cannot be delivered before it is placed. */
export function check_dates(ctx: Ctx, doc: HookDoc<Objects, 'purchase_order'>): void {
  const { order_date: ordered, delivery_date: delivery } = doc;
  if (ordered && delivery && delivery < ordered)
    ctx.fail('delivery_date', 'PO001', {
      en: `delivery date ${delivery} is before the order date`,
      tr: `teslim tarihi ${delivery} sipariş tarihinden önce`,
    });
}

/** after_save: items remember the last price they were ordered at. */
export async function remember_prices(ctx: Ctx, doc: Objects['purchase_order']): Promise<void> {
  // In one order for everybody, so two orders saved at once do not wait for each other's items.
  const lines = [...doc.lines].sort((a, b) => a.item.localeCompare(b.item));
  for (const line of lines) {
    const item = await ctx.records.get('item', line.item);
    if (item && item.last_price !== line.price)
      await ctx.records.update('item', item.id, { last_price: line.price });
  }
}
