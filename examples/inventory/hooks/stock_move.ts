// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Rules of stock moves, bound by name in objects/stock_move.yaml. Written by an agent through
 * hook_write in faz-9/08b; typed and given error codes by hand.
 */
import type { HookContext, HookDoc } from '@specdesk/core';

/** before_save: each kind names the warehouses it needs; quantities are above 0. */
export function validate_move(ctx: HookContext, doc: HookDoc): void {
  const kind = doc['kind'];
  const from = doc['from_warehouse'];
  const to = doc['to_warehouse'];
  if ((kind === 'receipt' || kind === 'transfer') && !to)
    ctx.fail('to_warehouse', 'INV001', 'a receipt or transfer needs a destination warehouse');
  if ((kind === 'issue' || kind === 'transfer') && !from)
    ctx.fail('from_warehouse', 'INV001', 'an issue or transfer needs a source warehouse');
  if (kind === 'transfer' && from && from === to)
    ctx.fail('to_warehouse', 'INV002', 'source and destination must differ');
  const lines = Array.isArray(doc['lines']) ? (doc['lines'] as HookDoc[]) : [];
  for (const line of lines)
    if (!(Number(line['quantity']) > 0))
      ctx.fail('lines', 'INV003', 'every line needs a quantity above 0');
}
