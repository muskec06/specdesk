// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The studio's file work (D-091): the same paths, YAML patcher and check as the MCP write
 * tools, with a content tag per file so a stale editor cannot overwrite newer work.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import {
  StudioError,
  type StudioBackend,
  type StudioDiagnostic,
  type StudioWriteResult,
} from '@specdesk/server';
import { checkDir } from './index.js';
import { appFile, patchYaml, SPEC_PATH } from './mcp-write.js';
import { renderCommand } from './render.js';
import { scaffoldObject } from './scaffold.js';

/** Short content tag of a file text. */
export const tagOf = (text: string): string =>
  createHash('sha256').update(text).digest('hex').slice(0, 12);

interface CheckJson {
  ok: boolean;
  summary: string;
  diagnostics: (StudioDiagnostic & { col: number })[];
}

export function createStudioBackend(appDir: string): StudioBackend {
  const dir = resolve(appDir);
  const prefix = `${dir}/`;

  const check = async (overrides?: Record<string, string>) => {
    const r = await checkDir(dir, { json: true, all: true, ...(overrides ? { overrides } : {}) });
    const j = JSON.parse(r.stdout) as CheckJson;
    return {
      ok: j.ok,
      summary: j.summary,
      diagnostics: j.diagnostics.map(({ file, line, code, message, hint }) => ({
        file: file.startsWith(prefix) ? file.slice(prefix.length) : file,
        line,
        code,
        message,
        hint,
      })),
    };
  };

  const fileOf = (path: string): string => {
    const f = appFile(dir, path, SPEC_PATH, 'app.yaml, objects/<name>.yaml or views/<name>.yaml');
    if (typeof f !== 'string') throw new StudioError('ST001', path, `'${path}' is not a spec file`);
    return f;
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
      if (!existsSync(file)) throw new StudioError('ST004', path, `'${path}' does not exist`);
      const text = await readFile(file, 'utf8');
      return { path, text, tag: tagOf(text) };
    },
    async patch(path, ops, opts) {
      const file = fileOf(path);
      const text = await current(path, file, opts.base);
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
    check: () => check(),
    async preview(path, ops, route) {
      const file = fileOf(path);
      if (!route.startsWith('/') || route.startsWith('/studio'))
        throw new StudioError('ST001', route, 'preview a screen route like /<object>');
      const text = existsSync(file) ? await readFile(file, 'utf8') : '';
      const next = ops.length ? patchYaml(text, ops) : text;
      if (typeof next !== 'string')
        throw new StudioError('ST001', path, next.stderr.replace(/^mcp /, '').split('\n')[0]!);
      const r = await renderCommand(['--text', dir, route], {}, { [file]: next });
      return { code: r.code, text: (r.stdout || r.stderr).replaceAll(prefix, '') };
    },
    async createObject(name, fields) {
      const r = await scaffoldObject(dir, name, fields);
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
