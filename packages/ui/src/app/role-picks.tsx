// SPDX-License-Identifier: AGPL-3.0-or-later
import { cn } from '../cn.js';
import { Picks } from '../components/picks.js';

/** A row of role checkboxes; `value` keeps the order of `roles`. */
export function RolePicks({
  legend,
  name,
  hint,
  roles,
  value,
  fixed,
  onChange,
  className,
}: {
  /** Said before the roles; left out where a heading says it. */
  legend?: string;
  /** Prefix of each checkbox's name. */
  name: string;
  /** Shown while nothing is ticked. */
  hint?: string;
  roles: readonly string[];
  value: readonly string[];
  /** Ticked and not to be changed here. */
  fixed?: readonly string[];
  onChange: (roles: string[]) => void;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-wrap gap-x-3 text-sm', className)}>
      {legend ? <span>{legend}</span> : null}
      <Picks
        name={name}
        prefix={`${name} `}
        options={roles.map((r) => ({ value: r, label: r }))}
        value={value}
        {...(fixed ? { fixed } : {})}
        onChange={onChange}
      >
        {hint && !value.length ? <span className="text-xs text-muted">{hint}</span> : null}
      </Picks>
    </div>
  );
}
