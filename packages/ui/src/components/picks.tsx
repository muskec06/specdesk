// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ReactNode } from 'react';
import { cn } from '../cn.js';
import { Checkbox } from './fields.js';

/** Several of a few choices, as checkboxes; the value keeps the order of the options. */
export function Picks({
  name,
  prefix = '',
  options,
  value,
  fixed = [],
  onChange,
  className,
  children,
  ...group
}: {
  /** Accessible name of the group. */
  name: string;
  /** Put before each checkbox's name, where a screen has many groups. */
  prefix?: string;
  options: readonly { value: string; label: string }[];
  value: readonly string[];
  /** Ticked and not to be changed here. */
  fixed?: readonly string[];
  onChange: (value: string[]) => void;
  className?: string;
  children?: ReactNode;
  id?: string | undefined;
  'aria-describedby'?: string | undefined;
}) {
  return (
    <div
      role="group"
      tabIndex={-1}
      aria-label={name}
      className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 text-sm', className)}
      {...group}
    >
      {options.map((o) => (
        <label key={o.value} className="flex items-center gap-1.5 touch:min-h-11">
          <Checkbox
            aria-label={prefix + o.label}
            checked={fixed.includes(o.value) || value.includes(o.value)}
            disabled={fixed.includes(o.value)}
            onCheckedChange={(on) =>
              onChange(
                options.map((x) => x.value).filter((x) => (x === o.value ? on : value.includes(x))),
              )
            }
          />
          {o.label}
        </label>
      ))}
      {children}
    </div>
  );
}
