// SPDX-License-Identifier: AGPL-3.0-or-later
import { cn, Link, useSignal, type ComponentViewProps } from '@specdesk/ui';
import { machines, type Gauge, type Props } from './machine_wall.js';

function Bar({ g, over }: { g: Gauge; over: boolean }) {
  return (
    <div className={cn('flex items-center gap-2', g.old && 'opacity-60')}>
      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2" aria-hidden>
        <span
          className={cn('block h-full rounded-full', over ? 'bg-danger' : 'bg-accent')}
          style={{ width: `${Math.round(g.part * 100)}%` }}
        />
      </span>
      <span className="w-20 text-right text-sm tabular-nums">{g.text}</span>
    </div>
  );
}

/** A tile for each machine. Its state is a word, so that color never says it alone. */
export default function MachineWall({ data, ctx }: ComponentViewProps<Props>) {
  const now = [...useSignal('temperature'), ...useSignal('speed')];
  return (
    <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {machines(data, now, ctx).map((m) => {
        const over = m.state === 'hot' || m.state === 'fast';
        return (
          <li
            key={m.id}
            className="relative rounded-sd-sm border border-border p-3 focus-within:ring-2 focus-within:ring-focus hover:border-muted"
          >
            <p className="flex items-baseline justify-between gap-2">
              {/* The link is the name; the whole tile takes the click. */}
              <Link
                to={m.href}
                className="truncate font-semibold outline-none after:absolute after:inset-0"
              >
                {m.name}
              </Link>
              <span className="text-xs text-muted">{m.hall}</span>
            </p>
            <p
              className={cn(
                'mb-2 flex items-center gap-1 text-xs',
                over ? 'font-semibold text-danger' : 'text-muted',
              )}
            >
              {over ? <span aria-hidden>!!</span> : null}
              {m.says}
            </p>
            <Bar g={m.speed} over={m.state === 'fast'} />
            <Bar g={m.temperature} over={m.state === 'hot'} />
          </li>
        );
      })}
    </ul>
  );
}
