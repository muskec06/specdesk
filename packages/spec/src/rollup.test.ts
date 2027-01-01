// SPDX-License-Identifier: AGPL-3.0-or-later
/** SD055: fields that count or sum the records that link here (D-279). */
import { describe, expect, it } from 'vitest';
import { loadSpec } from './load.js';
import { rollupsOver, rollupText } from './rollup.js';

const load = (session: string, booking = '', app = '') =>
  loadSpec([
    { path: 'app.yaml', text: `app: x\ncurrency: EUR\nroles: [office, trainer]\n${app}` },
    {
      path: 'objects/session.yaml',
      text: `object: session\nfields:\n  seats: int\n${session}permissions: { office: all, trainer: [read] }\n`,
    },
    {
      path: 'objects/booking.yaml',
      text: `object: booking\nfields:\n  session: { type: link, to: session }\n  price: { type: money, read: [office] }\n  days: int\n  phone: { type: int, personal: true }\n  status: { type: select, options: [asked, confirmed] }\n${booking}permissions: { office: all, trainer: [read] }\n`,
    },
  ]);
const told = (session: string, booking = '') =>
  load(session, booking).diagnostics.map(
    (d) => `${d.code} ${d.message}${d.hint ? ` | ${d.hint}` : ''}`,
  );

describe('counts and sums of linked records (faz-28/02b)', () => {
  it('finds the link by itself and is readonly', () => {
    const { model, diagnostics } = load(
      '  taken: { type: int, count: booking, where: status=confirmed }\n  days: { type: decimal, sum: booking.days }\n  left: { type: int, computed: seats - taken, min: 0 }\n',
    );
    expect(diagnostics).toEqual([]);
    const [, taken, days] = model!.objects.find((o) => o.name === 'session')!.fields;
    expect(taken).toMatchObject({
      readonly: true,
      rollup: { object: 'booking', link: 'session', where: 'status=confirmed' },
    });
    expect([taken, days].map((f) => rollupText(f!.rollup!))).toEqual([
      'count(booking.session?status=confirmed)',
      'sum(booking.session days)',
    ]);
    expect(rollupsOver(model!, 'booking').map((g) => [g.parent.name, g.link, g.reads])).toEqual([
      ['session', 'session', ['status', 'days']],
    ]);
    expect(rollupsOver(model!, 'session')).toEqual([]);
  });

  it.each([
    ['n: { type: int, count: bookin }', "object 'bookin' not found"],
    ['n: { type: int, count: session }', 'session has no link field to session'],
    ['n: { type: int, count: booking, via: days }', "'days' is not a link of booking to session"],
    ['n: { type: int, count: booking, sum: booking.days }', "'n' counts and sums"],
    ['n: { type: int, count: booking, default: 1 }', "'n' is always worked out from count"],
    ['n: { type: int, where: days=1 }', "'where' goes with count or sum"],
    [
      'n: { type: int, sum: booking.day }',
      "'day' is not a field of booking | did you mean 'days'?",
    ],
    ['n: { type: int, sum: booking.price }', "booking.price is money, 'n' is int"],
    ['n: { type: int, count: booking, where: created_by=$user }', 'cannot depend on who looks'],
    ['n: { type: int, count: booking, where: statu=x }', "unknown field 'statu'"],
    [
      'l: { type: table, fields: { n: { type: int, count: booking } } }',
      'a table row has no records',
    ],
  ])('refuses %s', (field, message) => {
    expect(told(`  ${field}\n`).join('\n')).toContain(message);
  });

  it('asks for the link when there are two', () => {
    expect(
      told('  n: { type: int, count: booking }\n', '  spare: { type: link, to: session }\n'),
    ).toEqual(['SD055 booking links to session more than once | via: session | spare']);
  });

  it('does not count over a count, nor over a formula of one', () => {
    const extra =
      '  notes: { type: int, count: note }\n  twice: { type: int, computed: notes * 2 }\npermissions: { office: all, trainer: [read] }\n';
    const { diagnostics } = loadSpec([
      { path: 'app.yaml', text: 'app: x\n' },
      { path: 'objects/note.yaml', text: 'object: note\nfields: { b: { type: link, to: b } }\n' },
      {
        path: 'objects/b.yaml',
        text: `object: b\nfields:\n  a: { type: link, to: a }\n${extra}`,
      },
      {
        path: 'objects/a.yaml',
        text: 'object: a\nfields: { x: { type: int, sum: b.twice }, y: { type: int, sum: b.notes } }\n',
      },
    ]);
    expect(diagnostics.map((d) => d.message)).toEqual([
      "b.twice is computed from the count 'notes'",
      'b.notes counts records itself',
    ]);
  });

  it('shows how a sum of what is worked out from sums is written', () => {
    const r = loadSpec([
      { path: 'app.yaml', text: 'app: x\ncurrency: EUR\n' },
      {
        path: 'objects/lease.yaml',
        text: 'object: lease\nfields: { open: { type: money, sum: rent.open } }\n',
      },
      {
        path: 'objects/rent.yaml',
        text: 'object: rent\nfields:\n  lease: { type: link, to: lease }\n  amount: money\n  paid: { type: money, sum: payment.amount }\n  open: { type: money, computed: "amount - coalesce(paid, 0)" }\n',
      },
      {
        path: 'objects/payment.yaml',
        text: 'object: payment\nfields: { rent: { type: link, to: rent }, amount: money }\n',
      },
    ]);
    expect(r.diagnostics.map((d) => `${d.message} | ${d.hint}`)).toEqual([
      expect.stringMatching(/^rent\.open is computed from the count 'paid' \| sum its parts here/),
    ]);
    expect(r.diagnostics[0]!.hint).toContain(
      "amount: { type: money, sum: rent.amount }, paid: { type: money, sum: payment.amount }; then open: { type: money, computed: 'amount - coalesce(paid, 0)' }",
    );
  });

  it('suggests no sums for what sums do not add up to', () => {
    const hint = (computed: string) =>
      loadSpec([
        { path: 'app.yaml', text: 'app: x\n' },
        {
          path: 'objects/a.yaml',
          text: 'object: a\nfields: { all: { type: decimal, sum: b.left } }\n',
        },
        {
          path: 'objects/b.yaml',
          text: `object: b\nfields:\n  a: { type: link, to: a }\n  price: decimal\n  used: { type: decimal, sum: c.n }\n  left: { type: decimal, computed: "${computed}" }\n`,
        },
        {
          path: 'objects/c.yaml',
          text: 'object: c\nfields: { b: { type: link, to: b }, n: decimal }\n',
        },
      ]).diagnostics.map((d) => `${d.code} ${d.hint}`);
    const hook = [expect.stringMatching(/^SD055 'left' is no plain sum .* field of b$/)];
    for (const formula of [
      'used * price',
      'round(used, 2)',
      'if(price > used, price - used, 0)',
      'price - used + 1',
      'coalesce(used, 5)',
    ])
      expect(hint(formula)).toEqual(hook);
    expect(hint('-(price - coalesce(used, 0))')).toEqual([
      expect.stringMatching(/^SD055 sum its parts here/),
    ]);
  });

  it('keeps what a role may not read, and personal data, to itself', () => {
    expect(told('  sum_of: { type: money, sum: booking.price }\n')).toEqual([
      "SD048 tells about booking.price to trainer, who cannot read it | give 'sum_of' the same read roles",
    ]);
    expect(told('  sum_of: { type: money, sum: booking.price, read: [office] }\n')).toEqual([]);
    expect(
      load('  p: { type: int, sum: booking.phone }\n').warnings?.map((w) => w.message),
    ).toContain("'p' sums personal data ('booking.phone')");
  });
});
