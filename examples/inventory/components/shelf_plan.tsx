// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ComponentViewProps } from '@specdesk/ui';
import { next, PLACES, RACKS, type Props } from './shelf_plan.js';

/** A radio group drawn as the plan: one tab stop, arrow keys choose, a second click clears. */
export default function ShelfPlan({ props }: ComponentViewProps<Props>) {
  const { value } = props;
  if (props.readonly) return <span className="tabular-nums">{value ?? '—'}</span>;
  const all = RACKS.flatMap((r) => PLACES.map((n) => `${r}${n}`));
  // A place typed elsewhere that is not on the plan leaves nothing chosen.
  const stop = value && all.includes(value) ? value : all[0]!;
  return (
    <div
      id={props.id}
      role="radiogroup"
      aria-label={props.label}
      aria-required={props.required}
      aria-describedby={props.describedBy}
      className="grid w-full max-w-80 grid-cols-6 gap-1"
      onKeyDown={(e) => {
        const to = next((e.target as HTMLElement).dataset['place'] ?? stop, e.key);
        if (!to) return;
        e.preventDefault();
        props.onChange?.(to);
        e.currentTarget.querySelector<HTMLElement>(`[data-place="${to}"]`)?.focus();
      }}
    >
      {all.map((place) => (
        <button
          key={place}
          type="button"
          role="radio"
          aria-checked={place === value}
          data-place={place}
          tabIndex={place === stop ? 0 : -1}
          onClick={() => props.onChange?.(place === value && !props.required ? null : place)}
          className={`h-8 rounded-sd-sm border text-xs tabular-nums touch:min-h-11 ${
            place === value
              ? 'border-accent bg-accent font-semibold text-accent-text'
              : 'border-border bg-surface hover:bg-surface-2'
          }`}
        >
          {place}
        </button>
      ))}
    </div>
  );
}
