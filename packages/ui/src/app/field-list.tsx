// SPDX-License-Identifier: AGPL-3.0-or-later
import { Button } from '../components/button.js';
import { NativeSelect } from '../components/fields.js';
import { t } from '../i18n.js';
import { useApp } from './context.js';

const moved = (items: string[], i: number, by: number) => {
  const next = [...items];
  const [c] = next.splice(i, 1);
  next.splice(Math.max(0, Math.min(next.length, i + by)), 0, c!);
  return next;
};

/** An ordered field list with up/down/remove buttons and an "add" select. */
export function FieldList({
  label,
  addLabel,
  items,
  fields,
  onChange,
  extra,
  name = label,
  itemPrefix = '',
  ordered = true,
}: {
  label: string;
  addLabel: string;
  items: string[];
  fields: string[];
  onChange: (items: string[]) => void;
  /** More controls after each field's buttons. */
  extra?: (field: string) => React.ReactNode;
  /** Accessible name, when the label alone is not unique. */
  name?: string;
  /** Put before the names of the fields' buttons, where they are not unique. */
  itemPrefix?: string;
  /** The order matters: show up and down. */
  ordered?: boolean;
}) {
  const { lang } = useApp();
  return (
    <div role="group" aria-label={name} className="flex flex-col gap-1">
      <p className="font-medium">{label}</p>
      <ol className="flex flex-col gap-1">
        {items.map((c, i) => (
          <li key={c} className="flex items-center gap-1">
            <span className="w-40 font-mono">{c}</span>
            {ordered ? (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`${itemPrefix}${c} ${t('studio.up', lang)}`}
                  onClick={() => onChange(moved(items, i, -1))}
                >
                  ↑
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`${itemPrefix}${c} ${t('studio.down', lang)}`}
                  onClick={() => onChange(moved(items, i, 1))}
                >
                  ↓
                </Button>
              </>
            ) : null}
            <Button
              variant="ghost"
              size="sm"
              aria-label={`${itemPrefix}${c} ${t('studio.remove', lang)}`}
              onClick={() => onChange(items.filter((x) => x !== c))}
            >
              ×
            </Button>
            {extra?.(c)}
          </li>
        ))}
      </ol>
      <NativeSelect
        aria-label={addLabel}
        value=""
        onChange={(e) => e.target.value && onChange([...items, e.target.value])}
        className="w-56"
      >
        <option value="">{addLabel}</option>
        {fields
          .filter((f) => !items.includes(f))
          .map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
      </NativeSelect>
    </div>
  );
}
