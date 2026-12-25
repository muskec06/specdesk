// SPDX-License-Identifier: AGPL-3.0-or-later
import { cn } from '../cn.js';
import { HEAD, NAME, RowButton, useFieldName } from './studio-parts.js';
import { Checkbox, NativeSelect } from '../components/fields.js';
import { t } from '../i18n-studio.js';
import type { SortKey } from '../model/view-editor.js';
import { useApp } from './context.js';

/** The sort keys of a list: fields picked in order, each ascending or descending. */
export function SortEditor({
  name,
  sort,
  fields,
  system = true,
  show,
  onChange,
}: {
  /** Accessible name; the label itself says "Sort". */
  name?: string;
  sort: SortKey[];
  fields: string[];
  /** Offer the record's name and dates as well. */
  system?: boolean;
  /** What people read for a field. */
  show?: ((field: string) => string) | undefined;
  onChange: (next: SortKey[]) => void;
}) {
  const { lang } = useApp();
  const text = useFieldName(show);
  const label = name ?? t('studio.sort', lang);
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-1">
      <p className={HEAD}>{t('studio.sort', lang)}</p>
      {sort.map((k, i) => (
        <div key={k.field} className="flex items-center gap-2">
          <span
            title={k.field}
            className={cn('w-44', text(k.field) === k.field ? NAME : 'text-sm')}
          >
            {text(k.field)}
          </span>
          <label className="flex items-center gap-1">
            <Checkbox
              aria-label={`${text(k.field)} ${t('studio.descending', lang)}`}
              checked={k.desc}
              onCheckedChange={(v) =>
                onChange(sort.map((x, j) => (j === i ? { ...x, desc: v === true } : x)))
              }
            />
            {t('studio.descending', lang)}
          </label>
          <RowButton
            does="remove"
            label={`${text(k.field)} ${t('studio.removeSort', lang)}`}
            onClick={() => onChange(sort.filter((_, j) => j !== i))}
          />
        </div>
      ))}
      <NativeSelect
        aria-label={name ? `${name}: ${t('studio.addSort', lang)}` : t('studio.addSort', lang)}
        value=""
        onChange={(e) =>
          e.target.value && onChange([...sort, { field: e.target.value, desc: false }])
        }
        className="w-auto min-w-56 self-start"
      >
        <option value="">{t('studio.addSort', lang)}</option>
        {[...new Set([...(system ? ['record_name', 'created_at', 'updated_at'] : []), ...fields])]
          .filter((f) => !sort.some((k) => k.field === f))
          .map((f) => (
            <option key={f} value={f}>
              {text(f)}
            </option>
          ))}
      </NativeSelect>
    </div>
  );
}
