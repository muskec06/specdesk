// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Business rules of purchase orders (D-064), bound by name in objects/purchase_order.yaml.
 * Hooks are plain TypeScript (erasable syntax only): the server imports this file as is.
 */
type Doc = Record<string, unknown>;

/** The part of the hook context these rules use (the full type comes with the runtime, 03b). */
interface Ctx {
  fail(field: string, code: string, message: string): never;
}

/** before_save: an order cannot be delivered before it is placed. */
export function check_dates(ctx: Ctx, doc: Doc): void {
  const ordered = doc['order_date'];
  const delivery = doc['delivery_date'];
  if (typeof ordered === 'string' && typeof delivery === 'string' && delivery < ordered)
    ctx.fail('delivery_date', 'PO001', `delivery date ${delivery} is before the order date`);
}
