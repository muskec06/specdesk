// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment node
/** No screen shows a code or a field name to somebody who does not build apps (faz-28/04). */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  applyMigration,
  createPlatform,
  DATA_CODES,
  memoryStore,
  PLATFORM_CODES,
  QUERY_CODES,
  testDb,
  toPhysical,
  VALIDATION_CODES,
  type Db,
} from '@specdesk/core';
import { API_CODES, createServer } from '@specdesk/server';
import { loadSpec } from '@specdesk/spec';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Lang } from '../i18n.js';
import { sayIssue, sayNotice, sayProblem, saidCodes, sayStored } from '../model/say-error.js';
import { createHttpSource } from '../model/http-source.js';
import { SourceError, type AppSource } from '../model/source.js';
import { formView } from '../model/form-view.js';

const model = loadSpec([
  { path: 'app.yaml', text: 'app: x\nroles: [clerk, head_clerk]\n' },
  {
    path: 'objects/course.yaml',
    text: `object: course
label: { en: Course, tr: Kurs }
title_field: course_name
fields:
  course_name: { type: text, required: true, unique: true, label: { en: Name, tr: Ad } }
  open_now: { type: select, options: [{ value: yes_open, label: { en: Open, tr: Açık } }, { value: no_shut, label: { en: Closed, tr: Kapalı } }], default: yes_open, label: { en: Admission, tr: Kabul } }
  seat_count: { type: int, label: { en: Seats, tr: Kontenjan } }
  taken_seats: { type: int, count: booking, via: course_ref, label: { en: Taken, tr: Dolu } }
  seats_left: { computed: 'seat_count - taken_seats', type: int, min: 0, label: { en: Seats left, tr: Boş yer } }
permissions: { clerk: all, head_clerk: all }
`,
  },
  {
    path: 'objects/booking.yaml',
    text: `object: booking
label: { en: Booking, tr: Kayıt }
naming: 'B-{###}'
fields:
  person_name: { type: text, required: true, max_length: 10, label: { en: Person, tr: Kişi } }
  person_mail: { type: text, format: email, label: { en: Email, tr: E-posta } }
  course_ref: { type: link, to: course, filter: 'open_now=yes_open', label: { en: Course, tr: Kurs } }
  part_count: { type: int, min: 1, max: 5, label: { en: Parts, tr: Parça } }
  paid_sum: { type: decimal, scale: 2, label: { en: Paid, tr: Ödenen } }
  start_day: { type: date, label: { en: Start, tr: Başlangıç } }
  how_paid: { type: select, options: [cash_money, card_money], label: { en: Payment, tr: Ödeme } }
  office_note: { type: text, write: [head_clerk], label: { en: Note, tr: Not } }
  proof_file: { type: attachment, accept: [application/pdf], max_size: 1KB, label: { en: Proof, tr: Belge } }
  book_state: { type: select, options: [{ value: is_draft, label: { en: Draft, tr: Taslak } }, { value: is_sent, label: { en: Sent, tr: Gönderildi } }], default: is_draft, readonly: true, label: { en: State, tr: Durum } }
  part_rows:
    type: table
    label: { en: Items, tr: Kalemler }
    fields:
      row_qty: { type: int, min: 1, required: true, label: { en: Quantity, tr: Miktar } }
permissions: { clerk: all, head_clerk: all }
checks:
  paid_for: { must: paid_sum <= part_count, field: paid_sum, message: { en: Paid more than it costs, tr: Tutarından fazla ödenmiş } }
workflow:
  field: book_state
  locked: [is_sent]
  transitions:
    send_it: { from: is_draft, to: is_sent, require: [start_day], if: 'paid_sum > 0', label: { en: Send, tr: Gönder } }
    check_it: { from: is_draft, to: is_draft, roles: [head_clerk], label: { en: Check, tr: Denetle } }
`,
  },
]);

let db: Db;
let app: Awaited<ReturnType<typeof createServer>>;
let source: AppSource;
const objects = model.model?.objects ?? [];

beforeAll(async () => {
  expect(model.diagnostics).toEqual([]);
  db = await testDb();
  await applyMigration(db, toPhysical(model.model!));
  const pf = createPlatform(db);
  const t = await pf.createTenant('T');
  const u = await pf.createUser({ email: 'ann@x.test' });
  await pf.addMember(t.id, u.id, ['clerk']);
  const { token } = await pf.issueToken(t.id, u.id, { kind: 'api_key' });
  app = await createServer({
    db,
    model: model.model!,
    files: memoryStore(),
    issueWords: (i, lang) => sayIssue(i, lang as Lang, objects),
  });
  source = createHttpSource({
    token,
    lang: () => 'tr',
    fetch: async (url, init = {}) => {
      const r = new Request(`http://x${String(url)}`, init);
      const body = Buffer.from(await r.arrayBuffer());
      const got = await app.inject({
        method: r.method as 'GET',
        url: String(url),
        headers: Object.fromEntries(r.headers),
        ...(body.length ? { payload: body } : {}),
      });
      const empty = got.statusCode === 204;
      return new Response(empty ? null : got.body, { status: got.statusCode });
    },
  });
}, 60_000);
afterAll(async () => {
  await app?.close();
  await db?.close();
});

/** Names only a builder knows: fields, objects by code, states, transitions, roles, codes. */
const NAMES = [
  ...objects.flatMap((o) => [
    ...o.fields.flatMap((f) => [
      f.name,
      ...(f.options ?? []).map((x) => x.value),
      ...(f.fields ?? []).map((x) => x.name),
    ]),
    ...(o.workflow?.transitions ?? []).map((x) => x.name),
  ]),
  'head_clerk',
].filter((n) => n.includes('_'));
const LEAK = new RegExp(
  `\\b[A-Z]{2}\\d{3}\\b|\\b(${NAMES.join('|')})\\b|[0-9a-f]{8}-[0-9a-f]{4}-|undefined|\\{\\w+\\}`,
);
/** Words of the server that must not reach a Turkish reader. */
const ENGLISH = /\b(the|is|not|must|needs|record|field|value|cannot|and|this|file|at)\b/i;

const refused = async (work: () => Promise<unknown>): Promise<unknown> => {
  try {
    await work();
  } catch (e) {
    expect(e).toBeInstanceOf(SourceError);
    // Who shows an answer of the API without these screens finds the words in it (faz-39/02a).
    for (const { text } of (e as SourceError).issues) {
      expect(text).toBeTruthy();
      expect(text).not.toMatch(LEAK);
      expect(text).not.toMatch(ENGLISH);
    }
    return e;
  }
  throw new Error('nothing was refused');
};

it('has words for every code of the platform', () => {
  const all = [VALIDATION_CODES, DATA_CODES, QUERY_CODES, API_CODES, PLATFORM_CODES]
    .flatMap((x) => Object.keys(x))
    // The studio's own: its readers build apps.
    .filter((c) => !c.startsWith('ST'));
  expect(all.filter((c) => !saidCodes().includes(c))).toEqual([]);
  // These bring the words of the app itself; the walk below has them.
  const own = all.filter((c) => c !== 'DV029' && c !== 'DV030');
  for (const lang of ['en', 'tr'] as const)
    for (const code of own) {
      const said = sayIssue({ target: 'x', code, message: 'zz raw message' }, lang);
      expect([code, said]).not.toEqual([code, 'zz raw message']);
      expect(said).not.toMatch(LEAK);
      if (lang === 'tr') expect(said).not.toMatch(ENGLISH);
    }
});

it('says the usual mistakes in plain words, in both languages', async () => {
  const course = (v: Record<string, unknown>) => source.insert('course', v);
  const book = (v: Record<string, unknown>) =>
    source.insert('booking', { person_name: 'Ann', ...v });
  const open = await course({ course_name: 'Pottery', seat_count: 1 });
  const shut = await course({ course_name: 'Weaving', open_now: 'no_shut', seat_count: 9 });
  const first = await book({ course_ref: open.id });
  const free = await book({});
  const sent = await book({ start_day: '2026-01-05', paid_sum: '5' });
  const done = await source.transition('booking', sent.id, 'send_it', sent.version);
  const gone = await book({});
  await source.remove('booking', gone.id, gone.version);
  const file = (type: string, size: number) => new Blob([new Uint8Array(size)], { type });

  const walk: [string, () => Promise<unknown>, string, string][] = [
    [
      'required',
      () => source.insert('booking', {}),
      'Person: Please fill this in.',
      'Kişi: Lütfen doldurun.',
    ],
    [
      'too long',
      () => book({ person_name: 'x'.repeat(11) }),
      'Person: Too long: at most 10 characters.',
      'Kişi: Çok uzun: en fazla 10 karakter.',
    ],
    [
      'email',
      () => book({ person_mail: 'nobody' }),
      'Email: This does not look right.',
      'E-posta: Bu doğru görünmüyor.',
    ],
    [
      'rule between fields',
      () => book({ part_count: 1, paid_sum: '2' }),
      'Paid: Paid more than it costs',
      'Ödenen: Tutarından fazla ödenmiş',
    ],
    ['small', () => book({ part_count: 0 }), 'Parts: At least 1.', 'Parça: En az 1 olmalı.'],
    ['large', () => book({ part_count: 9 }), 'Parts: At most 5.', 'Parça: En fazla 5 olmalı.'],
    [
      'places',
      () => book({ paid_sum: '1.234' }),
      'Paid: At most 2 decimal places.',
      'Ödenen: Virgülden sonra en fazla 2 hane.',
    ],
    [
      'date',
      () => book({ start_day: '2026-02-31' }),
      'Start: This does not look right.',
      'Başlangıç: Bu doğru görünmüyor.',
    ],
    [
      'choice',
      () => book({ how_paid: 'gold' }),
      'Payment: “gold” is not one of the choices: Cash Money, Card Money.',
      'Ödeme: “gold” seçeneklerden biri değil: Cash Money, Card Money.',
    ],
    [
      'child row',
      () => book({ part_rows: [{ row_qty: 0 }] }),
      'Items, row 1, Quantity: At least 1.',
      'Kalemler, 1. satır, Miktar: En az 1 olmalı.',
    ],
    [
      'a field of others',
      () => book({ office_note: 'x' }),
      'Note: Only Head clerk can set this.',
      'Not: Bunu yalnızca Head clerk belirleyebilir.',
    ],
    [
      'link filter',
      () => book({ course_ref: shut.id }),
      'Course: Weaving cannot be chosen here. It takes: Admission Open.',
      'Kurs: Weaving burada seçilemez. Beklenen: Kabul Açık.',
    ],
    [
      'link gone',
      () => book({ course_ref: '00000000-0000-7000-8000-000000000001' }),
      'Course: The chosen record is not there any more, or not for you.',
      'Kurs: Seçilen kayıt artık yok ya da size açık değil.',
    ],
    [
      'full course',
      () => book({ course_ref: open.id }),
      'Course: Pottery does not allow it. Seats left: At least 0. Now 0, it would be -1.',
      'Kurs: Pottery buna izin vermiyor. Boş yer: En az 0 olmalı. Şu an 0, -1 olurdu.',
    ],
    [
      'used name',
      () => course({ course_name: 'Pottery' }),
      'Name: Another record already has this value.',
      'Ad: Bu değer başka bir kayıtta var.',
    ],
    [
      'state by hand',
      () => source.update('booking', free.id, { version: free.version, book_state: 'is_sent' }),
      'State: This changes only with the buttons of the record.',
      'Durum: Bu yalnızca kaydın düğmeleriyle değişir.',
    ],
    [
      'step not ready',
      () => source.transition('booking', free.id, 'send_it', free.version),
      'Start: please fill this in first. Not possible yet. Look at: Paid.',
      'Önce Başlangıç alanını doldurun. Henüz yapılamaz. Şunlara bakın: Ödenen.',
    ],
    [
      'step of others',
      () => source.transition('booking', free.id, 'check_it', free.version),
      'Only Head clerk can do this.',
      'Bunu yalnızca Head clerk yapabilir.',
    ],
    [
      'locked',
      () => source.update('booking', done.id, { version: done.version, part_count: 2 }),
      'This record can no longer be changed. State: Sent.',
      'Bu kayıt artık değiştirilemez. Durum: Gönderildi.',
    ],
    [
      'locked delete',
      () => source.remove('booking', done.id, done.version),
      'This record can no longer be changed. State: Sent.',
      'Bu kayıt artık değiştirilemez. Durum: Gönderildi.',
    ],
    [
      'changed meanwhile',
      () => source.update('booking', first.id, { version: 99, part_count: 2 }),
      'Somebody changed this meanwhile. Reload the page and try again.',
      'Bunu bu arada başkası değiştirdi. Sayfayı yenileyip tekrar deneyin.',
    ],
    [
      'deleted',
      () => source.update('booking', gone.id, { version: 1, part_count: 2 }),
      'This is not there any more, or not for you.',
      'Bu artık yok ya da size açık değil.',
    ],
    [
      'filter',
      () => source.list('booking', 'part_count=abc'),
      'The filter does not work here. Clear the filters and try again.',
      'Süzgeç burada çalışmıyor. Süzgeçleri temizleyip tekrar deneyin.',
    ],
    [
      'file kind',
      () => source.uploadFile!('booking', first.id, 'proof_file', file('image/png', 10), 'cat.png'),
      'Proof: This kind of file is not accepted: cat.png.',
      'Belge: Bu tür dosya kabul edilmiyor: cat.png.',
    ],
    [
      'file size',
      () =>
        source.uploadFile!(
          'booking',
          first.id,
          'proof_file',
          file('application/pdf', 2048),
          'a.pdf',
        ),
      'Proof: The file is 2 KB; at most 1 KB is allowed.',
      'Belge: Dosya 2 KB; en fazla 1 KB olabilir.',
    ],
  ];
  const got: unknown[] = [];
  for (const [what, work] of walk) {
    const e = await refused(work);
    got.push([what, sayProblem(e, 'en', objects), sayProblem(e, 'tr', objects)]);
  }
  expect(got).toEqual(walk.map(([what, , en, tr]) => [what, en, tr]));
  for (const line of got.flat().map(String)) expect(line).not.toMatch(LEAK);

  // A blocked button tells why with the same words.
  for (const [lang, words] of [
    ['en', 'Start: please fill this in first.'],
    ['tr', 'Önce Başlangıç alanını doldurun.'],
  ] as const) {
    const vm = formView(model.model!, 'booking', free, { lang, roles: ['clerk'] });
    const reasons = (vm.transitions ?? []).map((x) => x.reason ?? '');
    expect(reasons[0]).toContain(words);
    for (const r of reasons) expect(r).not.toMatch(LEAK);
  }

  // An import names the line and the column itself; the reasons are said here.
  const r = await source.importFile!(
    'booking',
    'person_name,colour,paid_sum,how_paid,course_ref\nAnn,red,abc,gold,Pottery\n',
    { dryRun: true },
  );
  const rows = await source.importFile!(
    'booking',
    'person_name,paid_sum,how_paid,course_ref\n,1,cash_money,\nAnn,abc,gold,Nowhere\n',
    { dryRun: true },
  );
  const issues = [...r.issues, ...rows.issues];
  const all = (lang: Lang) =>
    issues.map((i) => sayIssue({ ...i, target: `booking.${i.target}` }, lang, objects));
  expect(all('en')).toEqual([
    'The column “colour” does not belong here.',
    'Please fill this in.',
    '“abc” is not a number.',
    '“gold” is not one of the choices: Cash Money, Card Money.',
    'There is no Course called “Nowhere”.',
  ]);
  for (const line of [...all('en'), ...all('tr')]) expect(line).not.toMatch(LEAK);
  for (const line of all('tr')) expect(line).not.toMatch(ENGLISH);
}, 60_000);

it('says what the server wrote down: repeats and notifications', () => {
  expect(
    sayStored(
      "booking.person_name DV001 'person_name' is required; booking.part_count DV004 'part_count' is 0, min 1",
      'tr',
      objects,
    ),
  ).toBe('Kişi: Lütfen doldurun. Parça: En az 1 olmalı.');
  const say = (title: string) => sayNotice(title, 'tr', objects);
  expect(say('Ann assigned B-001 to you (due 2026-01-05)')).toBe(
    'Ann size atadı: B-001 (termin 5 Oca 2026)',
  );
  expect(say('Overdue: B-001 (due 2026-01-05)')).toBe('Gecikti: B-001 (termin 5 Oca 2026)');
  expect(say('Someone mentioned you on B-001')).toBe('Biri sizden söz etti: B-001');
  expect(say('Repeated: B-002 (the last one)')).toBe('Tekrar oluşturuldu: B-002 (sonuncusu)');
  expect(
    say("Not repeated on 2026-01-05: booking.person_name DV001 'person_name' is required"),
  ).toBe('5 Oca 2026 tarihinde tekrarlanmadı: Kişi: Lütfen doldurun.');
  expect(say('Helper proposes a change to B-001')).toBe(
    'Helper öneriyor: B-001 için bir değişiklik',
  );
  expect(say('An agent proposes a new booking')).toBe('Bir ajan öneriyor: yeni Kayıt');
  // What a hook wrote stays.
  expect(say('Stock is low')).toBe('Stock is low');
});

it('no screen of people prints what the server said as it came', () => {
  const dir = resolve(import.meta.dirname, '../app');
  // Their readers build apps: codes and names are what they work with.
  const builders =
    /^(studio|preview|check-list|component-bundle|updates|(checks|unique|app|view|page|page-filter|form|object|menu|access|source)-editor)/;
  const found = readdirSync(dir)
    .filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.') && !builders.test(f))
    .flatMap((f) =>
      readFileSync(join(dir, f), 'utf8')
        .split('\n')
        .flatMap((line, n) =>
          /\.lines\(\)|\{\w+\.code\}|\.code\} \$\{|issues\[0\]\??\.message|\be(rror)?\.message\b|(?<!message: )String\((e|x|error|q\.error)\)/.test(
            line,
          )
            ? [`${f}:${n + 1} ${line.trim()}`]
            : [],
        ),
    );
  expect(found).toEqual([]);
});
