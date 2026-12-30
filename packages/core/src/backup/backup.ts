// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Backups (D-120): one gzip file of JSON lines with the platform tables, the app's tables
 * and its attachment files. The same format serves PostgreSQL and PGlite, so a backup
 * moves between them. Rows go through row_to_json / json_populate_recordset, which keep
 * PostgreSQL's own text form of every value.
 */
import { sealAudit } from '../data/audit-chain.js';
import { createReadStream, createWriteStream } from 'node:fs';
import { appendFile, mkdtemp, open, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';
import type { SpecModel } from '@specdesk/spec';
import { countOf } from '../data/naming.js';
import { ident, sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import type { FileStore } from '../files/store.js';
import { keepNames } from '../data/old-names.js';
import { applyMigration } from '../migrate/store.js';
import { CHAINED_SINCE, PLATFORM_SCHEMA_VERSION, checkPlatformSchema } from '../platform/schema.js';
import { toPhysical } from '../schema/physical.js';

export const BACKUP_FORMAT = 'specdesk-backup';
export const BACKUP_VERSION = 1;

export interface BackupHeader {
  format: typeof BACKUP_FORMAT;
  version: number;
  app: string;
  /** PostgreSQL schema of the app tables. */
  schema: string;
  platform_schema: number;
  created_at: string;
  specdesk?: string;
}

export interface BackupSummary {
  tables: number;
  rows: number;
  files: number;
}

/** A located backup problem: `<file> BK00N message`. */
export class BackupError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(`${code} ${message}`);
  }
}

/** Codes of backup problems (explain). */
export const BACKUP_CODES = {
  BK001: { title: 'not a specdesk backup', hint: 'give a file written by specdesk admin backup' },
  BK002: {
    title: 'backup from a newer specdesk',
    hint: 'restore it with the specdesk release that wrote it, or a newer one',
  },
  BK003: { title: 'backup of another app', hint: 'restore it with the app directory it came from' },
  BK004: {
    title: 'database not empty',
    hint: 'restore into a new database; restore never merges into existing data',
  },
  BK006: {
    title: 'nothing to take out',
    hint: 'give the id of an organisation in this database; specdesk db apply comes first',
  },
  BK005: { title: 'backup cut short', hint: 'the file is incomplete; take the backup again' },
} as const;

/**
 * Tables restored by migrations, not by the backup; rate counters are not worth keeping, and a
 * restore must not bring password links back to life.
 */
const SKIP = new Set([
  'sd_core.meta',
  'sd_core.rate_windows',
  'sd_core.login_failures',
  'sd_core.password_links',
  // Their files are in no backup.
  'sd_core.take_outs',
]);

/** Where the numbers of record names stand; a migration makes it. */
export const SERIES = 'sd_meta.series';

async function tablesOf(db: Db, schemas: string[]): Promise<string[]> {
  const rows = await db.query<{ t: string }>(sql`
    SELECT table_schema || '.' || table_name AS t FROM information_schema.tables
    WHERE table_type = 'BASE TABLE' AND table_schema = ANY(${schemas})
    ORDER BY table_schema, table_name`);
  const [series] = await db.query<{ has: boolean }>(
    sql`SELECT to_regclass(${SERIES}) IS NOT NULL AS has`,
  );
  return [...rows.map((r) => r.t).filter((t) => !SKIP.has(t)), ...(series!.has ? [SERIES] : [])];
}

const qualified = (t: string) => {
  const [s, n] = t.split('.') as [string, string];
  return ident(s, n).quoted;
};

/** Writes a backup of the app in `model` (and the platform tables) to `file`. */
export async function backupDb(
  db: Db,
  model: SpecModel,
  file: string,
  opts: { files?: FileStore; specdesk?: string; now?: Date } = {},
): Promise<BackupSummary> {
  const schema = toPhysical(model).schema;
  const platform = await checkPlatformSchema(db);
  const header: BackupHeader = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    app: model.app.name,
    schema,
    platform_schema: platform,
    created_at: (opts.now ?? new Date()).toISOString(),
    ...(opts.specdesk ? { specdesk: opts.specdesk } : {}),
  };
  const tables = await tablesOf(db, ['sd_core', schema]);
  const summary: BackupSummary = { tables: tables.length, rows: 0, files: 0 };
  async function* lines(): AsyncGenerator<string> {
    yield JSON.stringify(header) + '\n';
    // One snapshot of every table, so rows that point at each other stay consistent.
    const dumped = await db.transaction(async (tx) => {
      await tx.exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      const out: [string, string[]][] = [];
      for (const t of tables) {
        const rows = await tx.query<{ j: string }>({
          text: `SELECT row_to_json(x)::text AS j FROM ${qualified(t)} x`,
          values: [],
        });
        out.push([t, rows.map((r) => r.j)]);
      }
      return out;
    });
    for (const [t, rows] of dumped) {
      yield JSON.stringify({ table: t, rows: rows.length }) + '\n';
      for (const j of rows) yield `${j}\n`;
      summary.rows += rows.length;
    }
    for (const key of opts.files ? await opts.files.list() : []) {
      const data = await opts.files!.get(key);
      if (!data) continue;
      yield JSON.stringify({ file: key, data: Buffer.from(data).toString('base64') }) + '\n';
      summary.files++;
    }
    yield JSON.stringify({ end: true, ...summary }) + '\n';
  }
  // Under its name only when all of it is there: a backup cut short never takes the place of one.
  const partial = `${file}.partial`;
  try {
    await pipeline(Readable.from(lines()), createGzip(), createWriteStream(partial));
    const f = await open(partial, 'r+');
    await f.sync().finally(() => f.close());
    await rename(partial, file);
  } catch (e) {
    await rm(partial, { force: true }).catch(() => undefined);
    throw e;
  }
  return summary;
}

/** Reads the header of a backup file. */
export async function readBackupHeader(file: string): Promise<BackupHeader> {
  for await (const line of readLines(file)) return parseHeader(line);
  throw new BackupError('BK001', 'empty file; not a specdesk backup');
}

function parseHeader(line: string): BackupHeader {
  let h: Partial<BackupHeader>;
  try {
    h = JSON.parse(line) as Partial<BackupHeader>;
  } catch {
    throw new BackupError('BK001', 'not a specdesk backup');
  }
  if (h.format !== BACKUP_FORMAT) throw new BackupError('BK001', 'not a specdesk backup');
  if ((h.version ?? 0) > BACKUP_VERSION)
    throw new BackupError('BK002', `backup format ${h.version} is newer than this specdesk`);
  if ((h.platform_schema ?? 0) > PLATFORM_SCHEMA_VERSION)
    throw new BackupError(
      'BK002',
      `backup has platform schema ${h.platform_schema}, newer than this specdesk (${PLATFORM_SCHEMA_VERSION})`,
    );
  return h as BackupHeader;
}

async function* readLines(file: string): AsyncGenerator<string> {
  const input = createReadStream(file).pipe(createGunzip());
  const rl = createInterface({ input, crlfDelay: Infinity });
  try {
    for await (const line of rl) if (line) yield line;
  } catch (e) {
    throw new BackupError('BK001', `cannot read: ${(e as Error).message}`);
  }
}

/** Parents before children: the order in which rows can be inserted. */
async function insertOrder(db: Db, tables: string[]): Promise<string[]> {
  const fks = await db.query<{ child: string; parent: string }>(sql`
    SELECT cn.nspname || '.' || c.relname AS child, pn.nspname || '.' || p.relname AS parent
    FROM pg_constraint k
    JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace cn ON cn.oid = c.relnamespace
    JOIN pg_class p ON p.oid = k.confrelid JOIN pg_namespace pn ON pn.oid = p.relnamespace
    WHERE k.contype = 'f'`);
  const parents = new Map<string, Set<string>>(tables.map((t) => [t, new Set()]));
  for (const f of fks) if (f.child !== f.parent) parents.get(f.child)?.add(f.parent);
  const done: string[] = [];
  const visit = (t: string, path: Set<string>) => {
    if (done.includes(t) || path.has(t)) return;
    path.add(t);
    for (const p of parents.get(t) ?? []) if (parents.has(p)) visit(p, path);
    done.push(t);
  };
  for (const t of tables) visit(t, new Set());
  return done;
}

export interface RestoreResult extends BackupSummary {
  header: BackupHeader;
  /** The organisations in it. */
  tenants: string[];
  /** Columns in the backup that the current spec no longer has (not restored). */
  dropped: string[];
}

/**
 * Backups made before faz-26/05 have no counters: they go on after the highest number a record
 * has, else the next record would ask for a number that is taken.
 */
async function countAgain(db: Db, model: SpecModel): Promise<void> {
  const { schema } = toPhysical(model);
  for (const def of model.objects) {
    if (def.naming === undefined) continue;
    const highest = new Map<string, { tenant: string; key: string; value: number }>();
    for (const r of await db.query<{ tenant_id: string; record_name: string }>(
      sql`SELECT tenant_id, record_name FROM ${ident(schema, def.name)}`,
    )) {
      const c = countOf(def, r.record_name);
      if (!c) continue;
      const at = `${r.tenant_id} ${c.key}`;
      if (c.value > (highest.get(at)?.value ?? 0)) highest.set(at, { tenant: r.tenant_id, ...c });
    }
    for (const c of highest.values())
      await db.query(sql`INSERT INTO sd_meta.series (tenant_id, key, value)
        VALUES (${c.tenant}, ${c.key}, ${c.value}) ON CONFLICT (tenant_id, key) DO UPDATE
        SET value = greatest(sd_meta.series.value, excluded.value)`);
  }
}

/**
 * Restores `file` into an empty database: migrates the platform and the app to the
 * current spec, then inserts the rows (only columns that still exist) and the files.
 * One transaction: a failure leaves the database as it was after the migration.
 */
export async function restoreDb(
  db: Db,
  model: SpecModel,
  file: string,
  opts: { files?: FileStore } = {},
): Promise<RestoreResult> {
  const physical = toPhysical(model);
  const lines = readLines(file);
  const first = await lines.next();
  if (first.done) throw new BackupError('BK001', 'empty file; not a specdesk backup');
  const header = parseHeader(first.value);
  if (header.app !== model.app.name)
    throw new BackupError('BK003', `backup is of app '${header.app}', not '${model.app.name}'`);

  await checkPlatformSchema(db);
  const [busy] = await db.query<{ n: boolean }>(
    sql`SELECT to_regclass('sd_core.tenants') IS NOT NULL AS n`,
  );
  if (busy!.n) {
    const [c] = await db.query<{ n: number }>(sql`SELECT count(*)::int AS n FROM sd_core.tenants`);
    if (c!.n > 0)
      throw new BackupError('BK004', 'the database has tenants; restore needs an empty database');
  }
  await applyMigration(db, physical, { model });

  // The rows may be more than the memory holds, and a table must wait for those it links to: they go
  // to a file per table first.
  const dir = await mkdtemp(join(tmpdir(), 'specdesk-restore-'));
  try {
    return await fill(db, model, file, lines, header, dir, opts.files);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Rows of a table in the spool, some at a time. */
async function* spooled(path: string): AsyncGenerator<string[]> {
  let rows: string[] = [];
  let size = 0;
  for await (const line of createInterface({
    input: createReadStream(path, 'utf8'),
    crlfDelay: Infinity,
  })) {
    rows.push(line);
    size += line.length;
    if (rows.length < 500 && size < 4_000_000) continue;
    yield rows;
    rows = [];
    size = 0;
  }
  if (rows.length) yield rows;
}

async function fill(
  db: Db,
  model: SpecModel,
  file: string,
  lines: AsyncIterable<string>,
  header: BackupHeader,
  dir: string,
  files: FileStore | undefined,
): Promise<RestoreResult> {
  const physical = toPhysical(model);
  const data = new Map<string, string>();
  let path: string | undefined;
  let text = '';
  const flush = async () => {
    if (path && text) await appendFile(path, text, { mode: 0o600 });
    text = '';
  };
  let end: BackupSummary | undefined;
  let hasFiles = false;
  for await (const line of lines) {
    if (line.startsWith('{"table":')) {
      await flush();
      let table = (JSON.parse(line) as { table: string }).table;
      if (table.startsWith(`${header.schema}.`))
        table = `${physical.schema}.${table.slice(header.schema.length + 1)}`;
      const spool = join(dir, String(data.size));
      await writeFile(spool, '', { mode: 0o600 });
      data.set(table, spool);
      path = spool;
    } else if (line.startsWith('{"file":')) hasFiles = true;
    else if (line.startsWith('{"end":')) end = JSON.parse(line) as BackupSummary;
    else if (path) {
      text += `${line}\n`;
      if (text.length > 1_000_000) await flush();
    }
  }
  await flush();
  if (!end) throw new BackupError('BK005', 'backup is cut short (no end line); nothing restored');

  const existing = new Set(await tablesOf(db, ['sd_core', physical.schema]));
  const dropped: string[] = [];
  const tenants: string[] = [];
  const named = data.get('sd_core.tenants');
  if (named)
    for await (const rows of spooled(named))
      tenants.push(...rows.map((j) => (JSON.parse(j) as { id: string }).id));
  const result: RestoreResult = { header, tenants, tables: 0, rows: 0, files: 0, dropped };
  await db.transaction(async (tx) => {
    // The migration above noted those of this spec: the backup brings its own, and more.
    await tx.query(sql`DELETE FROM sd_core.old_names`);
    for (const t of await insertOrder(
      tx,
      [...data.keys()].filter((t) => existing.has(t)),
    )) {
      result.tables++;
      let list: string | undefined;
      const [s, n] = t.split('.') as [string, string];
      const cols = new Set(
        (
          await tx.query<{ c: string }>(sql`
            SELECT column_name AS c FROM information_schema.columns
            WHERE table_schema = ${s} AND table_name = ${n}`)
        ).map((r) => r.c),
      );
      for await (const rows of spooled(data.get(t)!)) {
        if (list === undefined) {
          const keys = Object.keys(JSON.parse(rows[0]!) as object);
          for (const k of keys) if (!cols.has(k)) dropped.push(`${t}.${k}`);
          list = keys
            .filter((k) => cols.has(k))
            .map((k) => ident(k).quoted)
            .join(', ');
        }
        await tx.query({
          text: `INSERT INTO ${qualified(t)} (${list}) SELECT ${list} FROM json_populate_recordset(NULL::${qualified(t)}, $1::json)`,
          values: [`[${rows.join(',')}]`],
        });
        result.rows += rows.length;
      }
    }
    for (const t of data.keys()) if (!existing.has(t)) dropped.push(t);
    await keepNames(tx, model);
    if (header.platform_schema < CHAINED_SINCE) await sealAudit(tx);
  });
  if (!data.has(SERIES)) await countAgain(db, model);
  if (files && hasFiles)
    // Read once more, so that one file at a time is in memory.
    for await (const line of readLines(file)) {
      if (!line.startsWith('{"file":')) continue;
      const f = JSON.parse(line) as { file: string; data: string };
      await files.put(f.file, new Uint8Array(Buffer.from(f.data, 'base64')));
      result.files++;
    }
  return result;
}
