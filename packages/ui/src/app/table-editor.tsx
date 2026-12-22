// SPDX-License-Identifier: AGPL-3.0-or-later
import { defaultValue, type Field } from '@specdesk/spec/browser';
import { clearedLinks } from '../model/filters.js';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { Icon } from '../components/icon.js';
import { t, type Lang } from '../i18n.js';
import type { FormField } from '../model/views.js';
import { Widget, editableField } from './widgets.js';

type Row = Record<string, unknown>;

export interface TableEditorProps {
  /** The table field as the view model shows it (cells formatted, errors per cell). */
  field: FormField;
  def: Field;
  rows: Row[];
  onChange: (rows: Row[]) => void;
  onTitle: (key: string, title: string) => void;
  /** The parent record's values, for link filters of the rows. */
  valueOf?: (name: string) => unknown;
  lang: Lang;
}

/** A new row with the child fields' defaults. */
export function newRow(def: Field, now = new Date()): Row {
  const row: Row = {};
  for (const c of def.fields ?? []) {
    const v = defaultValue(c, now);
    if (v !== undefined) row[c.name] = v;
  }
  return row;
}

/** Child rows: a grid of typed widgets with add, remove and reorder (computed cells read-only). */
export function TableEditor({
  field,
  def,
  rows,
  onChange,
  onTitle,
  valueOf,
  lang,
}: TableEditorProps) {
  const cols = (def.fields ?? []).filter((c) => !c.hidden);
  const vmRows = field.table?.rows ?? [];
  const set = (i: number, name: string, v: unknown) =>
    onChange(
      rows.map((r, j) =>
        j === i ? { ...r, ...clearedLinks(def.fields ?? [], name, v, r), [name]: v } : r,
      ),
    );
  const move = (i: number, by: number) => {
    const next = [...rows];
    const [r] = next.splice(i, 1);
    next.splice(i + by, 0, r!);
    onChange(next);
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="relative overflow-x-auto rounded-sd border border-border">
        <table className="w-full text-sm" aria-labelledby={`f-${field.name}-label`}>
          <thead className="bg-surface-2 text-left text-xs text-muted">
            <tr>
              <th className="w-8 px-2 py-1 font-medium">#</th>
              {cols.map((c, j) => (
                <th
                  key={c.name}
                  className={cn(
                    'px-2 py-1 font-medium',
                    field.table?.columns[j]?.align === 'right' && 'text-right',
                  )}
                >
                  {field.table?.columns[j]?.label ?? c.name}
                </th>
              ))}
              <th className="w-24">
                <span className="sr-only">{t('table.actions', lang)}</span>
              </th>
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
            {rows.map((r, i) => {
              const n = i + 1;
              const vmRow = vmRows[i];
              return (
                <tr key={i} className="border-t border-border align-top">
                  <td className="px-2 py-1 text-muted tabular-nums">
                    <span className="flex h-row items-center">{n}</span>
                  </td>
                  {cols.map((c, j) => {
                    const id = `f-${field.name}-${i}-${c.name}`;
                    const cell = vmRow?.cells[j];
                    const error = vmRow?.issues[c.name];
                    const colLabel = field.table?.columns[j]?.label ?? c.name;
                    return (
                      <td
                        key={c.name}
                        className={cn(
                          'px-1 py-1',
                          field.table?.columns[j]?.align === 'right'
                            ? 'min-w-20'
                            : c.type === 'link'
                              ? 'min-w-44'
                              : 'min-w-32',
                        )}
                      >
                        {editableField(c) && !field.readonly ? (
                          <Widget
                            id={id}
                            field={c}
                            label={colLabel}
                            ariaLabel={`${colLabel} ${n}`}
                            value={r[c.name]}
                            text={cell?.text ?? ''}
                            error={error}
                            options={c.options?.map((o) => ({
                              value: o.value,
                              label: o.label[lang] ?? o.label['en'] ?? o.value,
                            }))}
                            onChange={(v) => set(i, c.name, v)}
                            onTitle={onTitle}
                            valueOf={(n) =>
                              def.fields?.some((x) => x.name === n) ? r[n] : valueOf?.(n)
                            }
                            lang={lang}
                          />
                        ) : (
                          <p
                            className={cn(
                              'flex min-h-row items-center px-1',
                              field.table?.columns[j]?.align === 'right' &&
                                'justify-end tabular-nums',
                            )}
                            aria-label={`${colLabel} ${n}`}
                          >
                            {cell?.text || '—'}
                          </p>
                        )}
                        {error ? (
                          <p id={`${id}-error`} className="px-1 text-xs text-danger">
                            {error}
                          </p>
                        ) : null}
                      </td>
                    );
                  })}
                  <td className="px-1 py-2 whitespace-nowrap">
                    {field.readonly ? null : (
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
                          onClick={() => onChange(rows.filter((_, j) => j !== i))}
                        >
                          <Icon name="close" />
                        </Button>
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {field.readonly ? null : (
        <Button
          size="sm"
          icon="plus"
          className="self-start"
          onClick={() => onChange([...rows, newRow(def)])}
        >
          {t('table.add', lang)}
        </Button>
      )}
    </div>
  );
}
