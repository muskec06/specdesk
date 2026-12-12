// SPDX-License-Identifier: AGPL-3.0-or-later
import { parseArgs } from 'node:util';
import {
  PlatformError,
  createPgDb,
  createPgliteDb,
  createPlatform,
  ensurePlatformSchema,
  type Db,
} from '@specdesk/core';
import type { CliResult } from './index.js';

export const ADMIN_USAGE = [
  'usage: specdesk admin <command> [--pglite <path>] (or DATABASE_URL)',
  '  create-tenant <name>',
  '  create-user <email> [--name <full name>]   password from SPECDESK_PASSWORD or --password',
  '  add-member <tenant-id> <email> <role,role>',
  '  create-key <tenant-id> <email> [--roles a,b] [--key-name <n>] [--days <n>]',
].join('\n');

const COMMANDS: Record<string, number> = {
  'create-tenant': 1,
  'create-user': 1,
  'add-member': 3,
  'create-key': 2,
};

const usage = (message: string): CliResult => ({
  code: 2,
  stdout: '',
  stderr: `cli ${message}\n  hint: run 'specdesk admin' for usage`,
});

const fail = (message: string): CliResult => ({ code: 1, stdout: '', stderr: message });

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
        password: { type: 'string' },
        roles: { type: 'string' },
        'key-name': { type: 'string' },
        days: { type: 'string' },
      },
    });
  } catch (e) {
    return usage((e as Error).message.split('\n')[0]!);
  }
  const [cmd, ...pos] = parsed.positionals;
  if (cmd === undefined) return { code: 0, stdout: ADMIN_USAGE, stderr: '' };
  const arity = COMMANDS[cmd];
  if (arity === undefined) return usage(`unknown admin command '${cmd}'`);
  if (pos.length !== arity) return usage(`${cmd} needs ${arity} argument(s)`);
  const days = parsed.values.days === undefined ? undefined : Number(parsed.values.days);
  if (days !== undefined && !(days > 0)) return usage(`invalid --days '${parsed.values.days}'`);
  const url = env['DATABASE_URL'];
  if (parsed.values.pglite === undefined && !url) {
    return usage('no database: pass --pglite <path> or set DATABASE_URL');
  }

  const db: Db =
    parsed.values.pglite !== undefined
      ? await createPgliteDb(parsed.values.pglite)
      : createPgDb(url!);
  try {
    await ensurePlatformSchema(db);
    const pf = createPlatform(db);
    const user = async (email: string) => {
      const u = await pf.findUserByEmail(email);
      if (!u) throw new PlatformError('user.email', 'PL004', `no user '${email}'`);
      return u;
    };
    switch (cmd) {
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
        });
        const note = password === undefined ? ' (no password: API keys only)' : '';
        return { code: 0, stdout: `user ${u.id} ${u.email}${note}`, stderr: '' };
      }
      case 'add-member': {
        const u = await user(pos[1]!);
        const roles = pos[2]!.split(',').filter(Boolean);
        await pf.addMember(pos[0]!, u.id, roles);
        return { code: 0, stdout: `member ${u.email} roles ${roles.join(',')}`, stderr: '' };
      }
      default: {
        const u = await user(pos[1]!);
        const roles = parsed.values.roles?.split(',').filter(Boolean);
        const k = await pf.issueToken(pos[0]!, u.id, {
          kind: 'api_key',
          ...(roles ? { roles } : {}),
          ...(parsed.values['key-name'] === undefined ? {} : { name: parsed.values['key-name'] }),
          ...(days === undefined ? {} : { ttlSeconds: Math.round(days * 86400) }),
        });
        const expiry = k.expires_at ? ` expires ${k.expires_at}` : '';
        return {
          code: 0,
          stdout: `key ${k.id}${expiry}\n${k.token}\n(shown once; store it now)`,
          stderr: '',
        };
      }
    }
  } catch (e) {
    if (e instanceof PlatformError) return fail(e.message);
    const pg = e as { code?: string };
    if (pg.code === '23503' || pg.code === '22P02') return fail('tenant PL005 no such tenant');
    throw e;
  } finally {
    await db.close();
  }
}
