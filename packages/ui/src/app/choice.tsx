// SPDX-License-Identifier: AGPL-3.0-or-later
import { NativeSelect } from '../components/fields.js';

/**
 * One of some names. A value that is not among them (written by hand, or of an object not
 * applied yet) stays as it is until another is picked.
 */
export function Choice({
  name,
  value,
  options,
  empty,
  onChange,
  show = (x) => x,
  className = 'w-auto min-w-44',
}: {
  name: string;
  value: string;
  options: readonly string[];
  /** Text of the choice of nothing; without it one has to be picked. */
  empty?: string;
  onChange: (value: string) => void;
  /** What people read for a value. */
  show?: (value: string) => string;
  className?: string;
}) {
  return (
    <NativeSelect
      aria-label={name}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={className}
    >
      {empty === undefined ? null : <option value="">{empty}</option>}
      {[...new Set([...(value || empty === undefined ? [value] : []), ...options])]
        .sort((a, b) => options.indexOf(a) - options.indexOf(b))
        .map((x) => (
          <option key={x} value={x}>
            {show(x)}
          </option>
        ))}
    </NativeSelect>
  );
}
