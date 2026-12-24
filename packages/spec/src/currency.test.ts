// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest';
import { currencyOf } from './currency.js';
import { loadSpec } from './load.js';

const APP = 'app: shop\nroles: [boss]\ncurrency: TRY\ncurrencies: [TRY, EUR, USD]\nrates: fx\n';
const FX = `object: fx
fields:
  currency: { type: select, required: true, options: [EUR, USD] }
  date: { type: date, required: true }
  rate: { type: decimal, required: true }
permissions: { boss: all }
`;
const OFFER = `object: offer
currency: { field: currency, date: day }
fields:
  day: date
  currency: { type: select, options: [TRY, EUR, USD] }
  total: money
  cap: { type: money, currency: app }
  lines: { type: table, fields: { price: money } }
permissions: { boss: all }
`;
const load = (offer = OFFER, app = APP, fx = FX) =>
  loadSpec([
    { path: 'app.yaml', text: app },
    { path: 'objects/fx.yaml', text: fx },
    { path: 'objects/offer.yaml', text: offer },
  ]);
const problems = (...a: Parameters<typeof load>) =>
  load(...a).diagnostics.map((d) => `${d.file}:${d.line} ${d.code} ${d.message}`);

it('marks the amounts that follow their record', () => {
  const { model, diagnostics } = load();
  expect(diagnostics).toEqual([]);
  expect(model!.app).toMatchObject({ currency: 'TRY', currencies: ['EUR', 'USD'], rates: 'fx' });
  const offer = model!.objects.find((o) => o.name === 'offer')!;
  const of = (n: string) => offer.fields.find((f) => f.name === n)!;
  expect(offer.currency).toEqual({ field: 'currency', date: 'day' });
  expect(of('total').currency_field).toBe('currency');
  expect(of('lines').fields![0]!.currency_field).toBe('currency');
  expect(of('cap').currency_field).toBeUndefined();
  expect(currencyOf(of('total'), { currency: 'EUR' }, 'TRY')).toBe('EUR');
  expect(currencyOf(of('total'), { currency: null }, 'TRY')).toBe('TRY');
  // Not known (e.g. it may not be read): no sign rather than a wrong one.
  expect(currencyOf(of('total'), {}, 'TRY')).toBeUndefined();
  expect(currencyOf(of('cap'), {}, 'TRY')).toBe('TRY');
});

it('says what is missing, and where', () => {
  expect(problems(OFFER, 'app: shop\nroles: [boss]\ncurrency: TRY\ncurrencies: [EUR]\n')).toEqual([
    'app.yaml:4 SD050 no object holds the rates',
    'objects/offer.yaml:5 SD050 USD is not a currency of the app',
  ]);
  expect(problems(OFFER, 'app: shop\nroles: [boss]\ncurrency: TRY\n')).toEqual([
    'objects/offer.yaml:2 SD050 the app has one currency',
  ]);
  expect(problems(OFFER, APP.replace('rates: fx', 'rates: fy'))).toEqual([
    "app.yaml:5 SD050 no object 'fy'",
  ]);
  expect(problems(OFFER, APP, FX.replace('decimal', 'text').replace(', USD', ''))).toEqual([
    "app.yaml:5 SD050 fx needs a decimal field 'rate'",
    'app.yaml:5 SD050 fx.currency has no option USD',
  ]);
  expect(problems(OFFER.replace('date: day }', 'date: total }'))).toEqual([
    "objects/offer.yaml:2 SD050 'total' is not a date field",
  ]);
  expect(problems(OFFER.replace('field: currency,', 'field: cur,'))).toEqual([
    "objects/offer.yaml:2 SD050 no field 'cur'",
  ]);
});

it('refuses to copy an amount into another currency', () => {
  const order = (currency: string, amount = '') => [
    { path: 'app.yaml', text: APP },
    { path: 'objects/fx.yaml', text: FX },
    { path: 'objects/offer.yaml', text: OFFER },
    {
      path: 'objects/order.yaml',
      text: `object: order
currency: { field: currency }
fields:
  offer: { type: link, to: offer }
  currency: { type: select, options: [TRY, EUR, USD]${currency} }
  total: { type: money, fetch: offer.total${amount} }
permissions: { boss: all }
`,
    },
  ];
  const codes = (...a: Parameters<typeof order>) =>
    loadSpec(order(...a)).diagnostics.map((d) => `${d.line} ${d.code} ${d.message}`);
  expect(codes('')).toEqual(["6 SD050 offer.total may be in another currency than 'total'"]);
  expect(codes(', fetch: offer.currency')).toEqual([]);
  expect(codes(', fetch: offer.currency', ', currency: app')).toHaveLength(1);
});
