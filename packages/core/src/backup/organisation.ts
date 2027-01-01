// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Everything of one organisation as a ZIP file (faz-26/05, D-271): the app, a CSV file per
 * object, the comments and the attachments for people, and `data.sdbackup`, a backup of this
 * organisation only, from which `admin restore` builds the same records elsewhere. Written as
 * a stream in one snapshot, so that neither its size nor changes meanwhile matter.
 */
import { createWriteStream } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join as joinPath } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { currencyOf, type Field, type ObjectDef, type SpecModel } from '@specdesk/spec';
import { csvCell, csvText, linkTitles, TEXT_TYPES } from '../data/export.js';
import { recordTitle } from '../data/record-access.js';
import { createRecordService, type Doc } from '../data/records.js';
import { isUuid } from '../data/uuid.js';
import { ident, sql } from '../db/sql.js';
import type { Db, Row } from '../db/types.js';
import { storeWithNames } from '../data/renames.js';
import { fileKey, filesOf, type FileStore } from '../files/index.js';
import { PLATFORM_SCHEMA_VERSION, checkPlatformSchema } from '../platform/schema.js';
import { toPhysical } from '../schema/physical.js';
import { zipFile, type ZipPart } from '../xlsx/zip.js';
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  BackupError,
  SERIES,
  type BackupHeader,
  type BackupSummary,
} from './backup.js';

/** The backup inside the file. */
export const ORGANISATION_DATA = 'data.sdbackup';

/**
 * What goes along of the platform tables; a table that is in neither list fails a test. Users go
 * without their password; a rule that deletes and mail that is waiting do not start again
 * elsewhere by themselves.
 */
export const ORGANISATION_TABLES = [
  'organisations',
  'memberships',
  'audit',
  'audit_heads',
  'saved_filters',
  'list_defaults',
  'notifications',
  'comments',
  'assignments',
  'proposals',
  'repeats',
  'approvals',
  'stand_ins',
  'imports',
  'reminders',
  'sendings',
  'watches',
] as const;
export const ORGANISATION_LEFT_OUT = [
  'calendar_feeds',
  'email_rules',
  'history_checks',
  'job_runs',
  'jobs',
  'keeping',
  'login_failures',
  'meta',
  'old_names',
  'outbox',
  'password_links',
  'rate_windows',
  'recovery_codes',
  'renames',
  'report_mails',
  'second_steps',
  'signal_alerts',
  'signal_key_silence',
  'signal_notices',
  'signal_silence',
  'sign_ins',
  'take_outs',
  'tokens',
] as const;

export interface OrganisationSummary extends BackupSummary {
  /** Attachments whose file the store does not have. */
  missing: number;
}

const PAGE = 500;

const literal = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** A name that is a file name on every system. */
const fileName = (name: string) =>
  name
    // eslint-disable-next-line no-control-regex -- control characters are what it removes
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/^\.+/, '_')
    .slice(-120) || 'file';

/** Rows of a statement a page at a time, as the snapshot of the transaction has them. */
let cursors = 0;
async function* pages<R extends Row>(tx: Db, select: string): AsyncGenerator<R[]> {
  const name = `sd_take_${++cursors}`;
  await tx.exec(`DECLARE ${name} NO SCROLL CURSOR FOR ${select}`);
  for (;;) {
    const rows = await tx.query<R>({ text: `FETCH ${PAGE} FROM ${name}`, values: [] });
    if (rows.length) yield rows;
    if (rows.length < PAGE) break;
  }
  await tx.exec(`CLOSE ${name}`);
}

const README = (
  app: string,
  organisation: string,
  at: string,
) => `${organisation}: everything stored in ${app}, taken out at ${at}.

spec/            the app: objects, views, hooks, pictures and the packages it uses
records/         one CSV file per object (UTF-8), and one per table inside it; without deleted records
comments.csv     the comments on records
files/           attachments: files/<object>/<file id>/<name>
data.sdbackup    all rows as stored, deleted records and history included, for a restore
missing.txt      attachments whose file was not there (only when there are any)

Build it again, in an empty database (specdesk has the same or a newer version):

  specdesk admin restore spec . --pglite <path>       (or DATABASE_URL; attachments: --files <dir>)
  specdesk admin set-password <email> --pglite <path>
  specdesk serve spec --pglite <path>

Passwords, second steps, sessions, API keys, calendar addresses, waiting emails, report emails, and the
keeping times and emails to people outside that were on are not in here: set them up again.
`;

/** Writes everything of the organisation to `out`; the numbers are for the person who asked. */
export async function takeOrganisationOut(
  db: Db,
  model: SpecModel,
  tenantId: string,
  out: NodeJS.WritableStream | string,
  opts: {
    files?: FileStore;
    /** The app, as `appFiles` of the spec package gives it. */
    app?: () => Iterable<{ path: string; data: Uint8Array }>;
    specdesk?: string;
    now?: Date;
    signal?: AbortSignal;
  } = {},
): Promise<OrganisationSummary> {
  if (!isUuid(tenantId)) throw new BackupError('BK006', 'no such organisation');
  const physical = toPhysical(model);
  const { schema } = physical;
  const app = model.app.name;
  const at = (opts.now ?? new Date()).toISOString();
  const platform = await checkPlatformSchema(db);
  if (platform !== PLATFORM_SCHEMA_VERSION)
    throw new BackupError('BK006', 'the database is not migrated; run specdesk db apply');
  const summary: OrganisationSummary = { tables: 0, rows: 0, files: 0, missing: 0 };
  const T = literal(tenantId);

  await db.transaction(async (tx) => {
    await tx.exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    const [tenant] = await tx.query<{ name: string }>(
      sql`SELECT name FROM sd_core.tenants WHERE id = ${tenantId}`,
    );
    if (!tenant) throw new BackupError('BK006', 'no such organisation');
    const records = createRecordService(tx, model);
    const ctx = { tenantId };
    const attached: { object: string; id: string; name: string }[] = [];

    /** Table → the rows that belong to the organisation. */
    const withApp = new Set(
      (
        await tx.query<{ t: string }>(sql`SELECT table_name AS t FROM information_schema.columns
          WHERE table_schema = 'sd_core' AND column_name = 'app'`)
      ).map((r) => r.t),
    );
    const rowsOf = (t: string) =>
      `x.tenant_id = ${T}${withApp.has(t) ? ` AND x.app = ${literal(app)}` : ''}`;
    const own = [
      ...ORGANISATION_TABLES.map((t) => ({
        name: `sd_core.${t}`,
        table: ident('sd_core', t).quoted,
        where: rowsOf(t),
      })),
      ...physical.tables.map((t) => ({
        name: `${schema}.${t.name}`,
        table: ident(schema, t.name).quoted,
        where: `x.tenant_id = ${T}`,
      })),
    ];
    // The numbers of names: another app of the database has its own objects.
    own.push({
      name: SERIES,
      table: ident('sd_meta', 'series').quoted,
      where: `x.tenant_id = ${T} AND split_part(x.key, ':', 1) IN (${model.objects.map((o) => literal(o.name)).join(', ')})`,
    });
    // People: the members, and whoever a row still names (they may have left).
    const names = new Set(own.map((o) => o.name));
    const refs = (
      await tx.query<{ t: string; c: string }>(sql`
        SELECT n.nspname || '.' || r.relname AS t, a.attname AS c FROM pg_constraint k
        JOIN pg_class r ON r.oid = k.conrelid JOIN pg_namespace n ON n.oid = r.relnamespace
        JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = k.conkey[1]
        WHERE k.contype = 'f' AND k.confrelid = 'sd_core.users'::regclass`)
    ).filter((r) => names.has(r.t));
    refs.push({ t: 'sd_core.audit', c: 'user_id' }, { t: 'sd_core.audit', c: 'behalf_of' });
    const people = refs
      .map(({ t, c }) => {
        const o = own.find((x) => x.name === t)!;
        return `x.id IN (SELECT x.${ident(c).quoted} FROM ${o.table} x WHERE ${o.where})`;
      })
      .join(' OR ');

    async function* rows(
      name: string,
      table: string,
      where: string,
      json = 'row_to_json(x)::text',
    ) {
      yield JSON.stringify({ table: name }) + '\n';
      summary.tables++;
      const def = model.objects.find((o) => `${schema}.${o.name}` === name);
      const holders = def?.fields.filter((f) => f.type === 'attachment') ?? [];
      for await (const page of pages<{ j: string }>(
        tx,
        `SELECT ${json} AS j FROM ${table} x WHERE ${where}`,
      )) {
        summary.rows += page.length;
        let text = '';
        for (const { j } of page) {
          text += `${j}\n`;
          if (!holders.length) continue;
          const row = JSON.parse(j) as Row;
          for (const f of holders)
            for (const x of filesOf(row[f.name]))
              attached.push({ object: def!.name, id: x.id, name: x.name });
        }
        yield text;
      }
    }
    async function* backup() {
      const header: BackupHeader = {
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        app,
        schema,
        platform_schema: platform,
        created_at: at,
        ...(opts.specdesk ? { specdesk: opts.specdesk } : {}),
      };
      yield JSON.stringify(header) + '\n';
      yield* rows('sd_core.tenants', 'sd_core.tenants', `x.id = ${T}`);
      yield* rows(
        'sd_core.users',
        'sd_core.users',
        people,
        `(row_to_json(x)::jsonb || '{"password_hash": null}')::text`,
      );
      for (const o of own) yield* rows(o.name, o.table, o.where);
      yield (
        JSON.stringify({ end: true, tables: summary.tables, rows: summary.rows, files: 0 }) + '\n'
      );
    }

    async function* csv(def: ObjectDef): AsyncGenerator<string> {
      const fields = def.fields.filter((f) => f.type !== 'table');
      yield* sheet(
        def,
        fields,
        `SELECT * FROM ${ident(schema, def.name).quoted} x
        WHERE x.tenant_id = ${T} AND x.deleted_at IS NULL ORDER BY x.created_at, x.id`,
      );
    }
    async function* sheet(def: ObjectDef, fields: Field[], select: string) {
      yield MARK + line(['id', 'record_name', ...fields.map((f) => f.name)]);
      for await (const page of pages<Doc>(tx, select)) {
        const titles = await linkTitles(records, model, ctx, fields, page);
        let text = '';
        for (const r of page)
          text += line(
            [
              r.id,
              r.record_name,
              ...fields.map((f) =>
                csvText(
                  f,
                  r[f.name],
                  titles,
                  def.timezone,
                  currencyOf(f, r, model.app.currency),
                  String(r[f.name]),
                ),
              ),
            ],
            [true, true, ...fields.map((f) => TEXT_TYPES.has(f.type))],
          );
        yield text;
      }
    }
    async function* comments(): AsyncGenerator<string> {
      yield MARK + line(['at', 'object', 'record_id', 'record', 'author', 'comment']);
      for await (const page of pages<{
        object: string;
        record_id: string;
        author: string | null;
        body: string;
        created_at: string;
      }>(
        tx,
        `SELECT x.object, x.record_id, u.email AS author, x.body, x.created_at
          FROM sd_core.comments x LEFT JOIN sd_core.users u ON u.id = x.author_id
          WHERE ${rowsOf('comments')} AND x.deleted_at IS NULL ORDER BY x.created_at, x.id`,
      )) {
        const titles = new Map<string, string>();
        for (const def of model.objects) {
          const ids = page.filter((c) => c.object === def.name).map((c) => c.record_id);
          if (!ids.length) continue;
          const found = await tx.query<Doc>(sql`SELECT * FROM ${ident(schema, def.name)}
            WHERE tenant_id = ${tenantId} AND id = ANY(${ids}::uuid[])`);
          for (const r of found) titles.set(r.id, recordTitle(def, r, r.id));
        }
        yield page
          .map((c) =>
            line([
              c.created_at,
              c.object,
              c.record_id,
              titles.get(c.record_id) ?? '',
              c.author ?? '',
              c.body,
            ]),
          )
          .join('');
      }
    }

    async function* parts(): AsyncGenerator<ZipPart> {
      yield { name: 'README.txt', data: README(app, tenant!.name, at) };
      for (const f of opts.app?.() ?? []) yield { name: `spec/${f.path}`, data: [f.data] };
      yield {
        name: ORGANISATION_DATA,
        data: Readable.from(backup()).pipe(createGzip()),
        large: true,
      };
      for (const def of model.objects) {
        yield { name: `records/${def.name}.csv`, data: csv(def), large: true };
        for (const f of def.fields)
          if (f.type === 'table')
            yield {
              name: `records/${def.name}.${f.name}.csv`,
              data: sheet(
                def,
                f.fields ?? [],
                `SELECT p.id, p.record_name, ${(f.fields ?? [])
                  .map((c) => `x.${ident(c.name).quoted}`)
                  .join(', ')} FROM ${ident(schema, `${def.name}__${f.name}`).quoted} x
                  JOIN ${ident(schema, def.name).quoted} p ON p.id = x.parent_id
                  WHERE x.tenant_id = ${T} AND p.deleted_at IS NULL
                  ORDER BY p.created_at, p.id, x.idx`,
              ),
              large: true,
            };
      }
      yield { name: 'comments.csv', data: comments(), large: true };
      const missing: string[] = [];
      const store = opts.files && storeWithNames(tx, opts.files);
      for (const f of store ? attached : []) {
        const path = `files/${f.object}/${f.id}/${fileName(f.name)}`;
        const data = await store!.get(fileKey({ tenantId }, f.object, f.id));
        if (!data) {
          missing.push(path);
          continue;
        }
        summary.files++;
        yield { name: path, data: [data] };
      }
      summary.missing = missing.length;
      if (missing.length) yield { name: 'missing.txt', data: missing.join('\r\n') + '\r\n' };
    }

    await pipeline(
      Readable.from(zipFile(parts())),
      typeof out === 'string' ? createWriteStream(out, { mode: 0o600 }) : out,
      ...(opts.signal ? [{ signal: opts.signal }] : []),
    );
  });
  return summary;
}

/** Tells programs that the text is UTF-8. */
const MARK = '\ufeff';
const line = (cells: string[], text: boolean[] = cells.map(() => true)): string =>
  `${cells.map((c, i) => csvCell(c, text[i]!)).join(',')}\r\n`;

/** Puts the attachments of an unpacked file (`files/<object>/<id>/<name>`) into the store. */
export async function restoreFolderFiles(
  folder: string,
  model: SpecModel,
  tenantId: string,
  files: FileStore,
): Promise<number> {
  let n = 0;
  const list = async (dir: string) => {
    try {
      return await readdir(dir, { withFileTypes: true });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw e;
    }
  };
  for (const { name: object } of model.objects)
    for (const id of await list(joinPath(folder, 'files', object))) {
      if (!id.isDirectory() || !isUuid(id.name)) continue;
      const [file] = (await list(joinPath(folder, 'files', object, id.name))).filter((f) =>
        f.isFile(),
      );
      if (!file) continue;
      await files.put(
        fileKey({ tenantId }, object, id.name),
        new Uint8Array(await readFile(joinPath(folder, 'files', object, id.name, file.name))),
      );
      n++;
    }
  return n;
}
