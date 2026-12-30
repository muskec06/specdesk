// SPDX-License-Identifier: AGPL-3.0-or-later
/** The history of what has gone, one mistake, and an email in the reader's language (faz-38/05b). */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  applyMigration,
  backupDb,
  createPlatform,
  createRecordService,
  restoreDb,
  testDb,
  toPhysical,
  type Ctx,
  type Db,
} from '@specdesk/core';
import { formatDiagnostic, loadSpec, type SpecModel } from '@specdesk/spec';
import { activityModels, createRecordSource } from '@specdesk/ui/node';
import { expect, it } from 'vitest';
import { emailWriter } from './emails.js';

const app = {
  path: 'app.yaml',
  text: 'app: farm\ncurrency: EUR\nlanguages: [en, tr]\nroles: [grower]\n',
};
const plant = (options: string, steps: string, more = '') => ({
  path: 'objects/plant.yaml',
  text: `object: plant
label: { en: Plant, tr: Bitki }
fields:
  name: { type: text, label: { en: Name, tr: Ad } }
  mail: { type: text, label: { en: Mail, tr: Posta } }
  price: { type: money, label: { en: Price, tr: Fiyat } }
  phase:
    type: select
    label: { en: Phase, tr: Aşama }
    options: [{ value: seed, label: { en: Seed, tr: Tohum } }, ${options}]
    default: seed
    readonly: true
permissions: { grower: all }
workflow:
  field: phase
  transitions: { ${steps} }
${more}`,
});
const TALL = '{ value: tall, label: { en: Tall, tr: Uzun } }';
const GROW = 'grow: { from: seed, to: tall, label: { en: Grow, tr: Büyüt } }';
const load = (...files: { path: string; text: string }[]): SpecModel => {
  const r = loadSpec([app, ...files]);
  expect(r.diagnostics.map((d) => formatDiagnostic(d))).toEqual([]);
  return r.model!;
};

it('says a step and a state that have gone by their last label, after a restore too', async () => {
  const before = load(
    plant(
      `${TALL}, { value: shrunk, label: { en: Shrunken, tr: Ufalmış } }`,
      `${GROW}, ungrow: { from: tall, to: shrunk, label: { en: Prune, tr: Buda } },
        regrow: { from: shrunk, to: tall, label: { en: Regrow, tr: Yeniden büyüt } }`,
    ),
  );
  const after = load(plant(TALL, GROW));
  const db = await testDb();
  const copy = await testDb();
  const dir = mkdtempSync(join(tmpdir(), 'sd-names-'));
  try {
    await applyMigration(db, toPhysical(before), { model: before });
    const pf = createPlatform(db);
    const t = await pf.createTenant('T');
    const u = await pf.createUser({ email: 'ada@x.test', full_name: 'Ada', lang: 'tr' });
    await pf.addMember(t.id, u.id, ['grower']);
    const ctx: Ctx = { tenantId: t.id, userId: u.id, roles: ['grower'] };
    const records = createRecordService(db, before);
    const { id } = await records.insert(ctx, 'plant', { name: 'Elm' });
    for (const step of ['grow', 'ungrow', 'regrow'])
      await records.transition(ctx, 'plant', id, step, undefined);

    await applyMigration(db, toPhysical(after), { model: after });
    const told = async (from: Db, lang: 'en' | 'tr') => {
      const source = createRecordSource(from, after, ctx);
      const page = await source.timeline!('plant', id);
      const lines = await activityModels(source, after, 'plant', page.data, { lang });
      return lines.map((l) => [l.what, ...l.changes].join(' | '));
    };
    const turkish = await told(db, 'tr');
    expect(turkish.slice(0, 3)).toEqual([
      expect.stringMatching(/Yeniden büyüt.* \| Aşama: Ufalmış → Uzun$/),
      expect.stringMatching(/Buda.* \| Aşama: Uzun → Ufalmış$/),
      expect.stringMatching(/Büyüt.* \| Aşama: Tohum → Uzun$/),
    ]);
    expect((await told(db, 'en'))[1]).toMatch(/Prune.* \| Phase: Tall → Shrunken$/);
    const entries = await createRecordService(db, after).history(ctx, 'plant', id);
    expect(entries.find((e) => e.transition === 'ungrow')?.names).toEqual({
      transition: { en: 'Prune', tr: 'Buda' },
      options: { phase: { shrunk: { en: 'Shrunken', tr: 'Ufalmış' } } },
    });
    expect(entries.find((e) => e.transition === 'grow')).not.toHaveProperty('names');

    await backupDb(db, after, join(dir, 'b.gz'));
    await restoreDb(copy, after, join(dir, 'b.gz'));
    expect(await told(copy, 'tr')).toEqual(turkish);
    // Gone before labels were noted: its name, made readable.
    await db.exec('DELETE FROM sd_core.old_names');
    expect((await told(db, 'tr'))[1]).toMatch(/Ungrow.* \| Aşama: Uzun → Shrunk$/);
  } finally {
    await db.close();
    await copy.close();
    rmSync(dir, { recursive: true });
  }
}, 60_000);

it('writes to a member in the language they read, to others in the first of the app', async () => {
  const emails = `emails:
  bye:
    on: grow
    to: mail
    subject: { en: '{name} is {phase}', tr: '{name}: {phase}' }
    text: { en: 'Price {price}', tr: 'Fiyat {price}' }
  plain: { on: create, to: mail, subject: '{name} is {phase}', text: { en: Hi, tr: Selam } }
`;
  const model = loadSpec([app, plant(TALL, GROW, emails)]).model!;
  const db = await testDb();
  try {
    await applyMigration(db, toPhysical(model), { model });
    const pf = createPlatform(db);
    const t = await pf.createTenant('T');
    const u = await pf.createUser({ email: 'ali@x.test', lang: 'tr' });
    await pf.addMember(t.id, u.id, ['grower']);
    const ctx: Ctx = { tenantId: t.id, userId: u.id, roles: ['grower'] };
    const write = emailWriter(model, process.cwd());
    const [bye, plain] = model.objects[0]!.emails!;
    const mail = async (to: string, rule = bye!) => {
      const { id } = await createRecordService(db, model).insert(ctx, 'plant', {
        name: 'Elm',
        mail: to,
        price: '1600',
      });
      const m = await write(db, t.id, 'plant', id, rule);
      return [m!.lang, m!.subject, m!.text];
    };
    expect(await mail('Ali@x.test')).toEqual(['tr', 'Elm: Tohum', 'Fiyat €1.600,00']);
    expect(await mail('someone@else.test')).toEqual(['en', 'Elm is Seed', 'Price €1,600.00']);
    // Not in every text: all of it stays in one language.
    expect(await mail('ali@x.test', plain)).toEqual(['en', 'Elm is Seed', 'Hi']);
  } finally {
    await db.close();
  }
}, 60_000);

it('tells one mistake once, however many files speak of the object', () => {
  const others = [
    {
      path: 'objects/bed.yaml',
      text: 'object: bed\nfields: { plant: { type: link, to: plant } }\npermissions: { grower: all }\n',
    },
    {
      path: 'views/plant.yaml',
      text: 'object: plant\nviews: { list: { type: list, columns: [name, phase] }, form: { type: form } }\n',
    },
    { path: 'views/_app.yaml', text: 'menu:\n  - { items: [plant, bed] }\n' },
  ];
  const wrong = (change: (text: string) => string) => {
    const good = plant(
      TALL,
      GROW.replace(' }', " }, notify: [{ to: grower, title: '{name}' }]"),
      'emails: { e: { on: grow, to: mail, subject: x, text: { en: x, tr: x } } }\nreminders: { a: { date: planted, before: 2, notify: [{ to: grower, title: x }] } }\n',
    ).text.replace('fields:\n', 'fields:\n  planted: { type: date, label: { en: On, tr: Gün } }\n');
    const text = change(good);
    expect(text).not.toBe(good);
    return loadSpec([app, { path: 'objects/plant.yaml', text }, ...others]).diagnostics.map(
      (d) => `${d.file} ${d.code}`,
    );
  };
  for (const [from, to] of [
    ["title: '{name}'", 'title: 5'],
    ['to: tall, label', 'to: [tall], label'],
    ['from: seed, to: tall,', 'from: seed,'],
    ['before: 2', 'before: soon'],
    ['title: x', 'title: [x]'],
    ['label: { en: Plant, tr: Bitki }', 'label: 7'],
    ['readonly: true', 'readonly: 3'],
    ['grower: all', 'grower: 3'],
  ] as const)
    expect([from, wrong((x) => x.replace(from, to))]).toEqual([
      from,
      [expect.stringMatching(/^objects\/plant\.yaml SD/)],
    ]);
});

it('tells what is wrong in a part that a YAML alias uses twice', () => {
  const bad = '{ date: d, before: 1, notify: [{ to: 5, title: x }], to: m, subject: s, text: t }';
  const r = loadSpec([
    { path: 'app.yaml', text: 'app: a\nroles: [r]\n' },
    {
      path: 'objects/o.yaml',
      text: `object: o\nfields: { d: date, m: text }\npermissions: { r: all }\nreminders:\n  q: &n ${bad}\nemails:\n  q: *n\n`,
    },
  ]);
  expect(r.model).toBeUndefined();
  expect(r.diagnostics.length).toBeGreaterThan(0);
});

it('reads the history of an object whose field is named like something every object has', async () => {
  const model = loadSpec([
    { path: 'app.yaml', text: 'app: odd\nroles: [r]\n' },
    {
      path: 'objects/o.yaml',
      text: 'object: o\nfields: { a: text, constructor: { type: select, options: [x, y] } }\npermissions: { r: all }\n',
    },
  ]).model!;
  const db = await testDb();
  await applyMigration(db, toPhysical(model));
  const t = await createPlatform(db).createTenant('T');
  const records = createRecordService(db, model);
  const ctx: Ctx = { tenantId: t.id, roles: ['r'] };
  const doc = await records.insert(ctx, 'o', { a: 'x', constructor: 'x' });
  await records.update(ctx, 'o', doc.id, { version: 1, a: 'y' });
  expect(await records.history(ctx, 'o', doc.id)).toHaveLength(2);
  await db.close();
});
