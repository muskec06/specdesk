// SPDX-License-Identifier: AGPL-3.0-or-later
import { fillFilter, type Field } from '@specdesk/spec/browser';
import { cn } from '../cn.js';
import { Checkbox, Input, NativeSelect, Textarea } from '../components/fields.js';
import { t, type Lang } from '../i18n.js';
import { LinkPicker } from './link-picker.js';

export const labelClass = (required: boolean) =>
  cn('text-xs font-medium text-muted', required && "after:ml-0.5 after:content-['*']");

/** Editor value → API value; empty means no value. */
export function toApi(type: Field['type'], v: unknown): unknown {
  if (typeof v !== 'string') return v ?? null;
  const s = v.trim();
  if (s === '') return null;
  if (type === 'int') return /^-?\d+$/.test(s) ? Number(s) : s;
  if (type === 'datetime') return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s) ? `${s}:00.000Z` : s;
  return type === 'text' || type === 'longtext' ? v : s;
}

/** Whether the form edits this field (computed, readonly and files are shown only). */
export function editableField(f: Field): boolean {
  return !f.hidden && !f.readonly && f.computed === undefined && f.type !== 'attachment';
}

/** Child rows → API rows: row ids kept, editable child fields converted, empties left out. */
export function rowsToApi(table: Field, rows: unknown): Record<string, unknown>[] {
  if (!Array.isArray(rows)) return [];
  return (rows as Record<string, unknown>[]).map((r) => {
    const out: Record<string, unknown> = {};
    if (r['id'] !== undefined) out['id'] = r['id'];
    for (const c of table.fields ?? []) {
      if (c.readonly || c.computed !== undefined) continue;
      const v = toApi(c.type, r[c.name]);
      if (v !== null) out[c.name] = v;
    }
    return out;
  });
}

/** API value → editor value (datetimes edit in UTC, like they display). */
function toEditor(type: Field['type'], v: unknown): string {
  if (v === null || v === undefined) return '';
  if (type === 'datetime' && typeof v === 'string') return v.slice(0, 16);
  return String(v);
}

const INPUT_TYPE: Partial<Record<Field['type'], string>> = {
  int: 'number',
  date: 'date',
  datetime: 'datetime-local',
};
const FORMAT_TYPE = { email: 'email', phone: 'tel', url: 'url' } as const;

export interface WidgetProps {
  /** Element id; the error, if any, is at `${id}-error`. */
  id: string;
  field: Field;
  /** The field's label (names checkboxes). */
  label: string;
  /** Accessible name when no <label> points at the widget (table cells). */
  ariaLabel?: string;
  value: unknown;
  /** Display text of the value (link titles). */
  text: string;
  error?: string | undefined;
  options?: { value: string; label: string }[] | undefined;
  onChange: (v: unknown) => void;
  /** Values of the record being edited, for a link filter's `{field}` (D-194). */
  valueOf?: ((name: string) => unknown) | undefined;
  /** A picked link's title, to show it before the record is saved. */
  onTitle?: (key: string, title: string) => void;
  lang: Lang;
}

/** The editor for one field value, by field type. */
export function Widget({
  id,
  field: f,
  label,
  ariaLabel,
  value,
  text,
  error,
  options,
  onChange,
  valueOf,
  onTitle,
  lang,
}: WidgetProps) {
  const common = {
    id,
    'aria-label': ariaLabel,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? `${id}-error` : undefined,
    'aria-required': f.required || undefined,
  };
  switch (f.type) {
    case 'link':
      return (
        <LinkPicker
          {...common}
          target={f.to ?? ''}
          filter={f.filter && fillFilter(f.filter, valueOf ?? (() => undefined))}
          value={typeof value === 'string' ? value : null}
          text={text}
          onPick={(picked) => {
            if (picked) onTitle?.(`${f.to}:${picked.id}`, picked.title);
            onChange(picked ? picked.id : null);
          }}
          lang={lang}
        />
      );
    case 'longtext':
      return (
        <Textarea
          {...common}
          value={toEditor(f.type, value)}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case 'bool':
      return (
        <Checkbox
          id={id}
          aria-label={ariaLabel ?? label}
          checked={value === true}
          onCheckedChange={(v) => onChange(v)}
        />
      );
    case 'select':
      return (
        <NativeSelect
          {...common}
          className="w-full"
          value={toEditor(f.type, value)}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">{t('select.placeholder', lang)}</option>
          {(options ?? []).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </NativeSelect>
      );
    default: {
      const type = INPUT_TYPE[f.type] ?? (f.format ? FORMAT_TYPE[f.format] : undefined) ?? 'text';
      const numeric = f.type === 'decimal' || f.type === 'money';
      return (
        <div className="flex items-center gap-2">
          <Input
            {...common}
            type={type}
            inputMode={numeric ? 'decimal' : undefined}
            className={cn(numeric && 'text-right tabular-nums')}
            value={toEditor(f.type, value)}
            onChange={(e) => onChange(e.target.value)}
          />
          {f.type === 'datetime' ? (
            <span className="text-xs text-muted">{t('form.utc', lang)}</span>
          ) : null}
        </div>
      );
    }
  }
}
