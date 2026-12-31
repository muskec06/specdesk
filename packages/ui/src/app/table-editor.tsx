// SPDX-License-Identifier: AGPL-3.0-or-later
import { useContext } from 'react';
import { AppContext } from './context.js';
import { useZone } from './zone.js';
import { defaultValue, type Field } from '@specdesk/spec/browser';
import { clearedLinks } from '../model/filters.js';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { Icon } from '../components/icon.js';
import { t } from '../i18n-more.js';
import type { Lang } from '../i18n.js';
import type { FormField } from '../model/form-view.js';
import { usePhone } from './phone.js';
import { Widget, editableField } from './widgets.js';
import { sayError } from '../model/say-error.js';

type Row = Record<string, unknown>;

export interface TableEditorProps {
  /** The table field as the view model shows it (cells formatted, errors per cell). */
  field: FormField;
  def: Field;
  rows: Row[];
  /** The rows as typed so far: a cell emptied to type another value stays empty. */
  raw?: Row[] | undefined;
  /** The rows without the values that are worked out: a change starts from these (D-383). */
  bare: Row[];
  onChange: (rows: Row[]) => void;
  onTitle: (key: string, title: string) => void;
  /** The parent record's values, for link filters of the rows. */
  valueOf?: (name: string) => unknown;
  /** The currency amounts of a column are typed in, where records may differ. */
  signOf?: (field: Field) => string | undefined;
  lang: Lang;
}

/** A new row with the child fields' defaults. */
export function newRow(def: Field, zone?: string, now = new Date()): Row {
  const row: Row = {};
  for (const c of def.fields ?? []) {
    const v = defaultValue(c, now, zone);
    if (v !== undefined) row[c.name] = v;
  }
  return row;
}

/** Child rows: a grid of typed widgets with add, remove and reorder (computed cells read-only). */
export function TableEditor({
  field,
  def,
  rows,
  raw,
  bare,
  onChange,
  onTitle,
  valueOf,
  signOf,
  lang,
}: TableEditorProps) {
  const phone = usePhone();
  const zone = useZone();
  const objects = useContext(AppContext)?.model.objects;
  const cols = (def.fields ?? []).filter((c) => !c.hidden);
  const vmRows = field.table?.rows ?? [];
  const set = (i: number, name: string, v: unknown) =>
    onChange(
      bare.map((r, j) =>
        j === i ? { ...r, ...clearedLinks(def.fields ?? [], name, v, r), [name]: v } : r,
      ),
    );
  const move = (i: number, by: number) => {
    const next = [...bare];
    const [r] = next.splice(i, 1);
    next.splice(i + by, 0, r!);
    onChange(next);
  };
  const isNumber = (j: number) => field.table?.columns[j]?.align === 'right';
  const labelOf = (j: number) => field.table?.columns[j]?.label ?? cols[j]!.name;
  /** The editor or value of one cell, with its error. */
  const cellOf = (r: Row, i: number, j: number) => {
    const c = cols[j]!;
    const n = i + 1;
    const id = `f-${field.name}-${i}-${c.name}`;
    const cell = vmRows[i]?.cells[j];
    const error = vmRows[i]?.issues[c.name];
    const worked = vmRows[i]?.worked?.[c.name];
    const emptied = worked && raw?.[i]?.[c.name] === '';
    return (
      <>
        {editableField(c) && !field.readonly ? (
          <Widget
            id={id}
            field={c}
            label={labelOf(j)}
            ariaLabel={`${labelOf(j)} ${n}`}
            value={emptied ? '' : r[c.name]}
            text={cell?.text ?? ''}
            error={error}
            options={c.options?.map((o) => ({
              value: o.value,
              label: o.label[lang] ?? o.label['en'] ?? o.value,
            }))}
            onChange={(v) => set(i, c.name, v)}
            onTitle={onTitle}
            valueOf={(name) =>
              def.fields?.some((x) => x.name === name) ? r[name] : valueOf?.(name)
            }
            sign={signOf?.(c)}
            lang={lang}
          />
        ) : (
          <p
            className={cn(
              'flex items-center px-1',
              !field.readonly && 'min-h-row',
              isNumber(j) && 'justify-end tabular-nums',
            )}
            aria-label={`${labelOf(j)} ${n}`}
          >
            {cell?.text || '—'}
          </p>
        )}
        {worked?.text && (worked.typed || emptied) ? (
          <button
            type="button"
            className={cn(
              'block w-full px-1 text-xs text-accent hover:underline',
              isNumber(j) ? 'text-right tabular-nums' : 'text-left',
            )}
            aria-label={`${t('form.workedUse', lang)}: ${labelOf(j)} ${n}, ${worked.text}`}
            title={t('form.workedUse', lang)}
            onClick={() => set(i, c.name, null)}
          >
            {t('form.workedIs', lang, { value: worked.text })}
          </button>
        ) : null}
        {error ? (
          <p id={`${id}-error`} className="px-1 text-xs text-danger">
            {sayError(error, lang, objects)}
          </p>
        ) : null}
      </>
    );
  };
  /** Up, down and remove for row `i`. */
  const rowActions = (i: number) => {
    const n = i + 1;
    return field.readonly ? null : (
      <>
        <Button
          size="sm"
          variant="ghost"
          className="px-1.5"
          aria-label={t('table.up', lang, { n })}
          disabled={i === 0}
          onClick={() => move(i, -1)}
        >
          ↑
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="px-1.5"
          aria-label={t('table.down', lang, { n })}
          disabled={i === rows.length - 1}
          onClick={() => move(i, 1)}
        >
          ↓
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="px-1.5"
          aria-label={t('table.remove', lang, { n })}
          onClick={() => onChange(bare.filter((_, j) => j !== i))}
        >
          <Icon name="close" />
        </Button>
      </>
    );
  };
  const addRow = field.readonly ? null : (
    <Button
      size="sm"
      icon="plus"
      className="self-start"
      onClick={() => onChange([...bare, newRow(def, zone)])}
    >
      {t('table.add', lang)}
    </Button>
  );

  // A phone has no room for columns: each row is a card with labelled values (faz-18/03).
  if (phone)
    return (
      <div className="flex flex-col gap-2">
        {rows.length === 0 ? (
          <p className="rounded-sd border border-border p-3 text-center text-sm text-muted">
            {t('table.empty', lang)}
          </p>
        ) : null}
        <ol aria-labelledby={`f-${field.name}-label`} className="flex flex-col gap-2 empty:hidden">
          {rows.map((r, i) => (
            <li key={i} className="rounded-sd border border-border p-2 text-sm">
              <div className="flex items-center">
                <span className="flex-1 px-1 text-xs text-muted tabular-nums">#{i + 1}</span>
                {rowActions(i)}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {cols.map((c, j) => (
                  <div key={c.name} className={cn('min-w-0', !isNumber(j) && 'col-span-2')}>
                    {/* The editor carries the name with the row number; this is for the eye. */}
                    <span
                      aria-hidden
                      className={cn(
                        'mb-1 block px-1 text-xs text-muted',
                        isNumber(j) && 'text-right',
                      )}
                    >
                      {labelOf(j)}
                    </span>
                    {cellOf(r, i, j)}
                  </div>
                ))}
              </div>
            </li>
          ))}
        </ol>
        {addRow}
      </div>
    );

  return (
    <div className="flex flex-col gap-2">
      <div className="relative overflow-x-auto rounded-sd border border-border">
        <table className="w-full text-sm [--sd-pad:8px]" aria-labelledby={`f-${field.name}-label`}>
          <thead className="bg-surface-2 text-left text-xs text-muted">
            <tr>
              <th className="w-8 px-2 py-1 font-medium">#</th>
              {cols.map((c, j) => (
                <th
                  key={c.name}
                  className={cn('px-2 py-1 font-medium', isNumber(j) && 'text-right')}
                >
                  {labelOf(j)}
                </th>
              ))}
              {field.readonly ? null : (
                <th className="w-24">
                  <span className="sr-only">{t('table.actions', lang)}</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={cols.length + 2} className="px-2 py-3 text-center text-muted">
                  {t('table.empty', lang)}
                </td>
              </tr>
            ) : null}
            {rows.map((r, i) => (
              <tr key={i} className="border-t border-border align-top">
                <td className="px-2 py-1 text-muted tabular-nums">
                  <span className={cn('flex items-center', !field.readonly && 'h-row')}>
                    {i + 1}
                  </span>
                </td>
                {cols.map((c, j) => (
                  <td
                    key={c.name}
                    className={cn(
                      'px-1 py-1',
                      isNumber(j) ? 'min-w-20' : c.type === 'link' ? 'min-w-44' : 'min-w-32',
                    )}
                  >
                    {cellOf(r, i, j)}
                  </td>
                ))}
                {field.readonly ? null : (
                  <td className="px-1 py-2 whitespace-nowrap">{rowActions(i)}</td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {addRow}
    </div>
  );
}
