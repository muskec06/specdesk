// SPDX-License-Identifier: AGPL-3.0-or-later
/** Eval tasks are data (D-080): `tasks/<name>.yaml`, a replay solution in `<name>.replay.yaml`. */
import { readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';

const check = z.union([
  z.strictObject({ check: z.literal('ok') }),
  z.strictObject({ db_apply: z.literal('ok') }),
  z.strictObject({
    data: z.strictObject({
      op: z.enum(['list', 'get', 'insert', 'update', 'transition', 'amend']),
      object: z.string(),
      /** `$<name>`: the record an earlier check saved (also inside values and query). */
      id: z.string().optional(),
      /** Transition by its states, as the brief does not name it. */
      from: z.string().optional(),
      to: z.string().optional(),
      values: z.record(z.string(), z.unknown()).optional(),
      query: z.string().optional(),
    }),
    /** Act as a user with only this role (default: the agent's user with every role). */
    as: z.string().optional(),
    save: z.string().optional(),
    expect: z.enum(['ok', 'error']).default('ok'),
    match: z.string().optional(),
    /** Texts that must not appear. */
    absent: z.array(z.string()).optional(),
  }),
  z.strictObject({
    render: z.string(),
    as: z.string().optional(),
    contains: z.array(z.string()).min(1),
    /** The texts of `contains` follow each other in the screen. */
    in_order: z.boolean().optional(),
    /** Texts that must not appear (faz-15/05b). */
    absent: z.array(z.string()).optional(),
  }),
  z.strictObject({ file: z.string(), contains: z.array(z.string()).min(1) }),
]);
export type Check = z.infer<typeof check>;

const taskSchema = z.strictObject({
  task: z.string().regex(/^[a-z0-9-]+$/),
  /** What the agent is asked to do, in the user's words. */
  brief: z.string().min(1),
  /** `empty` (scaffolded app) or an app dir relative to the repo root. */
  start: z.string().default('empty'),
  limits: z
    .strictObject({
      calls: z.number().int().positive().default(40),
      tokens: z.number().int().positive().default(200_000),
      seconds: z.number().positive().default(300),
    })
    .prefault({}),
  /**
   * Tool calls the harness makes before the agent starts, as a person would (data to work
   * on); they must succeed (faz-15/05b).
   */
  setup: z
    .array(
      z.strictObject({ tool: z.string(), args: z.record(z.string(), z.unknown()).default({}) }),
    )
    .default([]),
  /** The database holds real data: the agent's changes become proposals (MCP --agent). */
  agent: z.boolean().default(false),
  accept: z.array(check).min(1),
});
export type Task = z.infer<typeof taskSchema>;

const replaySchema = z.array(
  z.strictObject({ tool: z.string(), args: z.record(z.string(), z.unknown()).default({}) }),
);
export type ReplayStep = z.infer<typeof replaySchema>[number];

/** Parses one task file; throws with the file name and the first problem. */
export function parseTask(text: string, file = 'task.yaml'): Task {
  const r = taskSchema.safeParse(parse(text));
  if (!r.success) {
    const i = r.error.issues[0]!;
    throw new Error(`${file} EV001 ${i.path.join('.') || '(root)'}: ${i.message}`);
  }
  return r.data;
}

export function parseReplay(text: string, file = 'replay.yaml'): ReplayStep[] {
  const r = replaySchema.safeParse(parse(text));
  if (!r.success) throw new Error(`${file} EV002 ${r.error.issues[0]!.message}`);
  return r.data;
}

/** Tasks of a directory in name order, each with its replay steps when present. */
export async function loadTasks(dir: string): Promise<{ task: Task; replay?: ReplayStep[] }[]> {
  const names = (await readdir(dir)).filter(
    (n) => n.endsWith('.yaml') && !n.endsWith('.replay.yaml'),
  );
  return Promise.all(
    names.sort().map(async (n) => {
      const task = parseTask(await readFile(join(dir, n), 'utf8'), n);
      const rp = join(dir, n.replace(/\.yaml$/, '.replay.yaml'));
      return existsSync(rp)
        ? { task, replay: parseReplay(await readFile(rp, 'utf8'), rp) }
        : { task };
    }),
  );
}
