// SPDX-License-Identifier: AGPL-3.0-or-later
import { parseArgs } from 'node:util';
import {
  MigrationError,
  applyMigration,
  createPgDb,
  createPgliteDb,
  formatMigrationIssue,
  planMigration,
  planText,
  toPhysical,
  type Db,
} from '@specdesk/core';
import { createServer } from '@specdesk/server';
import { formatDiagnostic, loadSpecDir } from '@specdesk/spec';
import type { CliResult } from './index.js';

export const SERVE_USAGE =
  'usage: specdesk serve <dir> [--pglite <path>] [--port <n>] [--host <addr>] [--migrate]';

const usage = (message: string): CliResult => ({
  code: 2,
  stdout: '',
  stderr: `cli ${message}\n  hint: ${SERVE_USAGE.replace('usage: ', '')}`,
});

export interface Serving {
  result: CliResult;
  /** Stops the server and closes the database; set while it is running. */
  close?: () => Promise<void>;
}

/** `specdesk serve <dir>`: serve the app spec as a REST API (D-032). */
export async function serveCommand(
  args: readonly string[],
  env: Record<string, string | undefined> = process.env,
): Promise<Serving> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      options: {
        pglite: { type: 'string' },
        port: { type: 'string' },
        host: { type: 'string' },
        migrate: { type: 'boolean' },
      },
    });
  } catch (e) {
    return { result: usage((e as Error).message.split('\n')[0]!) };
  }
  const [dir, ...extra] = parsed.positionals;
  if (dir === undefined || extra.length) return { result: usage('serve needs one app directory') };
  const port = Number(parsed.values.port ?? env['PORT'] ?? 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    return { result: usage(`invalid port '${parsed.values.port ?? ''}'`) };
  }
  const url = env['DATABASE_URL'];
  if (parsed.values.pglite === undefined && !url) {
    return { result: usage('no database: pass --pglite <path> or set DATABASE_URL') };
  }

  const { model, diagnostics } = await loadSpecDir(dir);
  if (!model) {
    const lines = diagnostics.map(formatDiagnostic);
    lines.push(`spec has ${diagnostics.length} error(s); run specdesk check`);
    return { result: { code: 1, stdout: lines.join('\n'), stderr: '' } };
  }
  const db: Db =
    parsed.values.pglite !== undefined
      ? await createPgliteDb(parsed.values.pglite)
      : createPgDb(url!);
  const fail = async (lines: string[]): Promise<Serving> => {
    await db.close();
    return { result: { code: 1, stdout: lines.join('\n'), stderr: '' } };
  };

  const physical = toPhysical(model);
  const notes: string[] = [];
  try {
    if (parsed.values.migrate) {
      const n = planText(await applyMigration(db, physical)).length;
      if (n) notes.push(`${n} change(s) applied`);
    } else {
      const plan = await planMigration(db, physical);
      if (plan.ops.length || plan.refused.length) {
        return fail([
          ...planText(plan),
          'database is behind the spec; run specdesk db apply or pass --migrate',
        ]);
      }
    }
  } catch (e) {
    if (!(e instanceof MigrationError)) throw e;
    return fail([...e.issues.map(formatMigrationIssue), 'nothing applied']);
  }

  const app = await createServer({ db, model });
  const address = await app.listen({ port, host: parsed.values.host ?? '127.0.0.1' });
  const objects = model.objects.length;
  notes.unshift(`serving ${model.app.name} (${objects} objects) on ${address}/api/v1`);
  return {
    result: { code: 0, stdout: notes.join('\n'), stderr: '' },
    close: async () => {
      await app.close();
      await db.close();
    },
  };
}
