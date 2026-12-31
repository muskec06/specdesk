// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The studio's file work (D-091): the same paths, YAML patcher and check as the MCP write
 * tools, with a content tag per file so a stale editor cannot overwrite newer work.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import {
  MigrationError,
  applyMigration,
  countBrokenChecks,
  countTaken,
  stoppedRules,
  strandedSaved,
  formatMigrationIssue,
  planMigration,
  planText,
  toPhysical,
  type Db,
} from '@specdesk/core';
import {
  StudioError,
  type PatchOp,
  type StudioBackend,
  type StudioDiagnostic,
  type StudioPlan,
  type StudioWriteResult,
} from '@specdesk/server';
import { FIELD_TYPES, formatDiagnostic, loadSpecDir } from '@specdesk/spec';
import { z } from 'zod';
import { countLine, planLines, stoppedLines, strandedLines } from './db.js';
import { refreshTypes } from './types.js';
import { checkDir } from './index.js';
import { appFile, dropObjectRefs, patchYaml, SPEC_PATH } from './mcp-write.js';
import { renderCommand } from './render.js';
import { createSandboxes } from './sandbox.js';
import { accessProblem, appRoles, scaffoldObject } from './scaffold.js';
import { propose, readTables, writeObjects, type SheetSpec } from './scaffold-sheet.js';

/** The one file an app can lack and still be edited: menu and pages start in it (faz-19/04). */
const APP_VIEWS = 'views/_app.yaml';

/** Short content tag of a file text. */
export const tagOf = (text: string): string =>
  createHash('sha256').update(text).digest('hex').slice(0, 12);

/** Objects as the studio sends them back; what they may hold is up to `check`. */
const NAME = z.string().regex(/^[a-z][a-z0-9_]{0,62}$/, 'lower_snake_case, starting with a letter');
const SHEET_OBJECTS = z
  .array(
    z.strictObject({
      name: NAME,
      label: z.string().min(1).max(200),
      title_field: NAME.optional(),
      fields: z
        .array(
          z.strictObject({
            name: NAME,
            label: z.string().min(1).max(200),
            type: z.enum(FIELD_TYPES),
            required: z.literal(true).optional(),
            unique: z.literal(true).optional(),
            format: z.enum(['email', 'url']).optional(),
            to: NAME.optional(),
            options: z
              .array(z.strictObject({ value: z.string().min(1), label: z.string().min(1) }))
              .min(1)
              .optional(),
            scale: z.number().int().min(0).max(6).optional(),
          }),
        )
        .min(1)
        .max(200),
    }),
  )
  .min(1)
  .max(50);

interface CheckJson {
  ok: boolean;
  summary: string;
  diagnostics: (StudioDiagnostic & { col: number })[];
  warnings?: (StudioDiagnostic & { col: number })[];
}

export interface StudioBackendOptions {
  /** The served database: enables plan and apply (D-097). */
  db?: Db;
}

export function createStudioBackend(
  appDir: string,
  opts: StudioBackendOptions = {},
): StudioBackend {
  const dir = resolve(appDir);
  const prefix = `${dir}/`;
  const rel = (line: string) => line.replaceAll(prefix, '');

  /** The model on disk, or a plan result with its check lines. */
  const loadModel = async () => {
    const { model, diagnostics } = await loadSpecDir(dir);
    if (model) return model;
    const n = diagnostics.length;
    return {
      ok: false,
      pending: false,
      applied: false,
      lines: diagnostics.map((d) => rel(formatDiagnostic(d))),
      summary: `spec has ${n} error${n === 1 ? '' : 's'}; fix them before migrating`,
    } satisfies StudioPlan;
  };
  const migration = (db: Db): Pick<StudioBackend, 'plan' | 'apply' | 'broken'> => ({
    async broken(path, ops, tenantId) {
      const { file, next } = await unsaved(path, ops);
      const { model } = await loadSpecDir(dir, { [file]: next });
      const object = /^objects\/(\w+)\.ya?ml$/.exec(path)?.[1];
      // While the file has a mistake there is no rule to ask.
      if (!model || !object) return [];
      const found = await countBrokenChecks(db, model, toPhysical(model), {
        object,
        tenantId,
        // Asked again with every change of a rule.
        max: 20_000,
      });
      const taken = await countTaken(db, toPhysical(model), { object, tenantId });
      return [
        ...found,
        ...taken.map((t) => ({
          check: `unique ${t.fields.join(', ')}`,
          count: t.count,
          example: t.example.join(', '),
          more: false,
        })),
      ].map(({ check, count, example, more }) => ({
        check,
        count,
        example,
        ...(more ? { more } : {}),
      }));
    },
    async plan(tenantId) {
      const model = await loadModel();
      if ('ok' in model) return model;
      const plan = await planMigration(db, toPhysical(model), tenantId ? { tenantId } : {});
      return {
        ok: plan.refused.length === 0,
        pending: plan.ops.length > 0 || plan.refused.length > 0,
        applied: false,
        lines: [
          ...planLines(plan, false),
          ...stoppedLines(await stoppedRules(db, model, toPhysical(model), tenantId)),
          ...strandedLines(await strandedSaved(db, model, toPhysical(model), tenantId)),
        ],
        summary: countLine(plan, 'planned'),
      };
    },
    async apply({ allowDestructive, tenantId }) {
      const model = await loadModel();
      if ('ok' in model) return model;
      try {
        // Told once more after it: the page shows either.
        const stopped = await stoppedRules(db, model, toPhysical(model), tenantId);
        const plan = await applyMigration(db, toPhysical(model), {
          allowDestructive,
          model,
          tenantId,
        });
        return {
          ok: true,
          pending: false,
          applied: planText(plan).length > 0,
          lines: [
            ...planText(plan),
            ...stoppedLines(stopped),
            ...strandedLines(await strandedSaved(db, model, toPhysical(model), tenantId)),
          ],
          summary: countLine(plan, 'applied'),
        };
      } catch (e) {
        if (!(e instanceof MigrationError)) throw e;
        return {
          ok: false,
          pending: true,
          applied: false,
          lines: e.issues.map(formatMigrationIssue),
          summary: 'nothing applied',
        };
      }
    },
  });

  const check = async (overrides?: Record<string, string>) => {
    const r = await checkDir(dir, { json: true, all: true, ...(overrides ? { overrides } : {}) });
    const j = JSON.parse(r.stdout) as CheckJson;
    const out = (list: CheckJson['diagnostics']) =>
      list.map(({ file, line, code, message, hint }) => ({
        file: file.startsWith(prefix) ? file.slice(prefix.length) : file,
        line,
        code,
        message,
        hint,
      }));
    return {
      ok: j.ok,
      summary: j.summary,
      diagnostics: out(j.diagnostics),
      ...(j.warnings?.length ? { warnings: out(j.warnings) } : {}),
    };
  };

  const sandboxes = createSandboxes();

  const fileOf = (path: string): string => {
    const f = appFile(dir, path, SPEC_PATH, 'app.yaml, objects/<name>.yaml or views/<name>.yaml');
    if (typeof f !== 'string') throw new StudioError('ST001', path, `'${path}' is not a spec file`);
    return f;
  };

  /** A file with edits nobody saved. */
  const unsaved = async (path: string, ops: PatchOp[]) => {
    const file = fileOf(path);
    const text = existsSync(file) ? await readFile(file, 'utf8') : '';
    const next = ops.length ? patchYaml(text, ops) : text;
    if (typeof next !== 'string')
      throw new StudioError('ST001', path, next.stderr.replace(/^mcp /, '').split('\n')[0]!);
    return { file, next };
  };

  const current = async (path: string, file: string, base: string | undefined) => {
    const text = existsSync(file) ? await readFile(file, 'utf8') : undefined;
    if (base !== undefined && (text === undefined ? '' : tagOf(text)) !== base)
      throw new StudioError(
        'ST002',
        path,
        `'${path}' changed since it was read (now ${text === undefined ? 'deleted' : tagOf(text)})`,
      );
    return text;
  };

  const save = async (
    file: string,
    text: string,
    dryRun: boolean,
    changes: string[],
  ): Promise<StudioWriteResult> => {
    const c = await check({ [file]: text });
    if (!dryRun) {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, text);
      if (c.ok) await refreshTypes(dir);
    }
    return {
      ok: c.ok,
      written: !dryRun,
      tag: tagOf(text),
      text,
      changes,
      diagnostics: c.diagnostics,
    };
  };

  return {
    async files() {
      const paths: string[] = [];
      for (const name of ['app.yaml', 'app.yml']) if (existsSync(join(dir, name))) paths.push(name);
      for (const sub of ['objects', 'views']) {
        const d = join(dir, sub);
        if (!existsSync(d)) continue;
        for (const f of (await readdir(d)).sort())
          if (SPEC_PATH.test(`${sub}/${f}`)) paths.push(`${sub}/${f}`);
      }
      return Promise.all(
        paths.map(async (path) => ({ path, tag: tagOf(await readFile(join(dir, path), 'utf8')) })),
      );
    },
    async read(path) {
      const file = fileOf(path);
      if (!existsSync(file) && path === APP_VIEWS) return { path, text: '', tag: '' };
      if (!existsSync(file)) throw new StudioError('ST004', path, `'${path}' does not exist`);
      const text = await readFile(file, 'utf8');
      return { path, text, tag: tagOf(text) };
    },
    async patch(path, ops, opts) {
      const file = fileOf(path);
      const text = (await current(path, file, opts.base)) ?? (path === APP_VIEWS ? '' : undefined);
      if (text === undefined) throw new StudioError('ST004', path, `'${path}' does not exist`);
      const changes: string[] = [];
      const next = patchYaml(text, ops, changes);
      if (typeof next !== 'string')
        throw new StudioError('ST001', path, next.stderr.replace(/^mcp /, '').split('\n')[0]!);
      return save(file, next, opts.dryRun, changes);
    },
    async write(path, yaml, opts) {
      const file = fileOf(path);
      await current(path, file, opts.base);
      if (yaml.trim() === '')
        throw new StudioError('ST001', path, 'empty text; deleting is not supported here');
      return save(file, yaml, opts.dryRun, []);
    },
    async check() {
      const [c, roles] = await Promise.all([check(), appRoles(dir)]);
      return { ...c, ...(roles ? { roles } : {}) };
    },
    async model() {
      return (await loadSpecDir(dir)).model;
    },
    async sandbox(path, ops, as) {
      const { file, next } = await unsaved(path, ops);
      const { model, diagnostics } = await loadSpecDir(dir, { [file]: next });
      if (!model) return { lines: diagnostics.map((x) => rel(formatDiagnostic(x))) };
      if (as !== undefined && !model.app.roles.includes(as))
        return { lines: [`unknown role '${as}'; roles: ${model.app.roles.join(', ')}`] };
      try {
        return { id: await sandboxes.open(model, as) };
      } catch (e) {
        // Sample records an object cannot take, e.g. a formula that divides by zero.
        return { lines: [`no preview with sample data: ${(e as Error).message.split('\n')[0]!}`] };
      }
    },
    sandboxGet: (id, url) => sandboxes.get(id, url),
    close: () => sandboxes.close(),
    async preview(path, ops, route, as) {
      if (!route.startsWith('/') || route.startsWith('/studio'))
        throw new StudioError('ST001', route, 'preview a screen route like /<object>');
      const { file, next } = await unsaved(path, ops);
      const r = await renderCommand(
        ['--text', dir, route, ...(as === undefined ? [] : [`--as=${as}`])],
        {},
        { [file]: next },
      );
      return { code: r.code, text: (r.stdout || r.stderr).replaceAll(prefix, '') };
    },
    ...(opts.db ? migration(opts.db) : {}),
    async deleteObject(name) {
      const path = `objects/${name}.yaml`;
      const file = fileOf(path);
      if (!existsSync(file)) throw new StudioError('ST004', path, `'${path}' does not exist`);
      const before = new Set((await check()).diagnostics.map((d) => `${d.file} ${d.message}`));
      const touched = [file, join(dir, 'views', `${name}.yaml`), join(dir, APP_VIEWS)];
      const old = await Promise.all(
        touched.map((f) => (existsSync(f) ? readFile(f, 'utf8') : undefined)),
      );
      const deleted = [path, ...(await dropObjectRefs(dir, file))];
      await rm(file);
      const broken = (await check()).diagnostics.find((d) => !before.has(`${d.file} ${d.message}`));
      if (!broken) {
        await refreshTypes(dir);
        return { deleted };
      }
      await Promise.all(
        touched.map((f, i) => (old[i] === undefined ? undefined : writeFile(f, old[i]))),
      );
      throw new StudioError(
        'ST001',
        name,
        `'${name}' is still needed: ${broken.file}:${broken.line} ${broken.message}`,
      );
    },
    async propose(files) {
      const read = readTables(files);
      if (typeof read === 'string') throw new StudioError('ST001', 'files', read);
      return (await propose(dir, read)).map(({ object: o, source }) => ({
        name: o.name,
        label: o.label,
        ...(o.title_field ? { title_field: o.title_field } : {}),
        fields: o.fields,
        left: o.left,
        rows: o.rows,
        ...source,
      }));
    },
    async createObjects(sent, access) {
      const parsed = SHEET_OBJECTS.safeParse(sent);
      if (!parsed.success) {
        const i = parsed.error.issues[0]!;
        throw new StudioError('ST001', ['objects', ...i.path].join('.'), i.message);
      }
      const objects = parsed.data;
      const roles = (await appRoles(dir)) ?? [];
      const wrong = accessProblem(roles, access);
      if (wrong) throw new StudioError('ST001', 'access', wrong);
      const there = objects.find((o) => existsSync(join(dir, 'objects', `${o.name}.yaml`)));
      if (there)
        throw new StudioError('ST001', there.name, `object '${there.name}' already exists`);
      const before = new Set((await check()).diagnostics.map((d) => `${d.file} ${d.message}`));
      const { undo } = await writeObjects(dir, objects as SheetSpec[], roles, {
        views: false,
        access,
      });
      const broken = (await check()).diagnostics.find((d) => !before.has(`${d.file} ${d.message}`));
      if (broken) {
        await undo();
        throw new StudioError(
          'ST001',
          broken.file,
          `${broken.file}:${broken.line} ${broken.message}`,
        );
      }
      return { names: objects.map((o) => o.name) };
    },
    async createObject(name, fields, access) {
      const r = await scaffoldObject(dir, name, fields, {
        views: false,
        ...(access ? { access } : {}),
      });
      if (r.code !== 0) {
        const line = (r.stderr || r.stdout).split('\n')[0]!.replace(/^cli /, '');
        throw new StudioError('ST001', name, line);
      }
      const path = `objects/${name}.yaml`;
      const text = await readFile(join(dir, path), 'utf8');
      const c = await check();
      return {
        ok: c.ok,
        written: true,
        tag: tagOf(text),
        text,
        changes: [r.stdout.split('\n')[0]!],
        diagnostics: c.diagnostics,
      };
    },
  };
}
