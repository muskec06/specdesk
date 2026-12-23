// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ComponentViewProps } from '@specdesk/ui';
import { stepState, type Props } from './status_steps.js';

const DOT = {
  done: 'opacity-50',
  current: '',
  todo: 'bg-border',
} as const;

/** Dots for the steps in the color of the state, and its label; screen readers get "2 of 5: Approved". */
export default function StatusSteps({ props, ctx }: ComponentViewProps<Props>) {
  const s = stepState(props, ctx);
  if (!s.label) return <span className="text-muted">—</span>;
  const tone = ctx.tone(props.field, props.value) ?? 'accent';
  const color = `var(--sd-${tone === 'neutral' ? 'muted' : tone})`;
  return (
    <span
      className="inline-flex items-center gap-2"
      title={s.steps.map((x) => x.label).join(' → ')}
    >
      <span aria-hidden="true" className="inline-flex items-center gap-1">
        {s.steps.map((x) => (
          <span
            key={x.value}
            className={`size-2 rounded-full ${DOT[x.state]}`}
            style={x.state === 'todo' ? undefined : { background: color }}
          />
        ))}
      </span>
      <span>
        {s.at ? <span className="sr-only">{`${s.at} of ${s.steps.length}: `}</span> : null}
        {s.label}
      </span>
    </span>
  );
}
