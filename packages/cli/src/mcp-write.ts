// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * MCP write tools (faz-6/02a, D-083): spec_write, spec_patch, hook_write. Every write answers
 * with the `check` text, so the agent sees the effect of its change in the same call.
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, join, relative, resolve, sep } from 'node:path';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import ts from 'typescript';
import {
  isMap,
  isPair,
  isScalar,
  isSeq,
  parseDocument,
  visit,
  type Document,
  type Pair,
  type Scalar,
  type YAMLMap,
  type YAMLSeq,
} from 'yaml';
import { z } from 'zod';
import { checkDir, type CliResult } from './index.js';
import { checkWritten } from './types.js';
import { appRoles, removeFromMenu, rolesIn, sampleNote } from './scaffold.js';
import { keepLines } from './yaml-style.js';

export const SPEC_PATH =
  /^(app\.ya?ml|objects\/[a-z][a-z0-9_]*\.ya?ml|views\/[a-z_][a-z0-9_]*\.ya?ml)$/;
const HOOK_PATH = /^hooks\/[A-Za-z0-9_]+\.ts$/;

const fail = (message: string, hint: string): CliResult => ({
  code: 1,
  stdout: '',
  stderr: `mcp ${message}\n  hint: ${hint}`,
});

/** The file `path` names inside `dir`, or an error when it escapes or is the wrong kind. */
export function appFile(dir: string, path: string, kind: RegExp, what: string): string | CliResult {
  const abs = resolve(dir, path);
  const rel = relative(resolve(dir), abs).split(sep).join('/');
  if (rel.startsWith('..') || !kind.test(rel))
    return fail(`'${path}' is not ${what}`, `paths are relative to the app: ${what}`);
  return join(dir, rel);
}

/** Writes (unless dry) and returns the `check` text of the app with that file's new text. */
async function writeAndCheck(dir: string, file: string, text: string, dry: boolean, whole = false) {
  const sample = await sampleFor(dir, file, text);
  const hooks = file.endsWith('.ts');
  if (dry) {
    const r = await checkDir(dir, { overrides: { [file]: text, ...sample }, file, hooks });
    return { ...r, stdout: `dry run, nothing written\n${r.stdout}` };
  }
  const old = whole && existsSync(file) ? await readFile(file, 'utf8') : undefined;
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, text);
  for (const [f, t] of Object.entries(sample)) await writeFile(f, t);
  const r = await checkWritten(dir, { file, hooks });
  // A whole-file write over an existing file is how agents lose pages and views they did
  // not mean to touch (faz-9/08a): name what went away.
  const lost = old === undefined ? [] : droppedKeys(old, text);
  const note = lost.length
    ? `; dropped ${lost.slice(0, 6).join(', ')}${lost.length > 6 ? ', ...' : ''} (spec_patch changes part of a file)`
    : '';
  const also = Object.keys(sample).length ? '; objects/note.yaml (sample) got the new roles' : '';
  return {
    ...r,
    stdout: `wrote ${relative(dir, file)}${note}${also}\n${unusable(text)}${r.stdout}`,
  };
}

/**
 * New roles in app.yaml: the untouched sample `note` follows them, so it does not fail the
 * check with roles that are gone (faz-18/02a). A `note` somebody changed is left alone.
 */
async function sampleFor(dir: string, file: string, text: string): Promise<Record<string, string>> {
  if (relative(dir, file) !== 'app.yaml') return {};
  const note = join(dir, 'objects', 'note.yaml');
  try {
    const [old, now] = [await appRoles(dir), rolesIn(text)];
    if (!old || !now?.length || !existsSync(note)) return {};
    const next = sampleNote(now);
    const cur = await readFile(note, 'utf8');
    return cur === sampleNote(old) && cur !== next ? { [note]: next } : {};
  } catch {
    return {}; // An app.yaml that does not parse is reported by the check.
  }
}

/** An object nobody has permissions on passes the check but every call fails with PE001. */
function unusable(text: string): string {
  const v = parseDocument(text).toJS() as unknown;
  if (!v || typeof v !== 'object' || !('object' in v) || 'views' in v || 'permissions' in v)
    return '';
  return 'note: no permissions, so no role can use it; add permissions: { <role>: all }\n';
}

/** Keys (two levels deep, e.g. pages.overview) in `before` that `after` no longer has. */
export function droppedKeys(before: string, after: string): string[] {
  const keys = (text: string): Set<string> => {
    const out = new Set<string>();
    const v = parseDocument(text).toJS() as unknown;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
    for (const [k, inner] of Object.entries(v as Record<string, unknown>)) {
      out.add(k);
      if (inner && typeof inner === 'object' && !Array.isArray(inner))
        for (const k2 of Object.keys(inner)) out.add(`${k}.${k2}`);
    }
    return out;
  };
  const a = keys(after);
  const gone = [...keys(before)].filter((k) => !a.has(k));
  // Name a dropped parent once, not each of its children.
  return gone.filter((k) => !k.includes('.') || !gone.includes(k.split('.')[0]!));
}

/** Paths in the document that end with `want` (e.g. list.columns -> views.list.columns). */
function pathsEndingWith(doc: Document, want: readonly (string | number)[]): string[] {
  const out: string[] = [];
  const walk = (node: unknown, at: (string | number)[]) => {
    if (at.length > want.length && want.every((w, i) => at[at.length - want.length + i] === w))
      out.push(at.join('.'));
    if (isMap(node))
      for (const p of node.items)
        if (isScalar(p.key)) walk(p.value, [...at, p.key.value as string]);
  };
  walk(doc.contents, []);
  return out;
}

/**
 * One patch step. `rename` and `move` (studio, D-094) rename a map key in place or move an
 * item by that many places; the MCP tool only exposes set and remove.
 */
export type PatchOp = {
  at: string;
  set?: unknown;
  remove?: boolean;
  rename?: string;
  move?: number;
};

/**
 * The YAML node for a patch value, so later ops can reach inside it. A small map or list joins
 * a parent whose items are all one-line flow collections in the same flow style.
 */
function valueNode(doc: Document, parent: unknown, value: unknown, existing?: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  const node = doc.createNode(value);
  // A language map ({ en: ..., tr: ... }) stays on one line when short, as the specs write it.
  if (
    isMap(node) &&
    node.items.length > 0 &&
    node.items.every((p: Pair) => {
      const k: unknown = p.key;
      return isScalar(k) && /^[a-z]{2}$/.test(String(k.value)) && isScalar(p.value);
    }) &&
    JSON.stringify(value).length <= 80
  ) {
    node.flow = true;
    return node;
  }
  // An option that gets a label stays on its line: `- open` -> `- { value: open, label: .. }`.
  if (isScalar(existing) && isSeq(parent) && isMap(node)) {
    node.flow = true;
    return node;
  }
  // Replacing a list or map whose items were one-line collections: new items look the same.
  if ((isSeq(existing) || isMap(existing)) && (isSeq(node) || isMap(node))) {
    const old = existing.items.map((i) => (isPair(i) ? i.value : i));
    const oldFlow =
      old.some((v) => isMap(v) || isSeq(v)) &&
      old.every((v) => !(isMap(v) || isSeq(v)) || v.flow === true);
    if (oldFlow)
      for (const i of node.items as unknown[]) {
        const v: unknown = isPair(i) ? i.value : i;
        if (isMap(v) || isSeq(v)) v.flow = true;
      }
    node.flow = existing.flow ?? false;
    return node;
  }
  // Short lists of plain values inside a new value are one-line when the file writes them so.
  if (hasFlowList(doc) && (isMap(node) || isSeq(node))) {
    if (scalarList(node)) node.flow = true;
    flowScalarLists(node);
  }
  const siblings = isMap(parent) || isSeq(parent) ? parent.items : [];
  const values = siblings.map((i) => (isPair(i) ? i.value : i));
  const flowSiblings =
    values.length > 0 && values.every((v) => (isMap(v) || isSeq(v)) && v.flow === true);
  const small = JSON.stringify(value).length <= 80;
  if (flowSiblings && small && (isMap(node) || isSeq(node))) node.flow = true;
  return node;
}

const scalarList = (n: unknown): n is YAMLSeq =>
  isSeq(n) && n.items.every((i) => isScalar(i)) && JSON.stringify(n.toJSON()).length <= 80;

/** Whether the document already has a one-line list of plain values. */
function hasFlowList(doc: Document): boolean {
  let found = false;
  visit(doc, {
    Seq(_, n) {
      if (n.flow && scalarList(n)) {
        found = true;
        return visit.BREAK;
      }
    },
  });
  return found;
}

function flowScalarLists(node: YAMLMap | YAMLSeq): void {
  for (const i of node.items) {
    const v: unknown = isPair(i) ? i.value : i;
    if (scalarList(v)) v.flow = true;
    else if (isMap(v) || isSeq(v)) flowScalarLists(v);
  }
}

/** Applies patch operations to YAML text, keeping comments; returns text or an error line. */
export function patchYaml(
  text: string,
  ops: readonly PatchOp[],
  log: string[] = [],
): string | CliResult {
  const doc = parseDocument(text);
  if (doc.errors.length)
    return fail(`file does not parse: ${doc.errors[0]!.message.split('\n')[0]}`, 'use spec_write');
  for (const op of ops) {
    const path: (string | number)[] = op.at
      .split('.')
      .map((p) => (/^\d+$/.test(p) ? Number(p) : p));
    if (path.some((p) => p === ''))
      return fail(`bad path '${op.at}'`, 'write it like fields.qty.min');
    // `qty: int` is short for `qty: { type: int }`: a setting of the field needs the long form.
    const field = path.slice(0, -1);
    if (op.set !== undefined && field.at(-2) === 'fields') {
      const short = doc.getIn(field, true);
      if (isScalar(short) && typeof short.value === 'string')
        doc.setIn(field, doc.createNode({ type: short.value }, { flow: true }));
    }
    const parent = path.length > 1 ? doc.getIn(field, true) : doc.contents;
    // `list.-` appends to a list (JSON Pointer style), since agents reach for it first.
    if (path.at(-1) === '-') {
      const near = parent === undefined ? pathsEndingWith(doc, path.slice(0, -1)) : [];
      // The first of a list that is not there yet: `menu.-` in a file without a menu.
      if (parent === undefined && !near.length && path.length === 2 && path[0] !== 'views')
        if (op.set !== undefined && !op.remove) {
          doc.setIn(field, doc.createNode([op.set]));
          log.push(`added ${field.join('.')}`);
          continue;
        }
      if (!isSeq(parent) || op.remove) {
        return fail(
          `'${op.at}' appends only to a list`,
          near.length
            ? `did you mean '${near[0]}.-'?`
            : path[0] === 'views' && doc.has('object') && !doc.has('views')
              ? `views of '${String(doc.get('object'))}' are in views/${String(doc.get('object'))}.yaml`
              : 'point at a list, e.g. blocks.-',
        );
      }
      path[path.length - 1] = parent.items.length;
    }
    if (op.rename !== undefined || op.move !== undefined) {
      const key = path.at(-1);
      const items = isMap(parent) || isSeq(parent) ? parent.items : undefined;
      const i = isMap(parent)
        ? // A key an earlier op of this patch made is a plain string.
          parent.items.findIndex((p) => (isScalar(p.key) ? p.key.value : p.key) === key)
        : typeof key === 'number'
          ? key
          : -1;
      if (!items || i < 0 || i >= items.length)
        return fail(`nothing at '${op.at}'`, 'check the path with objects');
      if (op.rename !== undefined) {
        if (!isMap(parent) || !/^[a-z][a-z0-9_]*$/.test(op.rename))
          return fail(`cannot rename '${op.at}' to '${op.rename}'`, 'rename map keys to a_name');
        if (parent.has(op.rename))
          return fail(`'${op.rename}' already exists`, 'pick another name');
        (parent.items[i] as Pair<Scalar>).key = doc.createNode(op.rename) as Scalar;
        log.push(`renamed ${path.join('.')} to ${op.rename}`);
      } else {
        const to = Math.min(items.length - 1, Math.max(0, i + Math.trunc(op.move!)));
        const [item] = items.splice(i, 1);
        items.splice(to, 0, item!);
        log.push(`moved ${path.join('.')} to place ${to + 1}`);
      }
    } else if (op.remove) {
      if (!doc.hasIn(path)) {
        const near = pathsEndingWith(doc, path);
        return fail(
          `nothing at '${op.at}'`,
          near.length ? `did you mean '${near[0]}'?` : 'check the path with objects',
        );
      }
      doc.deleteIn(path);
      log.push(`removed ${path.join('.')}`);
    } else if (op.set === undefined) {
      return fail(`'${op.at}' needs set or remove`, '{at, set: <value>} or {at, remove: true}');
    } else {
      if (parent !== undefined && parent !== null && !isMap(parent) && !isSeq(parent))
        return fail(`'${op.at}' is inside a plain value`, 'set the parent instead');
      log.push(`${doc.hasIn(path) ? 'replaced' : 'added'} ${path.join('.')}`);
      doc.setIn(path, valueNode(doc, parent, op.set, doc.getIn(path, true)));
    }
  }
  // No folding: long one-line fields stay on one line, as people and agents wrote them.
  return keepLines(text, doc.toString({ lineWidth: 0 }));
}

/** Syntax problems of a hook file as `file:line HK002 message` lines (empty when fine). */
export function hookSyntax(file: string, text: string): string[] {
  const out = ts.transpileModule(text, {
    fileName: file,
    reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const lines = (out.diagnostics ?? []).map((d) => {
    const line =
      d.file && d.start !== undefined ? d.file.getLineAndCharacterOfPosition(d.start).line + 1 : 1;
    return `${file}:${line} HK002 ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`;
  });
  if (lines.length) return lines;
  // Node warns once that stripTypeScriptTypes is experimental; agents read it as an error.
  const emit = process.emitWarning;
  process.emitWarning = () => undefined;
  try {
    stripTypeScriptTypes(text);
  } catch (e) {
    return [`${file}:1 HK002 ${(e as Error).message.split('\n')[0]}`];
  } finally {
    process.emitWarning = emit;
  }
  return [];
}

/**
 * A CLI result as an MCP tool result; paths are shown relative to the app dir (D-089), so
 * agents read `objects/x.yaml:3 ...` instead of long temp paths.
 */
export function toolText(r: CliResult, dir: string) {
  const prefix = join(dir, '/');
  const body = [r.stdout, r.stderr].filter(Boolean).join('\n').replaceAll(prefix, '');
  return {
    content: [{ type: 'text' as const, text: body }],
    ...(r.code ? { isError: true } : {}),
  };
}

/**
 * When an object file is deleted, also deletes its view file and its menu entries, so one
 * call removes an object cleanly (agents delete the sample `note` first; D-090).
 */
export async function dropObjectRefs(dir: string, file: string): Promise<string[]> {
  const m = /^objects\/([a-z][a-z0-9_]*)\.yaml$/.exec(relative(dir, file).split(sep).join('/'));
  if (!m) return [];
  const gone: string[] = [];
  const view = join(dir, 'views', `${m[1]}.yaml`);
  if (existsSync(view)) {
    await rm(view);
    gone.push(`views/${m[1]}.yaml`);
  }
  const app = join(dir, 'views', '_app.yaml');
  const menu = existsSync(app) ? removeFromMenu(await readFile(app, 'utf8'), m[1]!) : undefined;
  if (menu === '') {
    await rm(app);
    gone.push('views/_app.yaml (no menu needed: it lists every object)');
  } else if (menu !== undefined) {
    await writeFile(app, menu);
    gone.push(`menu item ${m[1]}`);
  }
  return gone;
}

export function registerWriteTools(
  server: McpServer,
  dir: string,
  /** Adds the database state to a passing result (faz-11/04: agents forget db_apply). */
  pending: (r: CliResult) => Promise<CliResult> = async (r) => r,
): void {
  const text = (r: CliResult) => toolText(r, dir);
  const specKinds = 'app.yaml, objects/<name>.yaml or views/<name>.yaml';
  server.registerTool(
    'spec_write',
    {
      description: 'Write app.yaml, objects/*.yaml, views/*.yaml (empty deletes); returns check.',
      inputSchema: {
        path: z.string(),
        yaml: z.string(),
        dry_run: z.boolean().optional(),
        replace: z.boolean().optional(),
      },
    },
    async ({ path, yaml, dry_run, replace }) => {
      const file = appFile(dir, path, SPEC_PATH, specKinds);
      if (typeof file !== 'string') return text(file);
      if (yaml.trim() === '') {
        if (!existsSync(file)) return text(fail(`'${path}' does not exist`, 'nothing to delete'));
        if (dry_run) return text({ code: 0, stdout: `dry run: would delete ${path}`, stderr: '' });
        const gone = [relative(dir, file), ...(await dropObjectRefs(dir, file))];
        await rm(file);
        const r = await checkWritten(dir);
        return text({ ...r, stdout: `deleted ${gone.join(', ')}\n${r.stdout}` });
      }
      // Overwriting a file must not lose pages or views the agent never read (faz-14/02).
      let labels: string[] = [];
      if (!replace && existsSync(file)) {
        let lost: string[] = [];
        try {
          const gone = droppedKeys(await readFile(file, 'utf8'), yaml);
          lost = gone.filter((k) => /^(pages|views)(\.|$)/.test(k));
          labels = gone.filter((k) => /(^|\.)label$/.test(k));
        } catch {
          // An unparsable file or text is reported by the check below.
        }
        if (lost.length)
          return text(
            fail(
              `${path}: this write would drop ${lost.slice(0, 6).join(', ')}${lost.length > 6 ? ', ...' : ''}; nothing written`,
              'add to the file with spec_patch ("pages.<name>" set), or pass replace: true to drop them',
            ),
          );
      }
      const r = await writeAndCheck(dir, file, yaml, dry_run ?? false, true);
      if (labels.length)
        r.stdout = `${r.stdout.trimEnd()}\nnote: this write dropped ${labels.slice(0, 6).join(', ')} of ${path}`;
      return text(dry_run ? r : await pending(r));
    },
  );
  server.registerTool(
    'spec_patch',
    {
      description:
        'Patch a spec file: ops [{at: "fields.qty.min", set: 0}|{at, remove: true}]; "x.-" adds.',
      inputSchema: {
        path: z.string(),
        ops: z
          .array(
            z.object({
              at: z.string(),
              set: z.unknown().optional(),
              remove: z.boolean().optional(),
            }),
          )
          .min(1),
        dry_run: z.boolean().optional(),
      },
    },
    async ({ path, ops, dry_run }) => {
      const file = appFile(dir, path, SPEC_PATH, specKinds);
      if (typeof file !== 'string') return text(file);
      // A views file that is not there yet has nothing in it: a patch starts it (faz-20/06).
      const views = /^views\/([a-z][a-z0-9_]*|_app)\.yaml$/.exec(path)?.[1];
      const isNew = !existsSync(file);
      if (isNew && !views)
        return text(fail(`'${path}' does not exist`, 'create it with spec_write'));
      const log: string[] = [];
      const old = isNew
        ? views === '_app'
          ? ''
          : `object: ${views}\n`
        : await readFile(file, 'utf8');
      const next = patchYaml(old, ops as PatchOp[], log);
      if (typeof next !== 'string') return text(next);
      const r = await writeAndCheck(dir, file, next, dry_run ?? false);
      const out = { ...r, stdout: `${log.join('\n')}\n${r.stdout}` };
      return text(dry_run ? out : await pending(out));
    },
  );
  server.registerTool(
    'hook_write',
    {
      description: 'Write hooks/<object|_shared|_jobs|_routes>.ts, checked.',
      inputSchema: { path: z.string(), code: z.string(), dry_run: z.boolean().optional() },
    },
    async ({ path, code, dry_run }) => {
      const file = appFile(dir, path, HOOK_PATH, 'hooks/<name>.ts');
      if (typeof file !== 'string') return text(file);
      const bad = hookSyntax(relative(dir, file).split(sep).join('/'), code);
      if (bad.length)
        return text({
          code: 1,
          stdout: `${bad.join('\n')}\nnothing written`,
          stderr: '',
        });
      const r = await writeAndCheck(dir, file, code, dry_run ?? false);
      // It only looks at the record it gets, and refuses it.
      if (/\bctx\.fail\(/.test(code) && !/\bctx\.(records|roles|userId|notify)\b/.test(code))
        r.stdout = `${r.stdout.trimEnd()}\nnote: often no hook is needed: pattern: '[A-Z0-9-]+' on a field for how a text looks; between fields checks in the object file, { <name>: { must: ends_at >= starts_at, message: .., field: .. } }`;
      return text(dry_run ? r : await pending(r));
    },
  );
}
