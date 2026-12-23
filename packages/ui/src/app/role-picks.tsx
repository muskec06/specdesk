// SPDX-License-Identifier: AGPL-3.0-or-later
import { Checkbox } from '../components/fields.js';

/** A row of role checkboxes; `value` keeps the order of `roles`. */
export function RolePicks({
  legend,
  name,
  hint,
  roles,
  value,
  fixed = [],
  onChange,
}: {
  legend: string;
  /** Prefix of each checkbox's name. */
  name: string;
  /** Shown while nothing is ticked. */
  hint?: string;
  roles: readonly string[];
  value: readonly string[];
  /** Ticked and not to be changed here. */
  fixed?: readonly string[];
  onChange: (roles: string[]) => void;
}) {
  return (
    <fieldset className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <legend className="float-left pr-1">{legend}</legend>
      {roles.map((r) => (
        <label key={r} className="flex items-center gap-1">
          <Checkbox
            aria-label={`${name} ${r}`}
            checked={fixed.includes(r) || value.includes(r)}
            disabled={fixed.includes(r)}
            onCheckedChange={(on) =>
              onChange(roles.filter((x) => (x === r ? on : value.includes(x))))
            }
          />
          {r}
        </label>
      ))}
      {hint && !value.length ? <span className="text-xs text-muted">{hint}</span> : null}
    </fieldset>
  );
}
