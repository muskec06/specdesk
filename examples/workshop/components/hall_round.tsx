// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  Badge,
  Button,
  Input,
  Link,
  NativeSelect,
  Problems,
  useCall,
  useRoute,
  type ComponentContext,
  type ComponentViewProps,
} from '@specdesk/ui';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import type { Routes } from '../hooks/_types.d.ts';
import { first, words, type Props } from './hall_round.js';

function Value({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs text-muted">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-e`} role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Calls the route that writes; who may not call it has no form. */
function Task({ ctx }: { ctx: ComponentContext }) {
  const w = words(ctx);
  const at = useId();
  const inspect = useCall<Routes['inspect_hall']>('inspect_hall');
  const [said, setSaid] = useState('');
  if (!inspect.may) return null;
  const send = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const given = new FormData(form);
    const due = given.get('due') as string;
    setSaid('');
    const done = await inspect.call({
      // None chosen: the route says that it is needed.
      hall: (given.get('hall') || null) as 'north' | 'south',
      title: given.get('title') as string,
      ...(due ? { due } : {}),
    });
    if (!done) return;
    setSaid(w.done(done.written, done.there));
    form.reset();
  };
  /** A refusal that names a value stands at it, the others under the form. */
  const field = (name: string) => {
    const error = inspect.problems.find((p) => p.field === name)?.short;
    const id = `${at}${name}`;
    return {
      value: { id, ...(error ? { error } : {}) },
      input: {
        id,
        name,
        ...(error ? { 'aria-invalid': true, 'aria-describedby': `${id}-e` } : {}),
      },
    };
  };
  const [hall, title, due] = [field('hall'), field('title'), field('due')];
  const fault = ctx.of('fault');
  return (
    <form
      noValidate
      onSubmit={(e) => void send(e)}
      aria-label={w.task}
      className="flex flex-col gap-3 border-t border-border pt-4"
    >
      <h3 className="text-sm font-semibold">{w.task}</h3>
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr_10rem_auto] sm:items-start">
        <Value
          {...hall.value}
          label={fault.label(fault.object?.fields.find((f) => f.name === 'hall')?.label)}
        >
          <NativeSelect {...hall.input}>
            <option value="">{w.choose}</option>
            {['north', 'south'].map((h) => (
              <option key={h} value={h}>
                {fault.format('hall', h)}
              </option>
            ))}
          </NativeSelect>
        </Value>
        <Value {...title.value} label={w.title}>
          <Input {...title.input} autoComplete="off" />
        </Value>
        <Value {...due.value} label={w.due}>
          <Input {...due.input} type="date" />
        </Value>
        <Button type="submit" variant="primary" disabled={inspect.busy} className="sm:mt-5">
          {w.write}
        </Button>
      </div>
      <Problems of={inspect.problems.filter((p) => !p.field)} />
      <p role="status" className="text-sm text-muted empty:hidden">
        {said}
      </p>
    </form>
  );
}

export default function HallRound({ props }: ComponentViewProps<Props>) {
  const { data, loading, problems, ctx } = useRoute<Routes['next_repairs']>(
    'next_repairs',
    first(props),
  );
  const w = words(ctx);
  return (
    <div className="flex flex-col gap-4">
      <Problems of={problems} />
      {data?.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th className="py-1 pr-3 font-medium">{w.machine}</th>
                <th className="py-1 pr-3 font-medium">{w.worst}</th>
                <th className="py-1 pr-3 text-right font-medium">{w.open}</th>
                <th className="py-1 text-right font-medium">{w.days}</th>
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.machine} className="border-t border-border">
                  <td className="py-2 pr-3">
                    <Link
                      to={ctx.href('machine', r.machine)}
                      className="font-semibold hover:underline"
                    >
                      {r.name}
                    </Link>
                  </td>
                  <td className="py-2 pr-3">
                    <Badge tone={ctx.of('fault').tone('weight', r.worst) ?? 'neutral'}>
                      {ctx.of('fault').format('weight', r.worst)}
                    </Badge>{' '}
                    <Link to={ctx.href('fault', r.fault)} className="hover:underline">
                      {ctx.format('fault', r.fault)}
                    </Link>
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">{r.open}</td>
                  <td className="py-2 text-right tabular-nums">{r.days}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : loading || problems.length ? null : (
        <p className="text-sm text-muted">{w.none}</p>
      )}
      <Task ctx={ctx} />
    </div>
  );
}
