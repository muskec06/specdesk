// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  columnDdl,
  createIndexDdl,
  createTableDdl,
  foreignKeyDdl,
  keyName,
  renameKeyDdl,
} from '../schema/ddl.js';
import {
  literal,
  quoteIdent as q,
  tableRef,
  type Column,
  type Index,
  type PhysicalSchema,
  type Table,
} from '../schema/physical.js';

/** One schema change. Ops without a summary are details of a summarized op. */
export interface MigrationOp {
  summary?: string;
  sql: string[];
  destructive: boolean;
  /** Object whose stored computed values are recomputed after the SQL (D-069). */
  recompute?: string;
}

export const MIGRATION_CODES = {
  MG001: {
    title: 'table would be dropped',
    hint: "add 'renamed_from' if the object was renamed, or allow destructive changes",
  },
  MG002: {
    title: 'column would be dropped',
    hint: "add 'renamed_from' if the field was renamed, or allow destructive changes",
  },
  MG003: {
    title: 'type change may lose data',
    hint: 'keep the old type, or allow destructive changes',
  },
  MG004: {
    title: 'app rename is not supported',
    hint: 'keep the app name; renaming the database schema is not automated yet',
  },
  MG010: {
    title: 'migration statement failed',
    hint: 'fix the data or the spec, then plan again; nothing was changed',
  },
  MG012: {
    title: 'a record breaks the new limit',
    hint: 'correct that record, or change min, max, gt or lt; nothing was changed',
  },
  MG013: {
    title: 'records have the same values',
    hint: 'correct or delete one of them, then apply again; nothing was changed',
  },
  MG014: {
    title: 'records have an option that goes',
    hint: 'specdesk db apply <dir> --move <object>.<field>:<old>=<new> --user <email> gives them another one; or keep the option; nothing was changed',
  },
  MG015: {
    title: 'values cannot be moved',
    hint: 'specdesk db move <dir> <object>.<field> <old>=<new> [...], or =<value> for empty ones; nothing was changed',
  },
  MG016: {
    title: 'records have no value for a required field',
    hint: 'specdesk db apply <dir> --fill <object>.<field>=<value> --user <email> gives them one; or leave out required; nothing was changed',
  },
  MG017: {
    title: 'records break a new limit',
    hint: 'correct them in the app, which runs with the spec before, or change the limit; nothing was changed',
  },
  MG011: {
    title: 'recompute needs the spec',
    hint: 'apply with the spec model (specdesk db apply does); nothing was changed',
  },
} as const;
export type MigrationCode = keyof typeof MIGRATION_CODES;

/** A refused or failed change, formatted as `<target> MGxxx message` + hint. */
export interface MigrationIssue {
  target: string;
  code: MigrationCode;
  message: string;
}

export function formatMigrationIssue(i: MigrationIssue): string {
  return `${i.target} ${i.code} ${i.message}\n  hint: ${MIGRATION_CODES[i.code].hint}`;
}

export interface MigrationPlan {
  ops: MigrationOp[];
  /** Destructive changes left out because they were not allowed. Apply refuses while any exist. */
  refused: MigrationIssue[];
}

export interface DiffOptions {
  allowDestructive?: boolean;
}

/** Summary lines of a plan, one per change. */
export function planText(plan: MigrationPlan): string[] {
  return plan.ops.flatMap((o) => (o.summary ? [o.summary] : []));
}

/** JSON text with sorted keys (snapshots come back from jsonb in another key order). */
function stable(v: unknown): string {
  return JSON.stringify(v, (_k, x: unknown) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b)))
      : x,
  );
}

const same = (a: unknown, b: unknown): boolean => stable(a) === stable(b);

/** An op; the summary is left out when undefined (a detail of another change). */
function op(summary: string | undefined, sql: string[]): MigrationOp {
  return summary === undefined ? { sql, destructive: false } : { summary, sql, destructive: false };
}

/** Equal apart from the generated name (which follows the table name). */
const sameIgnoringName = (
  a: { name: string } | undefined,
  b: { name: string } | undefined,
): boolean => same(a && { ...a, name: '' }, b && { ...b, name: '' });

const NUMERIC = /^numeric\((\d+),(\d+)\)$/;

/** True when every old value fits the new type without loss. */
export function isWidening(from: string, to: string): boolean {
  if (from === to || to === 'text') return true;
  const a = NUMERIC.exec(from);
  const b = NUMERIC.exec(to);
  if (b) {
    const [p2, s2] = [Number(b[1]), Number(b[2])];
    if (a) {
      const [p1, s1] = [Number(a[1]), Number(a[2])];
      return s2 >= s1 && p2 - s2 >= p1 - s1;
    }
    if (from === 'int8') return p2 - s2 >= 19;
    if (from === 'int4') return p2 - s2 >= 10;
  }
  if (from === 'int4' && to === 'int8') return true;
  if (from === 'date' && to === 'timestamptz') return true;
  return false;
}

/**
 * What a value can be read as; text as everything. PostgreSQL refuses the other pairs even on an empty
 * table, so such a column is dropped and added.
 */
const READ_AS: Record<string, RegExp | undefined> = {
  int4: /^(int8|numeric.*)$/,
  int8: /^(int4|numeric.*)$/,
  numeric: /^(int4|int8|numeric.*)$/,
  date: /^timestamptz$/,
  timestamptz: /^date$/,
};
const readable = (from: string, to: string): boolean =>
  from === to ||
  from === 'text' ||
  to === 'text' ||
  (READ_AS[from.replace(/\(.*/, '')]?.test(to) ?? false);

function index<T extends { name: string }>(list: readonly T[]): Map<string, T> {
  return new Map(list.map((x) => [x.name, x]));
}

/** Pairs new items with old ones: same name first, then `renamedFrom`. */
export function match<T extends { name: string; renamedFrom?: string }>(
  olds: readonly T[],
  news: readonly T[],
): { pairs: [T, T][]; added: T[]; removed: T[] } {
  const byName = index(olds);
  const used = new Set<string>();
  const pairs: [T, T][] = [];
  const added: T[] = [];
  const pending: T[] = [];
  for (const n of news) {
    const o = byName.get(n.name);
    if (o) {
      pairs.push([o, n]);
      used.add(o.name);
    } else pending.push(n);
  }
  for (const n of pending) {
    const o = n.renamedFrom === undefined ? undefined : byName.get(n.renamedFrom);
    if (o && !used.has(o.name)) {
      pairs.push([o, n]);
      used.add(o.name);
    } else added.push(n);
  }
  return { pairs, added, removed: olds.filter((o) => !used.has(o.name)) };
}

/**
 * Plans the changes from `old` (last applied snapshot, or undefined for an empty
 * database) to `next`. Order: drop changed FKs/indexes, rename tables, create tables,
 * column changes, drop tables, add FKs, create indexes.
 */
export function diffSchemas(
  old: PhysicalSchema | undefined,
  next: PhysicalSchema,
  opts: DiffOptions = {},
): MigrationPlan {
  const S = next.schema;
  const refused: MigrationIssue[] = [];
  if (old && old.schema !== S) {
    refused.push({
      target: S,
      code: 'MG004',
      message: `schema '${old.schema}' would become '${S}'`,
    });
    return { ops: [], refused };
  }
  const phases = {
    pre: [] as MigrationOp[],
    rename: [] as MigrationOp[],
    create: [] as MigrationOp[],
    columns: [] as MigrationOp[],
    drop: [] as MigrationOp[],
    fks: [] as MigrationOp[],
    indexes: [] as MigrationOp[],
  };
  if (!old) {
    phases.pre.push({
      summary: `+ schema ${S}`,
      sql: [`CREATE SCHEMA IF NOT EXISTS ${q(S)};`],
      destructive: false,
    });
  }
  /** Whether it may be done. */
  const destructive = (op: MigrationOp, issue: MigrationIssue, phase: MigrationOp[]): boolean => {
    if (opts.allowDestructive) phase.push({ ...op, destructive: true });
    else refused.push(issue);
    return opts.allowDestructive === true;
  };
  const dropFk = (table: string, c: Column): MigrationOp => ({
    sql: [`ALTER TABLE ${tableRef(S, table)} DROP CONSTRAINT IF EXISTS ${q(c.references!.name)};`],
    destructive: false,
  });

  const tables = match(old?.tables ?? [], next.tables);

  for (const t of tables.added) {
    phases.create.push({
      summary: `+ table ${t.name}`,
      sql: [createTableDdl(S, t)],
      destructive: false,
    });
    for (const c of t.columns) {
      if (c.references) phases.fks.push(op(undefined, [foreignKeyDdl(S, t, c)]));
    }
    for (const i of t.indexes) phases.indexes.push(op(undefined, [createIndexDdl(S, t, i)]));
  }

  // Children before parents so that parent_id FKs never block a drop.
  const removed = [...tables.removed].sort((a, b) => Number(!a.parent) - Number(!b.parent));
  for (const t of removed) {
    for (const c of t.columns) if (c.references) phases.pre.push(dropFk(t.name, c));
    destructive(
      {
        summary: `- table ${t.name}`,
        sql: [`DROP TABLE ${tableRef(S, t.name)};`],
        destructive: true,
      },
      { target: t.name, code: 'MG001', message: `table '${t.name}' is not in the spec any more` },
      phases.drop,
    );
  }

  const renamed = new Map(
    tables.pairs.filter(([o, t]) => o.name !== t.name).map(([o, t]) => [o.name, t.name]),
  );
  for (const [o, t] of tables.pairs) {
    if (o.name !== t.name) {
      phases.rename.push({
        summary: `~ table ${o.name} -> ${t.name}`,
        sql: [
          `ALTER TABLE ${tableRef(S, o.name)} RENAME TO ${q(t.name)};`,
          renameKeyDdl(S, t.name, keyName(o.name), keyName(t.name)),
        ],
        destructive: false,
      });
    }
    const replaced = diffColumns(S, o, t, phases, destructive, dropFk, renamed);
    diffIndexes(S, o, t, phases, replaced);
  }

  // Stored computed values of existing tables: a new or changed expression recomputes the object.
  const recompute = new Map<string, string[]>();
  for (const [o, t] of tables.pairs) {
    const olds = new Map(o.columns.map((c) => [c.name, c]));
    for (const c of t.columns) {
      if (c.computed === undefined) continue;
      const before = olds.get(c.name) ?? (c.renamedFrom ? olds.get(c.renamedFrom) : undefined);
      if (before?.computed === c.computed) continue;
      const name = t.parent ? `${t.parent.field}.${c.name}` : c.name;
      recompute.set(t.object, [...(recompute.get(t.object) ?? []), name]);
    }
  }
  const recomputeOps = [...recompute].map(([object, fields]): MigrationOp => ({
    summary: `= recompute ${object} (${fields.join(', ')})`,
    sql: [],
    destructive: false,
    recompute: object,
  }));

  return {
    ops: [
      ...phases.pre,
      ...phases.rename,
      ...phases.create,
      ...phases.columns,
      ...phases.drop,
      ...phases.fks,
      ...phases.indexes,
      ...recomputeOps,
    ],
    refused,
  };
}

type Phases = Record<
  'pre' | 'rename' | 'create' | 'columns' | 'drop' | 'fks' | 'indexes',
  MigrationOp[]
>;

/** The old column's value as the new type; `a, b` and a multiselect read as each other. */
function convert(col: string, from: Column, to: Column): string {
  if (to.list && from.type === 'text') {
    const text = `btrim(${col}, ', ')`;
    const list = `to_jsonb(regexp_split_to_array(${text}, '\\s*,[\\s,]*'))`;
    // Each option once, in option order; then what is no option, for the column's rule to refuse.
    const known = to.list.map((v) => {
      const one = `${literal(JSON.stringify([v]))}::jsonb`;
      return `CASE WHEN ${list} @> ${one} THEN ${one} ELSE '[]' END`;
    });
    const rest = `(${list} - ARRAY[${to.list.map(literal).join(', ')}]::text[])`;
    return `CASE WHEN ${text} <> '' THEN ${[...known, rest].join(' || ')} END`;
  }
  if (from.list && to.type === 'text') return `translate(${col}::text, '[]"', '')`;
  return `${col}::${to.type}`;
}

/** The changes of one table's columns; returns the names of those that are dropped and added anew. */
function diffColumns(
  S: string,
  o: Table,
  t: Table,
  phases: Phases,
  destructive: (op: MigrationOp, issue: MigrationIssue, phase: MigrationOp[]) => boolean,
  dropFk: (table: string, c: Column) => MigrationOp,
  renamed: ReadonlyMap<string, string>,
): ReadonlySet<string> {
  const T = tableRef(S, t.name);
  const cols = match(o.columns, t.columns);
  const ops = phases.columns;
  const alter = (sqlText: string): string => `ALTER TABLE ${T} ${sqlText};`;

  // Rules that go, before any that comes: of a renamed table one column may take the name of another's.
  const added = new Set(t.columns.map((c) => c.check?.name));
  for (const oc of o.columns) {
    const nc = cols.pairs.find(([x]) => x === oc)?.[1];
    if (!oc.check || same(oc.check, nc?.check)) continue;
    if ((nc && readable(oc.type, nc.type)) || added.has(oc.check.name))
      ops.push({
        sql: [alter(`DROP CONSTRAINT IF EXISTS ${q(oc.check.name)}`)],
        destructive: false,
      });
  }

  const replaced = new Set<string>();
  for (const [oc, nc] of cols.pairs) {
    const C = q(nc.name);
    const label = `${t.name}.${nc.name}`;
    if (!readable(oc.type, nc.type)) {
      const may = destructive(
        {
          summary: `- column ${t.name}.${oc.name} (${oc.type} cannot become ${nc.type})`,
          sql: [alter(`DROP COLUMN ${q(oc.name)}`)],
          destructive: true,
        },
        {
          target: label,
          code: 'MG003',
          message: `${oc.type} cannot become ${nc.type}: all values would be lost`,
        },
        ops,
      );
      if (!may) continue;
      if (oc.references) phases.pre.push(dropFk(o.name, oc));
      cols.added.push(nc);
      replaced.add(nc.name);
      continue;
    }
    if (oc.references && !same(oc.references, nc.references)) phases.pre.push(dropFk(o.name, oc));
    if (nc.references && !same(oc.references, nc.references)) {
      const before = oc.references && {
        ...oc.references,
        table: renamed.get(oc.references.table) ?? oc.references.table,
      };
      const changed = !sameIgnoringName(before, nc.references);
      phases.fks.push(
        op(changed ? `~ link ${label} -> ${nc.references.table}` : undefined, [
          foreignKeyDdl(S, t, nc),
        ]),
      );
    }
    if (oc.name !== nc.name) {
      ops.push({
        summary: `~ column ${t.name}.${oc.name} -> ${nc.name}`,
        sql: [alter(`RENAME COLUMN ${q(oc.name)} TO ${C}`)],
        destructive: false,
      });
    }
    if (oc.type !== nc.type) {
      const op: MigrationOp = {
        summary: `~ column ${label} type ${oc.type} -> ${nc.type}`,
        sql: [alter(`ALTER COLUMN ${C} TYPE ${nc.type} USING ${convert(C, oc, nc)}`)],
        destructive: false,
      };
      // Text to a list keeps every word: the rule on the new column refuses unknown options.
      if (isWidening(oc.type, nc.type) || (nc.list && oc.type === 'text')) ops.push(op);
      else {
        destructive(
          op,
          { target: label, code: 'MG003', message: `type ${oc.type} -> ${nc.type} may lose data` },
          ops,
        );
      }
    }
    if (oc.default !== nc.default) {
      ops.push({
        sql: [
          alter(
            nc.default === undefined
              ? `ALTER COLUMN ${C} DROP DEFAULT`
              : `ALTER COLUMN ${C} SET DEFAULT ${nc.default}`,
          ),
        ],
        destructive: false,
      });
    }
    if (oc.nullable && !nc.nullable) {
      const fill =
        nc.fill === undefined ? [] : [`UPDATE ${T} SET ${C} = ${nc.fill} WHERE ${C} IS NULL;`];
      ops.push({
        summary: `~ column ${label} required`,
        sql: [...fill, alter(`ALTER COLUMN ${C} SET NOT NULL`)],
        destructive: false,
      });
    } else if (!oc.nullable && nc.nullable) {
      ops.push({
        summary: `~ column ${label} optional`,
        sql: [alter(`ALTER COLUMN ${C} DROP NOT NULL`)],
        destructive: false,
      });
    }
    if (nc.check && !same(oc.check, nc.check)) {
      const changed = !sameIgnoringName(oc.check, nc.check);
      ops.push(
        op(changed ? `~ rule ${label}: ${nc.check.expr}` : undefined, [
          alter(`ADD CONSTRAINT ${q(nc.check.name)} CHECK (${nc.check.expr})`),
        ]),
      );
    }
  }

  for (const nc of cols.added) {
    const C = q(nc.name);
    const { check, ...plain } = nc;
    const sqls = [alter(`ADD COLUMN ${columnDdl({ ...plain, nullable: true })}`)];
    if (!nc.nullable) {
      if (nc.fill !== undefined) sqls.push(`UPDATE ${T} SET ${C} = ${nc.fill} WHERE ${C} IS NULL;`);
      sqls.push(alter(`ALTER COLUMN ${C} SET NOT NULL`));
    }
    if (check) sqls.push(alter(`ADD CONSTRAINT ${q(check.name)} CHECK (${check.expr})`));
    ops.push({
      summary: `+ column ${t.name}.${nc.name} ${nc.type}`,
      sql: sqls,
      destructive: false,
    });
    if (nc.references) phases.fks.push({ sql: [foreignKeyDdl(S, t, nc)], destructive: false });
  }

  for (const oc of cols.removed) {
    if (oc.references) phases.pre.push(dropFk(o.name, oc));
    destructive(
      {
        summary: `- column ${t.name}.${oc.name}`,
        sql: [alter(`DROP COLUMN ${q(oc.name)}`)],
        destructive: true,
      },
      {
        target: `${t.name}.${oc.name}`,
        code: 'MG002',
        message: `column '${oc.name}' is not in the spec any more`,
      },
      ops,
    );
  }
  return replaced;
}

function diffIndexes(
  S: string,
  o: Table,
  t: Table,
  phases: Phases,
  /** An index goes with its column. */
  replaced: ReadonlySet<string>,
): void {
  const anew = (i: Index) => i.columns.some((c) => replaced.has(c));
  const olds = index<Index>(o.indexes);
  const news = index<Index>(t.indexes);
  for (const [name, oi] of olds) {
    if (!same(oi, news.get(name)) || anew(oi)) {
      phases.pre.push({ sql: [`DROP INDEX IF EXISTS ${tableRef(S, name)};`], destructive: false });
    }
  }
  const byShape = new Set([...olds.values()].map((i) => stable({ ...i, name: '' })));
  for (const [name, ni] of news) {
    if (!same(olds.get(name), ni) || anew(ni)) {
      const renamedOnly = byShape.has(stable({ ...ni, name: '' }));
      const what = ni.unique ? 'unique' : 'index';
      const cols = ni.columns.filter((c) => c !== 'tenant_id').join(', ');
      phases.indexes.push(
        op(renamedOnly ? undefined : `+ ${what} ${t.name} (${cols})`, [createIndexDdl(S, t, ni)]),
      );
    }
  }
}
