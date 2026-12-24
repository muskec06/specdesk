// SPDX-License-Identifier: AGPL-3.0-or-later
import { cn } from '../cn.js';
import { HEAD, NAME, RowButton, useFieldName } from './studio-parts.js';
import { NativeSelect } from '../components/fields.js';
import { t } from '../i18n-studio.js';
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
  addText = addLabel,
  items,
  fields,
  onChange,
  extra,
  name = label,
  itemPrefix = '',
  ordered = true,
  show,
}: {
  label: string;
  /** Accessible name of the "add" select. */
  addLabel: string;
  /** What the select says, when its name is longer. */
  addText?: string;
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
  /** What people read for a field; its name shows on hover. */
  show?: ((field: string) => string) | undefined;
}) {
  const { lang } = useApp();
  const text = useFieldName(show);
  return (
    <div role="group" aria-label={name} className="flex flex-col gap-1">
      <p className={HEAD}>{label}</p>
      <ol className="flex flex-col gap-1">
        {items.map((c, i) => (
          <li key={c} className="flex items-center gap-1">
            <span title={c} className={cn('w-44', text(c) === c ? NAME : 'text-sm')}>
              {text(c)}
            </span>
            {ordered ? (
              <>
                <RowButton
                  does="up"
                  label={`${itemPrefix}${text(c)} ${t('studio.up', lang)}`}
                  onClick={() => onChange(moved(items, i, -1))}
                />
                <RowButton
                  does="down"
                  label={`${itemPrefix}${text(c)} ${t('studio.down', lang)}`}
                  onClick={() => onChange(moved(items, i, 1))}
                />
              </>
            ) : null}
            <RowButton
              does="remove"
              label={`${itemPrefix}${text(c)} ${t('studio.remove', lang)}`}
              onClick={() => onChange(items.filter((x) => x !== c))}
            />
            {extra?.(c)}
          </li>
        ))}
      </ol>
      <NativeSelect
        aria-label={addLabel}
        value=""
        onChange={(e) => e.target.value && onChange([...items, e.target.value])}
        className="w-auto min-w-56 self-start"
      >
        <option value="">{addText}</option>
        {fields
          .filter((f) => !items.includes(f))
          .map((f) => (
            <option key={f} value={f}>
              {text(f)}
            </option>
          ))}
      </NativeSelect>
    </div>
  );
}
