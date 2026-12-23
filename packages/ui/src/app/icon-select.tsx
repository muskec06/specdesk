// SPDX-License-Identifier: AGPL-3.0-or-later
import { ICON_NAMES, type IconName } from '@specdesk/spec/browser';
import { NativeSelect } from '../components/fields.js';
import { Icon } from '../components/icon.js';

/** Picks one of the menu icons by name and shows it (faz-19/02). */
export function IconSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const known = (ICON_NAMES as readonly string[]).includes(value);
  return (
    <span className="flex items-center gap-2">
      <NativeSelect
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-40"
      >
        <option value="">—</option>
        {value && !known ? <option value={value}>{value}</option> : null}
        {ICON_NAMES.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </NativeSelect>
      {known ? <Icon name={value as IconName} className="h-5 w-5" /> : null}
    </span>
  );
}
