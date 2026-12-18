// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ComponentViewProps } from '@specdesk/ui';
import { steps, type Props } from './order_steps.js';

/** The pipeline as connected steps; the busiest step is highlighted. */
export default function OrderSteps({ props, data, ctx }: ComponentViewProps<Props>) {
  const all = steps(props, data, ctx);
  const top = Math.max(0, ...all.map((s) => s.count));
  return (
    <ol className="flex flex-wrap items-stretch gap-2">
      {all.map((s, i) => (
        <li key={s.value} className="flex items-center gap-2">
          <a
            href={`/${props.object}?${props.field}=${s.value}`}
            className={
              'flex min-w-24 flex-col rounded-sd border px-3 py-2 ' +
              (s.count === top && top > 0
                ? 'border-accent bg-accent/10'
                : 'border-border bg-surface')
            }
          >
            <span className="text-xs text-muted">{s.label}</span>
            <span className="text-lg font-semibold tabular-nums">{s.count}</span>
          </a>
          {i < all.length - 1 ? (
            <span aria-hidden="true" className="text-muted">
              →
            </span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
