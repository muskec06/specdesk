// SPDX-License-Identifier: AGPL-3.0-or-later
/** The API refuses in the language of the person (faz-39/02a). */
import { applyMigration, createPlatform, testDb, toPhysical, type Db } from '@specdesk/core';
import { createServer } from '@specdesk/server';
import { loadSpec } from '@specdesk/spec';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { issueWords } from './notice-words.js';

const { model, diagnostics } = loadSpec([
  { path: 'app.yaml', text: 'app: x\nroles: [desk]\nlanguages: [tr, en]\n' },
  {
    path: 'objects/note.yaml',
    text: `object: note
label: { en: Note, tr: Not }
fields:
  title: { type: text, required: true, label: { en: Title, tr: Başlık } }
  a: { type: int, label: { en: A, tr: A } }
  b: { type: int, label: { en: B, tr: B } }
permissions: { desk: all }
checks:
  order: { must: a <= b, field: a, message: { en: A over B, tr: A B'yi aşıyor } }
hooks: { before_save: [careful] }
`,
  },
  { path: 'hooks/note.ts', text: 'export function careful() {}\n' },
]);
let db: Db;
let app: Awaited<ReturnType<typeof createServer>>;
let token = '';
let pf: ReturnType<typeof createPlatform>;
let ann = '';

beforeAll(async () => {
  expect(diagnostics).toEqual([]);
  db = await testDb();
  await applyMigration(db, toPhysical(model!));
  pf = createPlatform(db);
  const t = await pf.createTenant('T');
  ann = (await pf.createUser({ email: 'ann@x.test' })).id;
  await pf.addMember(t.id, ann, ['desk']);
  token = (await pf.issueToken(t.id, ann, { kind: 'api_key' })).token;
  app = await createServer({
    db,
    model: model!,
    issueWords: issueWords(model!),
    hooks: new Map([
      [
        'note',
        {
          before_save: [
            {
              name: 'careful',
              fn: async (ctx, doc) => {
                if (doc.title === 'nested') await ctx.records.insert('note', { title: 'both' });
                if (doc.title === 'both')
                  ctx.fail('title', 'XX001', { en: 'Not this one', tr: 'Bu olmaz' });
                if (doc.title === 'one') ctx.fail('title', 'XX001', 'Just so');
              },
            },
          ],
        },
      ],
    ]),
  });
}, 60_000);
afterAll(async () => {
  await app?.close();
  await db?.close();
});

const ask = async (payload: Record<string, unknown>, lang?: string, auth = true) => {
  const r = await app.inject({
    method: 'POST',
    url: '/api/v1/note',
    payload,
    headers: {
      ...(auth ? { authorization: `Bearer ${token}` } : {}),
      ...(lang ? { 'accept-language': lang } : {}),
    },
  });
  const { errors } = r.json<{
    errors: { target: string; code: string; message: string; text: string }[];
  }>();
  return errors.map((e) => `${e.target} ${e.code} ${e.message} | ${e.text}`);
};

it('words a refusal by the browser, else by the first language of the app', async () => {
  expect(await ask({ title: 'both' }, 'en-GB,en')).toEqual([
    'note.title XX001 Not this one | Not this one',
  ]);
  expect(await ask({ title: 'both' }, 'tr')).toEqual(['note.title XX001 Bu olmaz | Bu olmaz']);
  expect(await ask({ title: 'both' })).toEqual(['note.title XX001 Bu olmaz | Bu olmaz']);
  expect(await ask({ title: 'one' })).toEqual(['note.title XX001 Just so | Just so']);
  expect((await ask({ title: 'x', a: 2, b: 1 }, 'en'))[0]).toMatch(
    /^note\.a DV029 .* \| A over B$/,
  );
  expect((await ask({ title: 'x', a: 2, b: 1 }, 'tr'))[0]).toMatch(/\| A B'yi aşıyor$/);
  expect(await ask({}, 'en')).toEqual([expect.stringMatching(/\| Please fill this in\.$/)]);
  expect(await ask({}, 'en', false)).toEqual([
    expect.stringMatching(/^token AU001 no token \| \w/),
  ]);
  const lost = await app.inject({
    url: '/api/v1/_nothing/at/all',
    headers: { 'accept-language': 'tr' },
  });
  expect(lost.json()).toMatchObject({ errors: [{ code: 'AP003', text: expect.any(String) }] });
});

it('lets the language a person chose win', async () => {
  // Also where a hook writes a record whose own hook refuses.
  expect(await ask({ title: 'nested' }, 'en')).toEqual([
    'note.title XX001 Not this one | Not this one',
  ]);
  await pf.setUserLang(ann, 'en');
  expect(await ask({ title: 'both' }, 'tr')).toEqual([
    'note.title XX001 Not this one | Not this one',
  ]);
});
