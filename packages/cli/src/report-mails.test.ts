// SPDX-License-Identifier: AGPL-3.0-or-later
/** Reports by email (faz-21/03): asked for over HTTP, built with each person's rights, sent once. */
import {
  applyMigration,
  createPlatform,
  createRecordService,
  createReportMails,
  drainOutbox,
  listOutbox,
  queueReportMails,
  readXlsx,
  sql,
  testDb,
  toPhysical,
  type Ctx,
  type Db,
  type MailMessage,
} from '@specdesk/core';
import { createServer } from '@specdesk/server';
import { loadSpec, type SpecModel } from '@specdesk/spec';
import { MAIL_ROWS, reportMail } from '@specdesk/ui/node';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { reportBuilder, reportFile } from './report-mails.js';

const spec = (extra = '') =>
  loadSpec([
    {
      path: 'app.yaml',
      text: 'app: crm\nlabel: { en: Sales, tr: Satış }\nroles: [boss, rep]\nlanguages: [en, tr]\n',
    },
    {
      path: 'objects/deal.yaml',
      text: 'object: deal\nlabel: Deal\nfields: { name: text, region: text, amount: decimal, parts: { type: table, fields: { grams: int } } }\npermissions: { boss: all, rep: { ops: [read, create], only: own } }\n',
    },
    {
      path: 'views/deal.yaml',
      text: `object: deal\nviews:\n  by_region: { type: report, label: { en: By region, tr: Bölgeye göre }, group_by: [region], totals: true, measures: [count, "sum:amount"] }\n${extra}`,
    },
  ]).model!;

const PASSWORD = 'long-enough-password';
// A Wednesday.
const NOW = new Date('2026-12-23T12:00:00Z');
const at = (day: string) => new Date(`${day}T05:00:10Z`);

let db: Db;
let model: SpecModel;
let tenant: string;
let boss: Ctx;
let rep: Ctx;
let app: Awaited<ReturnType<typeof createServer>>;
const tokens: Record<string, string> = {};

beforeAll(async () => {
  model = spec();
  db = await testDb();
  await applyMigration(db, toPhysical(model));
  const pf = createPlatform(db);
  tenant = (await pf.createTenant('T')).id;
  const person = async (name: string, roles: string[], lang: string | null): Promise<Ctx> => {
    const u = await pf.createUser({ email: `${name}@x.io`, password: PASSWORD });
    await pf.addMember(tenant, u.id, roles);
    if (lang) await pf.setUserLang(u.id, lang);
    return { tenantId: tenant, userId: u.id, roles };
  };
  boss = await person('boss', ['boss'], null);
  rep = await person('rep', ['rep'], 'tr');
  const records = createRecordService(db, model);
  await records.insert(boss, 'deal', { name: 'A', region: 'North <1>', amount: '100' });
  await records.insert(rep, 'deal', { name: 'B', region: 'South', amount: '7.5' });
  app = await createServer({
    db,
    model,
    emailOutbox: true,
    reportFile: reportFile(() => model, '.'),
    reportEmail: reportBuilder(db, () => model, '.'),
    logLevel: 'silent',
  });
  for (const who of ['boss', 'rep']) {
    const r = await call('POST', '/_auth/login', undefined, {
      email: `${who}@x.io`,
      password: PASSWORD,
    });
    tokens[who] = (r.json() as { data: { token: string } }).data.token;
  }
});
afterAll(async () => {
  await app.close();
  await db.close();
});
beforeEach(async () => {
  await db.query(sql`DELETE FROM sd_core.report_mails`);
  await db.query(sql`DELETE FROM sd_core.outbox`);
});

const call = (
  method: 'GET' | 'POST' | 'DELETE',
  url: string,
  token?: string,
  payload?: Record<string, unknown>,
) =>
  app.inject({
    method,
    url: `/api/v1${url}`,
    ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}),
    ...(payload ? { payload } : {}),
  });
const mails = () => createReportMails(db, model.app, () => NOW);
const daily = {
  object: 'deal',
  view: 'by_region',
  query: '',
  every: 'day',
  skip_empty: false,
} as const;
const queue = (now: Date, m = model) =>
  queueReportMails(
    db,
    m.app,
    reportBuilder(db, () => m, '.'),
    now,
  );
async function sent(): Promise<MailMessage[]> {
  const out: MailMessage[] = [];
  await drainOutbox(
    db,
    async (m) => {
      out.push(m);
    },
    { publicUrl: 'https://erp.example.com' },
  );
  return out.sort((a, b) => a.to.localeCompare(b.to));
}

it('sends two people the same report, each with only their rows, in their language', async () => {
  await mails().save(boss, { ...daily, query: 'amount[gt]=1' });
  await mails().save(rep, daily);
  expect(await queue(NOW)).toBe(0);
  expect(await queue(at('2026-12-24'))).toBe(2);
  const [b, r] = await sent();
  expect([b!.to, b!.subject]).toEqual(['boss@x.io', 'By region · Sales']);
  expect(b!.text).toMatch(/North <1> .*100[\s\S]*South .*7\.5[\s\S]*Total .* 2 .*107\.5/);
  expect(b!.text).toContain('Open: https://erp.example.com/deal/views/by_region?amount[gt]=1');
  expect(b!.html).toContain('North &lt;1&gt;');
  expect(b!.html).toContain('href="https://erp.example.com/deal/views/by_region?amount[gt]=1"');
  expect([r!.to, r!.subject]).toEqual(['rep@x.io', 'Bölgeye göre · Satış']);
  expect(r!.text).toContain('South');
  expect(`${r!.text}${r!.html}`).not.toContain('North');
  expect(r!.text).toContain('Aç: https://');
  // Once sent, the queue keeps no numbers.
  for (const row of await listOutbox(db)) expect([row.body, row.html]).toEqual(['', null]);
});

it('downloads a report as an Excel file with numbers, a total and only the rows one may read', async () => {
  const get = (who: string, q: string) => call('GET', `/_reports/deal/by_region?${q}`, tokens[who]);
  const res = await get('boss', 'format=xlsx&lang=tr&amount[gt]=1');
  expect(res.headers['content-disposition']).toMatch(/deal-by_region-\d{4}-\d\d-\d\d\.xlsx"$/);
  const { rows, problems } = readXlsx(res.rawPayload);
  expect(problems).toEqual([]);
  expect(rows.map((r) => r.cells)).toEqual([
    ['Bölgeye göre'],
    ['Region', expect.any(String), expect.any(String)],
    ['North <1>', '1', '100'],
    ['South', '1', '7.5'],
    ['Toplam', '2', '107.5'],
  ]);
  expect([...rows[4]!.numbers]).toEqual([1, 2]);
  expect(readXlsx((await get('rep', 'format=xlsx')).rawPayload).rows).toHaveLength(4);
  const pdf = await get('boss', 'format=pdf&lang=tr&paper=Letter');
  expect(pdf.headers['content-type']).toBe('application/pdf');
  expect(pdf.headers['content-disposition']).toMatch(/deal-by_region-\d{4}-\d\d-\d\d\.pdf/);
  expect(pdf.rawPayload.toString('latin1')).toContain('/MediaBox [0 0 612 792]');
  expect((await get('boss', 'format=pdf&paper=A3')).statusCode).toBe(400);
  expect((await get('boss', 'format=doc')).statusCode).toBe(400);
  expect((await get('boss', 'format=xlsx&nope=1')).statusCode).toBe(422);
});

it('attaches the Excel file when asked to, and keeps it no longer than the email needs', async () => {
  await mails().save(boss, { ...daily, attach: true });
  await mails().save(boss, { ...daily, query: 'region=West', attach: true });
  await mails().save(rep, daily);
  expect(await queue(at('2026-12-24'))).toBe(3);
  const all = await sent();
  const files = all.flatMap((m) => m.attachments ?? []);
  // Not for the empty one, nor for who did not ask.
  expect(files.map((f) => f.filename)).toEqual(['deal-by_region-2026-12-24.xlsx']);
  expect(readXlsx(files[0]!.content).rows.at(-1)!.cells).toEqual(['Total', '2', '107.5']);
  const left = await db.query(sql`SELECT id FROM sd_core.outbox WHERE file IS NOT NULL`);
  expect(left).toEqual([]);
  expect((await mails().list(boss)).map((m) => [m.attach, m.format])).toEqual([
    [true, 'xlsx'],
    [true, 'xlsx'],
  ]);
});

it('attaches a PDF when that was asked for (faz-36/05)', async () => {
  await mails().save(boss, { ...daily, attach: true });
  await mails().save(boss, { ...daily, attach: true, format: 'pdf' });
  expect(await queue(at('2026-12-24'))).toBe(1);
  const [file] = (await sent()).flatMap((m) => m.attachments ?? []);
  expect(file!.filename).toBe('deal-by_region-2026-12-24.pdf');
  expect(file!.content.subarray(0, 5).toString()).toBe('%PDF-');
});

it('sends one email for several missed days, and none twice', async () => {
  await mails().save(boss, daily);
  await mails().save(boss, { ...daily, query: 'region=South', every: 'week' });
  await mails().save(boss, { ...daily, query: 'region=West', every: 'month' });
  expect((await mails().list(boss)).map((m) => new Date(m.next_run_at).toISOString())).toEqual([
    '2026-12-24T05:00:00.000Z',
    '2026-12-28T05:00:00.000Z',
    '2027-01-01T05:00:00.000Z',
  ]);
  // Any time in the past is due, also one set by hand (finer than a millisecond).
  await db.query(sql`UPDATE sd_core.report_mails
    SET next_run_at = next_run_at + interval '7 microseconds' WHERE every = 'day'`);
  // The server was down from the 23rd to the 27th; two processes start at the same time.
  const now = at('2026-12-27');
  expect((await Promise.all([queue(now), queue(now)])).sort()).toEqual([0, 1]);
  expect(await queue(now)).toBe(0);
  expect(await queue(at('2026-12-28'))).toBe(2);
  expect(await queue(at('2027-01-01'))).toBe(2);
});

it('skips an empty report when asked to, and says so otherwise', async () => {
  await mails().save(boss, { ...daily, query: 'region=West', skip_empty: true });
  await mails().save(rep, { ...daily, query: 'region=West' });
  expect(await queue(at('2026-12-24'))).toBe(1);
  const [only] = await sent();
  expect(only!.to).toBe('rep@x.io');
  expect(only!.text).toContain('Bu raporda şu anda kayıt yok.');
});

it('keeps a filter on the rows of a table', async () => {
  await mails().save(boss, { ...daily, query: 'parts.grams[gt]=5' });
  expect(await queue(at('2026-12-24'))).toBe(1);
  const [only] = await sent();
  expect(only!.text).not.toMatch(/shows more than before/);
  // Nobody has such a row: without the filter there would be records.
  expect(only!.text).toContain('There is nothing in this report now.');
});

it('goes on without a condition the app no longer has, and says so', async () => {
  await mails().save(boss, { ...daily, query: 'amount[gt]=1' });
  await db.query(sql`UPDATE sd_core.report_mails SET query = 'amount[gt]=1&colour=red'`);
  expect(await queue(at('2026-12-24'))).toBe(1);
  const [only] = await sent();
  expect(only!.text).toMatch(/^This report shows more than before.* colour=red\./);
  expect(only!.html).toContain('colour=red');
  expect(only!.text).toContain('/deal/views/by_region?amount%5Bgt%5D=1');
});

it('sends nothing to who left or may not read it any more, and says why a report is gone', async () => {
  await mails().save(boss, daily);
  await mails().save(rep, daily);
  const member = (ctx: Ctx, active: boolean, roles: string[]) =>
    db.query(sql`UPDATE sd_core.memberships SET active = ${active}, roles = ${roles}
      WHERE user_id = ${ctx.userId!} AND tenant_id = ${tenant}`);
  await member(boss, false, ['boss']);
  await member(rep, true, []);
  expect(await queue(at('2026-12-24'))).toBe(0);
  expect((await mails().list(rep))[0]!.problem).toMatch(/PE001/);
  await member(boss, true, ['boss']);
  await member(rep, true, ['rep']);
  // Not made up for later: the next one is tomorrow's.
  expect(await queue(at('2026-12-24'))).toBe(0);
  const without = loadSpec([
    { path: 'app.yaml', text: 'app: crm\nroles: [boss, rep]\n' },
    {
      path: 'objects/deal.yaml',
      text: 'object: deal\nfields: { name: text }\npermissions: { boss: all, rep: [read] }\n',
    },
  ]).model!;
  expect(await queue(at('2026-12-25'), without)).toBe(0);
  expect((await mails().list(boss))[0]!.problem).toBe("no report 'by_region' on deal");
  expect(await queue(at('2026-12-26'))).toBe(2);
  expect((await mails().list(boss))[0]!.problem).toBeNull();
});

it('tries one again that failed, without holding up the others', async () => {
  await mails().save(boss, daily);
  await mails().save(rep, daily);
  const build = reportBuilder(db, () => model, '.');
  const now = at('2026-12-24');
  const broken = queueReportMails(
    db,
    model.app,
    (ctx, ...rest) =>
      ctx.userId === boss.userId ? Promise.reject(new Error('timeout')) : build(ctx, ...rest),
    now,
  );
  await expect(broken).rejects.toThrow('1 report email(s) not made: Error: timeout');
  expect(await queue(now)).toBe(1);
  expect((await sent()).map((m) => m.to)).toEqual(['boss@x.io', 'rep@x.io']);
});

it('lists, changes and stops one over the API', async () => {
  const me = await call('GET', '/_auth/me', tokens['boss']);
  expect((me.json() as { data: { mail?: boolean } }).data.mail).toBe(true);
  const post = (extra: Record<string, unknown>, who = 'boss') =>
    call('POST', '/_report_mails', tokens[who], { ...daily, ...extra });
  const id = ((await post({})).json() as { data: { id: string } }).data.id;
  const again = await post({ every: 'month', skip_empty: true });
  expect(again.json()).toMatchObject({ data: { id, every: 'month', skip_empty: true } });
  for (const [extra, status, code] of [
    [{ every: 'hour' }, 400, 'AP001'],
    [{ view: 'list' }, 404, 'AP003'],
    [{ query: 'nope=1' }, 422, 'QL001'],
  ] as const) {
    const r = await post(extra);
    expect([r.statusCode, (r.json() as { errors: { code: string }[] }).errors[0]!.code]).toEqual([
      status,
      code,
    ]);
  }
  // Somebody else's is not there for others.
  const list = async (who: string) =>
    ((await call('GET', '/_report_mails', tokens[who])).json() as { data: unknown[] }).data;
  expect([(await list('boss')).length, (await list('rep')).length]).toEqual([1, 0]);
  expect((await call('DELETE', `/_report_mails/${id}`, tokens['rep'])).statusCode).toBe(404);
  const key = await call('POST', '/_auth/keys', tokens['boss'], { name: 'k' });
  const secret = (key.json() as { data: { token: string } }).data.token;
  // To look at now: the next day stays, and a second click sends no second one.
  const now = async (token: string) => await call('POST', `/_report_mails/${id}/_send`, token);
  expect([(await now(tokens['rep']!)).statusCode, (await now(secret)).statusCode]).toEqual([
    404, 403,
  ]);
  await sent();
  const before = (await list('boss'))[0] as { next_run_at: string };
  for (let i = 0; i < 2; i++) expect((await now(tokens['boss']!)).json()).toEqual({ data: {} });
  expect((await sent()).map((m) => [m.to, m.subject])).toEqual([
    ['boss@x.io', 'By region · Sales'],
  ]);
  expect(await list('boss')).toMatchObject([{ next_run_at: before.next_run_at }]);
  expect((await call('POST', '/_report_mails', secret, daily)).statusCode).toBe(403);
  expect((await call('DELETE', `/_report_mails/${id}`, tokens['boss'])).statusCode).toBe(204);
  for (let i = 0; i < 20; i++) await mails().save(boss, { ...daily, query: `amount=${i}` });
  expect((await post({})).statusCode).toBe(409);
});

it('is off without a mail server', async () => {
  const plain = await createServer({ db, model, logLevel: 'silent' });
  const get = (url: string) =>
    plain.inject({ url: `/api/v1${url}`, headers: { authorization: `Bearer ${tokens['boss']}` } });
  expect((await get('/_report_mails')).statusCode).toBe(404);
  expect((await get('/_auth/me')).json()).not.toHaveProperty('data.mail');
  await plain.close();
});

it('cuts a long report and points to the rest', () => {
  const mail = reportMail(
    {
      kind: 'report',
      object: 'deal',
      view: 'v',
      title: 'Long',
      filter: '',
      columns: [{ field: 'a', label: 'A', type: 'text', align: 'left' }],
      groups: 1,
      rows: Array.from({ length: MAIL_ROWS + 5 }, (_, i) => ({
        keys: [`${i}`],
        cells: [`r${i}`],
        values: [],
        href: '',
      })),
      totalLabel: 'Total',
      truncated: false,
    },
    { lang: 'en', app: 'Sales' },
  );
  expect(mail.text).toContain('The first 200 of 205 rows.');
  expect(mail.html).not.toContain('r200<');
});
