// SPDX-License-Identifier: AGPL-3.0-or-later
import { clockText, clockValue, zoneCity } from '../model/clock.js';
import { useZone } from './zone.js';
import {
  fillFilter,
  fromPercent,
  isPercent,
  toPercent,
  withoutSign,
  type Field,
} from '@specdesk/spec/browser';
import { useState } from 'react';
import { cn } from '../cn.js';
import { Checkbox, Input, NativeSelect, Textarea, type InputProps } from '../components/fields.js';
import { t } from '../i18n-more.js';
import type { Lang } from '../i18n.js';
import { Picks } from '../components/picks.js';
import { LinkPicker, type Picked } from './link-picker.js';
import { NarrowedPicker } from './narrowed-picker.js';

export const labelClass = (required: boolean) =>
  cn('text-xs font-medium text-muted', required && "after:ml-0.5 after:content-['*']");

/** Editor value → API value; empty means no value. */
export function toApi(type: Field['type'], v: unknown): unknown {
  if (typeof v !== 'string') return v ?? null;
  const s = v.trim();
  if (s === '') return null;
  if (type === 'int') return /^-?\d+$/.test(s) ? Number(s) : s;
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

/** API value → editor value; times on the clock of the app, like they display. */
function toEditor(type: Field['type'], v: unknown, zone?: string): string {
  if (v === null || v === undefined) return '';
  if (type === 'datetime' && typeof v === 'string') return clockText(v, zone);
  return String(v);
}

/** A stored amount without its padding zeros: 3.000 → 3, 129.0000 → 129.00 (money). */
export const tidyNumber = (v: string, money: boolean): string =>
  /^-?\d+\.\d+$/.test(v) ? v.replace(money ? /(\.\d\d\d*?)0+$/ : /\.?0+$/, money ? '$1' : '') : v;

/** Decimal and money editor: tidy until the user types, then exactly what they typed. */
function NumberInput({
  value,
  money,
  percent,
  sign,
  onChange,
  ...rest
}: Omit<InputProps, 'value' | 'onChange'> & {
  value: string;
  money: boolean;
  /** The value is a fraction, and people type the percent. */
  percent?: boolean;
  sign?: string | undefined;
  onChange: (v: string) => void;
}) {
  /** What was typed, and the value that made. */
  const [typed, setTyped] = useState<{ text: string; value: string }>();
  const signId = `${rest.id}-sign`;
  const input = (
    <Input
      {...rest}
      {...(sign
        ? { 'aria-describedby': [signId, rest['aria-describedby']].filter(Boolean).join(' ') }
        : {})}
      type="text"
      inputMode="decimal"
      className={cn('text-right tabular-nums', sign && (percent ? 'pl-7' : 'pl-11'))}
      value={
        typed?.value === value ? typed.text : percent ? toPercent(value) : tidyNumber(value, money)
      }
      onChange={(e) => {
        const text = e.target.value;
        const next = percent ? fromPercent(withoutSign(text) ?? text) : text;
        setTyped({ text, value: next });
        onChange(next);
      }}
    />
  );
  return sign ? (
    <div className="relative">
      <span
        id={signId}
        className="pointer-events-none absolute inset-y-0 left-2 flex items-center text-xs text-muted"
      >
        {sign}
      </span>
      {input}
    </div>
  ) : (
    input
  );
}

const INPUT_TYPE: Partial<Record<Field['type'], string>> = {
  int: 'number',
  date: 'date',
  datetime: 'datetime-local',
};
const FORMAT_TYPE = { email: 'email', phone: 'tel', url: 'url', percent: 'text' } as const;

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
  /** The currency an amount is typed in, shown where records may differ (D-248). */
  sign?: string | undefined;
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
  sign,
  lang,
}: WidgetProps) {
  const zone = useZone();
  const common = {
    id,
    'aria-label': ariaLabel,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? `${id}-error` : undefined,
    'aria-required': f.required || undefined,
  };
  switch (f.type) {
    case 'link': {
      const picker = {
        ...common,
        target: f.to ?? '',
        value: typeof value === 'string' ? value : null,
        text,
        onPick: (picked: Picked | null) => {
          if (picked) onTitle?.(`${f.to}:${picked.id}`, picked.title);
          onChange(picked ? picked.id : null);
        },
        lang,
      };
      return f.filter?.includes('{') && valueOf ? (
        <NarrowedPicker {...picker} filter={f.filter} valueOf={valueOf} />
      ) : (
        <LinkPicker {...picker} filter={f.filter && fillFilter(f.filter, () => undefined)} />
      );
    }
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
    case 'multiselect':
      return (
        <Picks
          id={id}
          aria-describedby={common['aria-describedby']}
          name={ariaLabel ?? label}
          className="min-h-row"
          options={options ?? []}
          value={Array.isArray(value) ? (value as string[]) : []}
          onChange={onChange}
        />
      );
    case 'decimal':
    case 'money':
      return (
        <NumberInput
          {...common}
          money={f.type === 'money'}
          percent={isPercent(f)}
          sign={isPercent(f) ? '%' : sign}
          value={toEditor(f.type, value)}
          onChange={onChange}
        />
      );
    default: {
      const type = INPUT_TYPE[f.type] ?? (f.format ? FORMAT_TYPE[f.format] : undefined) ?? 'text';
      return (
        <div className="flex items-center gap-2">
          <Input
            {...common}
            type={type}
            value={toEditor(f.type, value, zone)}
            onChange={(e) =>
              onChange(f.type === 'datetime' ? clockValue(e.target.value, zone) : e.target.value)
            }
          />
          {f.type === 'datetime' ? (
            <span className="text-xs text-muted" title={zone}>
              {zoneCity(zone)}
            </span>
          ) : null}
        </div>
      );
    }
  }
}
