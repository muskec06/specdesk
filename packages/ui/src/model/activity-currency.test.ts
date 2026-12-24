// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ObjectDef } from '@specdesk/spec';
import { expect, it } from 'vitest';
import { currencyTrail, proposedRecord } from './activity.js';

it('keeps the sign an old amount had (faz-23/02b)', () => {
  // Newest first: raised in USD, then moved from EUR to USD, before that raised in EUR.
  const trail = currencyTrail('cur', { cur: 'USD' }, [
    { total: ['1', '2'] },
    { cur: ['EUR', 'USD'] },
    { total: ['0', '1'] },
  ]);
  const signs = trail.map((x) => x.map((d) => (d as { cur?: string } | undefined)?.cur));
  expect(signs).toEqual([
    ['USD', 'USD'],
    ['EUR', 'USD'],
    ['EUR', 'EUR'],
  ]);
  expect(currencyTrail(undefined, {}, [undefined])).toEqual([[undefined, undefined]]);
});

it('takes the currency of a proposal from its values, then the record, then the default', () => {
  const def = {
    currency: { field: 'cur' },
    fields: [{ name: 'cur', default: 'EUR' }],
  } as unknown as ObjectDef;
  const ask = (operation: string, values: Record<string, unknown>) =>
    (proposedRecord(def, { operation, values }, { cur: 'GBP' }) as { cur: string }).cur;
  expect(ask('update', { cur: 'USD', total: '1' })).toBe('USD');
  expect(ask('update', { total: '1' })).toBe('GBP');
  expect(ask('insert', { total: '1' })).toBe('EUR');
});
