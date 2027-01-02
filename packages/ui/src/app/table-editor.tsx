// SPDX-License-Identifier: AGPL-3.0-or-later
import { useContext, useEffect, useRef, type ClipboardEvent, type KeyboardEvent } from 'react';
import { Link } from 'react-router';
import { AppContext } from './context.js';
import { useZone } from './zone.js';
import { defaultValue, type Field } from '@specdesk/spec/browser';
import { refValue } from '../model/fetched.js';
import { clearedLinks } from '../model/filters.js';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { Icon } from '../components/icon.js';
import { t } from '../i18n-more.js';
import type { Lang } from '../i18n.js';
import { newKey } from '../model/drafts.js';
import type { FormField } from '../model/form-view.js';
import { pastedCells, readCell } from '../model/paste.js';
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

/** Rows a paste may make a table grow to. */
const PASTE_MAX = 500;

/** A new row with the child fields' defaults. */
export function newRow(def: Field, zone?: string, now = new Date()): Row {
  const row: Row = {};
  for (const c of def.fields ?? []) {
    const v = defaultValue(c, now, zone);
    if (v !== undefined) row[c.name] = v;
  }
  return row;
}

/**
 * Child rows: a grid of typed widgets with add, remove and reorder (computed cells read-only).
 * Enter goes to the next row or makes one; cells copied from a sheet go into the cells from here on.
 */
export function TableEditor({
  field,
  def,
  rows: given,
  raw,
  bare: own,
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
  /** The rows are records of their own, saved with this one. */
  const part = field.table?.part;
  const canAdd = !field.readonly && part?.add !== false;
  const open = (i: number, j: number) =>
    !field.readonly && !vmRows[i]?.fixed && editableField(cols[j]!);
  /** A record keeps the key it is made under, however often the save is tried. */
  const make = (): Row => ({ ...(part ? { id: newKey() } : {}), ...newRow(def, zone) });
  // An empty table starts with a row to type in, which is none until something is typed.
  const first = useRef<Row>(undefined);
  const waiting = canAdd && own.length === 0;
  if (!waiting) first.current = undefined;
  else first.current ??= make();
  const bare = waiting ? [first.current!] : own;
  const rows = waiting ? bare : given;
  const next = useRef<string>(undefined);
  const focusAt = (i: number, j: number) => {
    const el = document.getElementById(`f-${field.name}-${i}-${cols[j]!.name}`);
    el?.focus();
    return !!el;
  };
  useEffect(() => {
    if (next.current === undefined) return;
    const [i, j] = next.current.split(':').map(Number);
    if (focusAt(i!, j!)) next.current = undefined;
  });
  const add = () => {
    next.current = `${own.length}:${Math.max(
      0,
      cols.findIndex((c) => editableField(c)),
    )}`;
    // Asked for, the row that waits is one.
    onChange(waiting ? bare : [...bare, make()]);
  };
  /** The row and column of a cell that an event came from. */
  const cellAt = (e: { target: EventTarget }): [number, number] | undefined => {
    const at = (e.target as HTMLElement).closest<HTMLElement>('[data-cell]')?.dataset['cell'];
    return at === undefined ? undefined : (at.split(':').map(Number) as [number, number]);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const at = cellAt(e);
    const el = e.target as HTMLElement;
    if (!at || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.nativeEvent.isComposing)
      return;
    const [i, j] = at;
    // Enter opens and picks in a list, and breaks a line in a long text.
    const line = el.tagName === 'INPUT' && el.getAttribute('role') !== 'combobox';
    if (e.key === 'Enter' && line) {
      e.preventDefault();
      if (i + 1 < rows.length) focusAt(i + 1, j);
      else if (canAdd && !waiting) add();
    } else if (e.key === 'Tab' && part && canAdd && i === rows.length - 1) {
      const last = cols.every((_, k) => k <= j || !open(i, k));
      const blank = make();
      const typed = cols.some(
        (c) => editableField(c) && (bare[i]?.[c.name] ?? '') !== (blank[c.name] ?? ''),
      );
      if (!last || !typed) return;
      e.preventDefault();
      add();
    }
  };
  const onPaste = (e: ClipboardEvent) => {
    const at = cellAt(e);
    const text = e.clipboardData.getData('text/plain');
    const long = (e.target as HTMLElement).tagName === 'TEXTAREA' && !text.includes('\t');
    const cells = at && !field.readonly && !long ? pastedCells(text) : undefined;
    if (!at || !cells) return;
    e.preventDefault();
    const to = cols.flatMap((c, j) => (j >= at[1] && editableField(c) ? [c] : []));
    const list = [...bare];
    let i = at[0];
    for (const line of cells) {
      while (vmRows[i]?.fixed) i += 1;
      if (i >= list.length && (!canAdd || i >= PASTE_MAX)) break;
      const row = { ...(list[i] ?? make()) };
      to.forEach((c, k) => {
        if (k >= line.length) return;
        const v = readCell(c, line[k]!, lang);
        if (c.type === 'link' && typeof v === 'string') onTitle(`${c.to}:${v}`, v);
        row[c.name] = v;
      });
      list[i] = row;
      i += 1;
    }
    onChange(list);
  };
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
        {open(i, j) ? (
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
            valueOf={(name) => {
              const own = def.fields?.find((x) => x.name === name);
              if (!own) return valueOf?.(name);
              // A record that is a row copies from the one it stands on, as it is typed now.
              const [link, ...path] = own.fetch?.split('.') ?? [];
              if (part && path.length && !def.fields?.some((x) => x.name === link))
                return (!own.live && r[name]) || valueOf?.(path.join('.'));
              return refValue(def.fields ?? [], name, (n) => r[n]);
            }}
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
    if (field.readonly || waiting) return null;
    const remove = vmRows[i]?.stays ? null : (
      <Button
        size="sm"
        variant="ghost"
        className="px-1.5"
        aria-label={t('table.remove', lang, { n })}
        onClick={() => onChange(bare.filter((_, j) => j !== i))}
      >
        <Icon name="close" />
      </Button>
    );
    if (part)
      return (
        <>
          {rows[i]?.['version'] === undefined ? null : (
            <Link
              to={`/${part.object}/${String(rows[i]!['id'])}`}
              className="sd-tap inline-flex px-1.5 text-muted hover:text-text"
              aria-label={t('table.open', lang, { n })}
            >
              <Icon name="open" />
            </Link>
          )}
          {remove}
        </>
      );
    return (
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
        {remove}
      </>
    );
  };
  const addRow = !canAdd ? null : (
    <Button size="sm" icon="plus" className="self-start" onClick={add}>
      {t('table.add', lang)}
    </Button>
  );

  // A phone has no room for columns: each row is a card with labelled values (faz-18/03).
  if (phone)
    return (
      <div className="flex flex-col gap-2" onKeyDown={onKeyDown} onPaste={onPaste}>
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
                  <div
                    key={c.name}
                    data-cell={`${i}:${j}`}
                    className={cn('min-w-0', !isNumber(j) && 'col-span-2')}
                  >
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
    <div className="flex flex-col gap-2" onKeyDown={onKeyDown} onPaste={onPaste}>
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
                <th className={cn(part ? 'sticky right-0 w-16 bg-surface-2' : 'w-24')}>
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
                    data-cell={`${i}:${j}`}
                    className={cn(
                      'px-1 py-1',
                      isNumber(j) ? 'min-w-20' : c.type === 'link' ? 'min-w-44' : 'min-w-32',
                    )}
                  >
                    {cellOf(r, i, j)}
                  </td>
                ))}
                {field.readonly ? null : (
                  <td
                    className={cn(
                      'px-1 py-2 whitespace-nowrap',
                      // A record of its own has wide rows: what is done with one stays in sight.
                      part && 'sticky right-0 bg-surface',
                    )}
                  >
                    {rowActions(i)}
                  </td>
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
