// SPDX-License-Identifier: AGPL-3.0-or-later
import { randomBytes } from 'node:crypto';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  PlatformError,
  createPgDb,
  createPgliteDb,
  createPeople,
  createPlatform,
  ensurePlatformSchema,
  sql,
  BackupError,
  NewerDatabaseError,
  backupDb,
  listBackups,
  restoreDb,
  listDueEmails,
  listOutbox,
  retryOutbox,
  createIntegrations,
  createSecondStep,
  ORGANISATION_DATA,
  restoreFolderFiles,
  takeOrganisationOut,
  type IssuedToken,
  type Db,
  type OutboxStatus,
} from '@specdesk/core';
import {
  SETTINGS,
  SETTINGS_USAGE,
  noticesOf,
  settingsArgs,
  settingsCommand,
} from './admin-settings.js';
import { emailText } from './email-text.js';
import { appFiles, formatDiagnostic, loadSpecDir, type SpecModel } from '@specdesk/spec';
import { fileStoreFor } from './serve.js';
import { cliVersion } from './version.js';
import type { CliResult } from './index.js';

export const ADMIN_USAGE = [
  'usage: specdesk admin <command> [--pglite <path>] (or DATABASE_URL)',
  '  init <app-dir> --email <e> [--tenant <name>] [--lang <l>] [--roles a,b]   first run: tenant + admin,',
  '      with every app role, or the ones of --roles',
  '  backup <app-dir> --out <file> [--files <dir>]   database + attachments in one file',
  '  restore <app-dir> <file> [--files <dir>]        into an empty database (files: FILES_DIR)',
  '  take-out <app-dir> --out <file.zip> [--tenant <id>]   everything of one organisation',
  '  backups [<dir>]                                 backup files (default BACKUP_DIR), newest first',
  ...SETTINGS_USAGE,
  '  create-tenant <name>',
  '  create-user <email> [--name <full name>] [--lang <l>]   password from SPECDESK_PASSWORD or --password',
  '  set-password <email>                       from SPECDESK_PASSWORD or --password, else a new one',
  '  add-member <tenant-id> <email> <role,role> [--lang <l>] [--shared]   shared: an account of another tenant',
  '  invite <app-dir> <email> --roles a,b [--name <n>] [--lang <l>] [--tenant <id>]   a link to choose a password',
  '  reset-second-step <email>                  for an admin without device and recovery codes',
  '  create-key <tenant-id> <email> [--roles a,b] [--key-name <n>] [--days <n>] [--agent]',
  '  integration add <tenant-id> <name> --roles a,b [--read objs] [--write objs]',
  '      [--days <n>] [--rate <requests/min>]   rate: requests a minute, else 429',
  '  integration list|rotate|revoke <tenant-id> [<name>]   keys of outside systems',
  '  outbox [--status queued|sent|failed]   emails: newest 50 with attempts and last error',
  '  outbox --show <id>                      one email as it reads',
  '  webhooks [--status queued|sent|failed] webhook deliveries with the last response or error',
  '  outbox-retry <id|failed>                queue failed emails and webhooks again',
].join('\n');

const COMMANDS: Record<string, number> = {
  init: 1,
  backup: 1,
  restore: 2,
  'take-out': 1,
  'set-password': 1,
  backups: -1,
  emails: -1,
  keeping: -1,
  organisation: -1,
  'sign-in': -1,
  'create-tenant': 1,
  'create-user': 1,
  'add-member': 3,
  invite: 2,
  'reset-second-step': 1,
  'create-key': 2,
  integration: -1,
  outbox: 0,
  webhooks: 0,
  'outbox-retry': 1,
};

const usage = (message: string): CliResult => ({
  code: 2,
  stdout: '',
  stderr: `cli ${message}\n  hint: run 'specdesk admin' for usage`,
});

const fail = (message: string): CliResult => ({ code: 1, stdout: '', stderr: message });

const size = (n: number): string =>
  n < 1024
    ? `${n} B`
    : n < 1024 ** 2
      ? `${(n / 1024).toFixed(1)} KB`
      : `${(n / 1024 ** 2).toFixed(1)} MB`;

/** `admin backups [<dir>]`: one line per backup file, newest first; no database needed. */
async function backupsList(dir: string | undefined): Promise<CliResult> {
  if (!dir) return usage('backups needs a directory or BACKUP_DIR');
  let list;
  try {
    list = await listBackups(dir);
  } catch (e) {
    return fail(`${dir}: ${(e as Error).message.split('\n')[0]}`);
  }
  if (!list.length) return { code: 0, stdout: `${dir}: no backups`, stderr: '' };
  const lines = list.map((b) =>
    b.header
      ? `${b.name}  ${size(b.bytes)}  ${b.header.app}  ${b.header.created_at}`
      : `${b.name}  ${size(b.bytes)}  unreadable: ${b.error}`,
  );
  lines.push(
    `${list.length} backup(s) in ${dir}; restore with specdesk admin restore <app-dir> <file>`,
  );
  return { code: 0, stdout: lines.join('\n'), stderr: '' };
}

/** `specdesk admin ...`: tenants, users, memberships and API keys for local setup. */
export async function adminCommand(
  args: readonly string[],
  env: Record<string, string | undefined> = process.env,
): Promise<CliResult> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        pglite: { type: 'string' },
        name: { type: 'string' },
        lang: { type: 'string' },
        password: { type: 'string' },
        roles: { type: 'string' },
        'key-name': { type: 'string' },
        days: { type: 'string' },
        agent: { type: 'boolean' },
        shared: { type: 'boolean' },
        email: { type: 'string' },
        out: { type: 'string' },
        files: { type: 'string' },
        tenant: { type: 'string' },
        status: { type: 'string' },
        show: { type: 'string' },
        read: { type: 'string' },
        write: { type: 'string' },
        rate: { type: 'string' },
        user: { type: 'string' },
        apply: { type: 'boolean' },
        logo: { type: 'string' },
        'second-step': { type: 'string' },
        'new-device-mail': { type: 'string' },
      },
    });
  } catch (e) {
    return usage((e as Error).message.split('\n')[0]!);
  }
  const [cmd, ...pos] = parsed.positionals;
  if (cmd === undefined) return { code: 0, stdout: ADMIN_USAGE, stderr: '' };
  const arity = COMMANDS[cmd];
  if (arity === undefined) return usage(`unknown admin command '${cmd}'`);
  if (cmd === 'backups') {
    if (pos.length > 1) return usage('backups takes one directory');
    return backupsList(pos[0] ?? env['BACKUP_DIR']);
  }
  if (SETTINGS.includes(cmd)) {
    const wrong = settingsArgs(cmd, pos, parsed.values);
    if (wrong) return usage(wrong);
  } else if (cmd === 'integration') {
    const sub = pos[0];
    const want = sub === 'list' ? 2 : sub === 'add' || sub === 'rotate' || sub === 'revoke' ? 3 : 0;
    if (!want) return usage(`integration needs add, list, rotate or revoke`);
    if (pos.length !== want) return usage(`integration ${sub} needs ${want - 1} argument(s)`);
    if (sub === 'add' && !parsed.values.roles) return usage('integration add needs --roles a,b');
  } else if (pos.length !== arity) return usage(`${cmd} needs ${arity} argument(s)`);
  const days = parsed.values.days === undefined ? undefined : Number(parsed.values.days);
  if (days !== undefined && !(days > 0)) return usage(`invalid --days '${parsed.values.days}'`);
  if (parsed.values.lang !== undefined && !/^[a-z]{2}$/.test(parsed.values.lang))
    return usage(`--lang is a language of two letters, e.g. tr, not '${parsed.values.lang}'`);
  const status = parsed.values.status;
  if (status !== undefined && !['queued', 'sent', 'failed'].includes(status))
    return usage(`invalid --status '${status}' (queued, sent, failed)`);
  const url = env['DATABASE_URL'];
  if (parsed.values.pglite === undefined && !url) {
    return usage('no database: pass --pglite <path> or set DATABASE_URL');
  }
  let roles: string[] = [];
  let model: SpecModel | undefined;
  if ((cmd === 'backup' || cmd === 'take-out') && parsed.values.out === undefined)
    return usage(`${cmd} needs --out <file>`);
  if (cmd === 'invite' && !parsed.values.roles) return usage('invite needs --roles a,b');
  if (parsed.values.show !== undefined && cmd !== 'outbox') return usage('--show goes with outbox');
  if (cmd === 'init' && parsed.values.email === undefined)
    return usage('init needs --email <address>');
  if (
    ['init', 'backup', 'restore', 'emails', 'keeping', 'sign-in', 'take-out', 'invite'].includes(
      cmd,
    )
  ) {
    const loaded = await loadSpecDir(pos[0]!);
    const diagnostics = loaded.diagnostics;
    model = loaded.model;
    if (!model) {
      const lines = diagnostics.map(formatDiagnostic);
      return fail(
        [...lines, `spec has ${diagnostics.length} error(s); run specdesk check`].join('\n'),
      );
    }
  }
  if (cmd === 'init' && model) {
    // The admin gets every app role and the studio role (D-091), or the ones asked for.
    const asked = parsed.values.roles?.split(',').filter(Boolean) ?? model.app.roles;
    const bad = asked.find((r) => r !== 'admin' && !model!.app.roles.includes(r));
    if (bad !== undefined)
      return fail(
        `roles PL028 no role '${bad}' in the app\n  hint: ${[...new Set([...model.app.roles, 'admin'])].join(', ')}`,
      );
    roles = [...new Set([...asked, 'admin'])];
    parsed.values.tenant ??= model.app.company?.name ?? model.app.name;
  }

  const db: Db =
    parsed.values.pglite !== undefined
      ? await createPgliteDb(parsed.values.pglite)
      : createPgDb(url!);
  try {
    if (cmd === 'backup' || cmd === 'restore' || cmd === 'take-out') {
      const files = fileStoreFor(parsed.values.files ?? env['FILES_DIR'], parsed.values.pglite);
      if (cmd === 'backup') {
        const r = await backupDb(db, model!, parsed.values.out!, { files, specdesk: cliVersion() });
        return {
          code: 0,
          stdout: `backup ${parsed.values.out}: ${r.tables} tables, ${r.rows} rows, ${r.files} files`,
          stderr: '',
        };
      }
      if (cmd === 'take-out') {
        const tenants = await db.query<{ id: string; name: string }>(
          sql`SELECT id, name FROM sd_core.tenants ORDER BY name, id`,
        );
        const id = parsed.values.tenant ?? (tenants.length === 1 ? tenants[0]!.id : undefined);
        if (id === undefined)
          return fail(
            [
              `${tenants.length} organisations; name one with --tenant <id>`,
              ...tenants.map((t) => `  ${t.id} ${t.name}`),
            ].join('\n'),
          );
        const out = parsed.values.out!;
        const r = await takeOrganisationOut(db, model!, id, out, {
          files,
          app: () => appFiles(pos[0]!),
          specdesk: cliVersion(),
        });
        return {
          code: 0,
          stdout: `take-out ${out}: ${r.rows} rows, ${r.files} files${r.missing ? `, ${r.missing} files missing (missing.txt)` : ''}\nit holds everything of the organisation; keep it safe`,
          stderr: '',
        };
      }
      try {
        // The folder of an unpacked take-out holds the backup and the files beside it.
        const folder = statSync(pos[1]!, { throwIfNoEntry: false })?.isDirectory() === true;
        const from = folder ? join(pos[1]!, ORGANISATION_DATA) : pos[1]!;
        const r = await restoreDb(db, model!, from, { files });
        if (folder)
          for (const t of r.tenants) r.files += await restoreFolderFiles(pos[1]!, model!, t, files);
        const lines = [
          `restored ${pos[1]} (${r.header.app}, ${r.header.created_at}): ${r.tables} tables, ${r.rows} rows, ${r.files} files`,
        ];
        if (r.dropped.length)
          lines.push(`not in the current spec, not restored: ${r.dropped.join(', ')}`);
        return { code: 0, stdout: lines.join('\n'), stderr: '' };
      } catch (e) {
        if (e instanceof BackupError) return fail(`${pos[1]} ${e.message}`);
        throw e;
      }
    }
    await ensurePlatformSchema(db);
    const pf = createPlatform(db);
    const user = async (email: string) => {
      const u = await pf.findUserByEmail(email);
      if (!u) throw new PlatformError('user.email', 'PL004', `no user '${email}'`);
      return u;
    };
    if (SETTINGS.includes(cmd))
      return await settingsCommand(db, model, cmd, pos, parsed.values, env);
    switch (cmd) {
      case 'init': {
        const [row] = await db.query<{ n: number }>(
          sql`SELECT count(*)::int AS n FROM sd_core.tenants`,
        );
        if (row!.n > 0)
          throw new PlatformError('tenant', 'PL009', 'the database already has tenants');
        const given = parsed.values.password ?? env['SPECDESK_PASSWORD'];
        const password = given ?? randomBytes(12).toString('base64url');
        const t = await pf.createTenant(parsed.values.tenant!);
        const u = await pf.createUser({
          email: parsed.values.email!,
          password,
          ...(parsed.values.name === undefined ? {} : { full_name: parsed.values.name }),
          ...(parsed.values.lang === undefined ? {} : { lang: parsed.values.lang }),
        });
        await pf.addMember(t.id, u.id, roles);
        const lines = [`tenant ${t.id} ${t.name}`, `admin ${u.email} roles ${roles.join(',')}`];
        if (given === undefined) lines.push(`password ${password}`, '(shown once; store it now)');
        const heard = noticesOf(model!, roles);
        if (heard.length) {
          const some = heard.slice(0, 8).join(', ');
          lines.push(
            `these roles are told about ${some}${heard.length > 8 ? ` and ${heard.length - 8} more` : ''}` +
              (parsed.values.roles === undefined
                ? '; people hear less with fewer roles (--roles a,b here, later the People screen)'
                : ''),
          );
        }
        return { code: 0, stdout: lines.join('\n'), stderr: '' };
      }
      case 'create-tenant': {
        const t = await pf.createTenant(pos[0]!);
        return { code: 0, stdout: `tenant ${t.id} ${t.name}`, stderr: '' };
      }
      case 'create-user': {
        const password = parsed.values.password ?? env['SPECDESK_PASSWORD'];
        const u = await pf.createUser({
          email: pos[0]!,
          ...(password === undefined ? {} : { password }),
          ...(parsed.values.name === undefined ? {} : { full_name: parsed.values.name }),
          ...(parsed.values.lang === undefined ? {} : { lang: parsed.values.lang }),
        });
        const note = password === undefined ? ' (no password: API keys only)' : '';
        return { code: 0, stdout: `user ${u.id} ${u.email}${note}`, stderr: '' };
      }
      case 'set-password': {
        const u = await user(pos[0]!);
        const given = parsed.values.password ?? env['SPECDESK_PASSWORD'];
        const password = given ?? randomBytes(12).toString('base64url');
        await pf.setPassword(u.id, password);
        const lines = [`password of ${u.email} is set; their sessions have ended`];
        if (given === undefined) lines.push(`password ${password}`, '(shown once; store it now)');
        return { code: 0, stdout: lines.join('\n'), stderr: '' };
      }
      case 'invite': {
        const tenants = await db.query<{ id: string; name: string }>(
          sql`SELECT id, name FROM sd_core.tenants ORDER BY name, id`,
        );
        const id = parsed.values.tenant ?? (tenants.length === 1 ? tenants[0]!.id : undefined);
        if (id === undefined || !tenants.some((t) => t.id === id))
          return fail(
            [
              id === undefined
                ? `${tenants.length} organisations; name one with --tenant <id>`
                : `tenant PL003 no tenant '${id}'`,
              ...tenants.map((t) => `  ${t.id} ${t.name}`),
            ].join('\n'),
          );
        const site = env['PUBLIC_URL']?.replace(/\/+$/, '');
        const { person, link } = await createPeople(db, {
          model: model!,
          mail: !!env['SMTP_URL'] && !!site,
          passwords: env['PASSWORD_LOGIN'] !== 'false',
        }).add(
          { tenantId: id },
          {
            email: pos[1]!,
            roles: parsed.values.roles!.split(',').filter(Boolean),
            ...(parsed.values.name === undefined ? {} : { full_name: parsed.values.name }),
            ...(parsed.values.lang === undefined ? {} : { lang: parsed.values.lang }),
          },
        );
        const lines = [`invited ${person.email} roles ${person.roles.join(',')}`];
        if (link?.sent)
          lines.push(
            `the link goes by email, once the server runs; it works once, until ${link.expires_at}`,
          );
        else if (link)
          lines.push(
            `${site ?? '<address of the server>'}${link.path}`,
            `(shown once; it works once, until ${link.expires_at})`,
          );
        return { code: 0, stdout: lines.join('\n'), stderr: '' };
      }
      case 'outbox': {
        const { show } = parsed.values;
        if (show !== undefined) {
          const [row] = /^[0-9a-f-]{36}$/i.test(show)
            ? await listOutbox(db, { channel: 'email', id: show })
            : [];
          if (!row) return fail(`outbox: no email ${show}`);
          return { code: 0, stdout: emailText(row, env['PUBLIC_URL']), stderr: '' };
        }
        const rows = await listOutbox(db, {
          channel: 'email',
          ...(status ? { status: status as OutboxStatus } : {}),
        });
        // Dated ones and those of a step wait to be written from their record.
        const due = status && status !== 'queued' ? [] : await listDueEmails(db);
        if (!rows.length && !due.length) return { code: 0, stdout: 'outbox: empty', stderr: '' };
        const lines = rows.map((r) => {
          const err = r.last_error ? `  ${r.last_error.split('\n')[0]}` : '';
          return `${r.id} ${r.status} ${r.attempts}x ${r.recipient} "${r.subject}"${err}`;
        });
        for (const d of due)
          lines.push(
            `${d.id} waiting ${d.object}.${d.rule} of ${d.record_id} since ${d.created_at}: written by the server when its turn comes`,
          );
        return { code: 0, stdout: lines.join('\n'), stderr: '' };
      }
      case 'integration': {
        const ints = createIntegrations(db);
        const [sub, tenantId, name] = pos as [string, string, string | undefined];
        const shown = (k: IssuedToken) =>
          `key ${k.id}${k.expires_at ? ` expires ${k.expires_at}` : ''}\n${k.token}\n(shown once; store it now)`;
        const list = (v: string | undefined) => v?.split(',').filter(Boolean);
        if (sub === 'add') {
          const read = list(parsed.values.read);
          const write = list(parsed.values.write);
          const k = await ints.add(tenantId, name!, {
            roles: list(parsed.values.roles) ?? [],
            ...(read || write
              ? { objects: { ...(read ? { read } : {}), ...(write ? { write } : {}) } }
              : {}),
            ...(days === undefined ? {} : { days }),
            ...(parsed.values.rate === undefined ? {} : { rate: Number(parsed.values.rate) }),
          });
          return { code: 0, stdout: `integration ${name}\n${shown(k)}`, stderr: '' };
        }
        if (sub === 'rotate') {
          const k = await ints.rotate(tenantId, name!, days);
          return {
            code: 0,
            stdout: `integration ${name}: old key revoked\n${shown(k)}`,
            stderr: '',
          };
        }
        if (sub === 'revoke') {
          const n = await ints.revoke(tenantId, name!);
          return { code: 0, stdout: `integration ${name}: ${n} key(s) revoked`, stderr: '' };
        }
        const rows = await ints.list(tenantId);
        if (!rows.length) return { code: 0, stdout: 'no integrations', stderr: '' };
        const lines = rows.map((r) => {
          const lim = r.objects
            ? ` read ${[...(r.objects.read ?? [])].join(',') || '-'} write ${(r.objects.write ?? []).join(',') || '-'}`
            : '';
          const key = r.key_id
            ? `key ${r.key_id} used ${r.use_count}x last ${r.last_used_at ?? 'never'}${r.expires_at ? ` expires ${r.expires_at}` : ''}`
            : 'no live key';
          const rate = r.rate_limit ? ` rate ${r.rate_limit}/min` : '';
          return `${r.name} roles ${r.roles.join(',')}${lim}${rate} ${key}`;
        });
        return { code: 0, stdout: lines.join('\n'), stderr: '' };
      }
      case 'webhooks': {
        const rows = await listOutbox(db, {
          channel: 'webhook',
          ...(status ? { status: status as OutboxStatus } : {}),
        });
        if (!rows.length) return { code: 0, stdout: 'webhooks: no deliveries', stderr: '' };
        const lines = rows.map((r) => {
          const last = r.last_error ?? r.response;
          return `${r.id} ${r.status} ${r.attempts}x ${r.recipient} ${r.subject}${last ? `  ${last}` : ''}`;
        });
        return { code: 0, stdout: lines.join('\n'), stderr: '' };
      }
      case 'outbox-retry': {
        const id = pos[0] === 'failed' ? undefined : pos[0];
        if (id !== undefined && !/^[0-9a-f-]{36}$/i.test(id))
          return usage(`outbox-retry needs an email id or 'failed'`);
        const n = await retryOutbox(db, id);
        return { code: 0, stdout: `${n} message(s) queued again`, stderr: '' };
      }
      case 'add-member': {
        const u = await user(pos[1]!);
        const roles = pos[2]!.split(',').filter(Boolean);
        if (!parsed.values.shared && (await pf.passwordFromElsewhere(pos[0]!, u.id)))
          return fail(
            `member PL029 ${u.email} belongs to another tenant, whose admin may know its password\n` +
              '  hint: ask the owner if the account is theirs and to reset the password, then add --shared',
          );
        await pf.addMember(pos[0]!, u.id, roles);
        if (parsed.values.lang !== undefined) await pf.setUserLang(u.id, parsed.values.lang);
        return { code: 0, stdout: `member ${u.email} roles ${roles.join(',')}`, stderr: '' };
      }
      case 'reset-second-step': {
        const was = await createSecondStep(db, { issuer: '' }).resetByEmail(pos[0]!);
        return was
          ? { code: 0, stdout: `second step of ${pos[0]} is off`, stderr: '' }
          : fail(`${pos[0]} has no second step`);
      }
      default: {
        const u = await user(pos[1]!);
        const roles = parsed.values.roles?.split(',').filter(Boolean);
        const k = await pf.issueToken(pos[0]!, u.id, {
          kind: 'api_key',
          ...(roles ? { roles } : {}),
          ...(parsed.values.agent ? { agent: true } : {}),
          ...(parsed.values['key-name'] === undefined ? {} : { name: parsed.values['key-name'] }),
          ...(days === undefined ? {} : { ttlSeconds: Math.round(days * 86400) }),
        });
        const expiry = k.expires_at ? ` expires ${k.expires_at}` : '';
        return {
          code: 0,
          stdout: `${parsed.values.agent ? 'agent key' : 'key'} ${k.id}${expiry}\n${k.token}\n(shown once; store it now)`,
          stderr: '',
        };
      }
    }
  } catch (e) {
    if (e instanceof PlatformError || e instanceof NewerDatabaseError) return fail(e.message);
    if (e instanceof BackupError) return fail(`${parsed.values.out ?? ''} ${e.message}`.trim());
    const pg = e as { code?: string };
    if (pg.code === '23503' || pg.code === '22P02') return fail('tenant PL005 no such tenant');
    throw e;
  } finally {
    await db.close();
  }
}
