// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Routes of the workshop's own (D-420), named in app.yaml `routes:`, at /api/v1/_app/<name>.
 * `ctx.records` has the rights of who asks; the platform checks what comes in and what goes out.
 */
import type { AskContext, HookRecords, RouteContext } from '@specdesk/core';
import type { Objects, Routes } from './_types.d.ts';

const WORST = ['stops', 'slow', 'runs'] as const;

/** All open faults: `list` gives 500 at most. */
async function openFaults(
  records: HookRecords<Objects>,
  filter: { hall?: 'north' | 'south' },
): Promise<Objects['fault'][]> {
  const out: Objects['fault'][] = [];
  for (;;) {
    const { rows, total } = await records.list('fault', {
      filter,
      where: [{ field: 'status', op: 'in', value: ['reported', 'repair'] }],
      sort: { field: 'created_at' },
      limit: 500,
      offset: out.length,
    });
    out.push(...rows);
    if (!rows.length || out.length >= total) return out;
  }
}

/** One row for each machine: no list of an object says which fault of a machine comes first. */
export async function next_repairs(
  ctx: RouteContext<Objects>,
  takes: Routes['next_repairs']['takes'],
): Promise<Routes['next_repairs']['gives']> {
  const faults = await openFaults(ctx.records, takes.hall ? { hall: takes.hall } : {});
  const byMachine = new Map<string, Objects['fault'][]>();
  // Oldest first, and a sort keeps that within the same weight.
  for (const f of faults.sort((a, b) => WORST.indexOf(a.weight) - WORST.indexOf(b.weight)))
    byMachine.set(f.machine, [...(byMachine.get(f.machine) ?? []), f]);
  const out: Routes['next_repairs']['gives'] = [];
  for (const [id, own] of [...byMachine].slice(0, takes.limit)) {
    const machine = await ctx.records.get('machine', id);
    const worst = own[0]!;
    if (machine)
      out.push({
        machine: id,
        name: machine.name,
        open: own.length,
        worst: worst.weight,
        fault: worst.id,
        days: ctx.daysBetween(worst.created_at.slice(0, 10), ctx.today),
      });
  }
  return out;
}

/** In one transaction: when one machine refuses it, none has it. */
export async function inspect_hall(
  ctx: RouteContext<Objects>,
  takes: Routes['inspect_hall']['takes'],
): Promise<Routes['inspect_hall']['gives']> {
  if (takes.due < ctx.today)
    ctx.fail('due', 'WS001', { en: 'That day is over', tr: 'O gün geçti' });
  const machines = await ctx.records.list('machine', { filter: { hall: takes.hall }, limit: 500 });
  const open = await openFaults(ctx.records, { hall: takes.hall });
  const has = new Set(open.filter((f) => f.title === takes.title).map((f) => f.machine));
  const due = `Until ${takes.due}`;
  for (const m of machines.rows)
    if (!has.has(m.id))
      await ctx.records.insert('fault', { title: takes.title, machine: m.id, note: due });
  return { written: machines.rows.length - has.size, there: has.size };
}

interface Notice {
  title: string;
  since: string;
}

/** Before the transaction: however slow the maker is, no record waits for it. */
export async function ask_maker(
  ctx: AskContext<Objects>,
  takes: Routes['maker_notices']['takes'],
): Promise<Notice[]> {
  const machine = await ctx.records.get('machine', takes.machine);
  try {
    return await ctx.ask<Notice[]>('maker', { path: '/notices', query: { type: machine?.name } });
  } catch (e) {
    // A machine the maker does not know has no notices; any other trouble is told to who asks.
    if ((e as { status?: number }).status === 404) return [];
    throw e;
  }
}

export async function maker_notices(
  ctx: RouteContext<Objects>,
  takes: Routes['maker_notices']['takes'],
  asked: Notice[],
): Promise<Routes['maker_notices']['gives']> {
  const faults = (await openFaults(ctx.records, {})).filter((f) => f.machine === takes.machine);
  return asked.map(({ title, since }) => ({
    title,
    since,
    fault: faults.find((f) => f.title === title)?.id ?? null,
  }));
}
