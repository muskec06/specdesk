// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Column chooser of a list (faz-16/03b): show, hide and reorder columns (Alt+Up/Down or
 * drag), and pick the density. Changes stay a draft until saved as a view.
 */
import type { ObjectDef } from '@specdesk/spec/browser';
import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { Checkbox, NativeSelect } from '../components/fields.js';
import { Dialog } from '../components/overlays.js';
import { t } from '../i18n.js';
import type { ViewColumn } from '../model/source.js';
import { columnChoices } from '../model/views.js';
import type { ListDraft } from '../model/list-view.js';
import { useApp } from './context.js';

export const WIDTH = { min: 40, max: 800, step: 16 } as const;

export function ColumnChooser({
  def,
  view,
  columns,
  density,
  onChange,
}: {
  def: ObjectDef;
  view: string;
  /** The list's columns now, in order, with their widths. */
  columns: ViewColumn[];
  density: 'comfortable' | 'compact' | undefined;
  onChange: (draft: ListDraft) => void;
}) {
  const { lang, model } = useApp();
  const [open, setOpen] = useState(false);
  const [dragged, setDragged] = useState<string>();
  const choices = columnChoices(model, def, view, lang);
  const shown = new Set(columns.map((c) => c.field));
  const rows = [
    ...columns.flatMap((c) => choices.filter((x) => x.field === c.field)),
    ...choices.filter((x) => !shown.has(x.field)),
  ];
  const set = (next: ViewColumn[]) => {
    if (next.length) onChange({ columns: next, ...(density ? { density } : {}) });
  };
  const toggle = (field: string, on: boolean) =>
    set(on ? [...columns, { field }] : columns.filter((c) => c.field !== field));
  const move = (field: string, to: number) => {
    const from = columns.findIndex((c) => c.field === field);
    if (from < 0 || to < 0 || to >= columns.length || to === from) return;
    const next = [...columns];
    next.splice(to, 0, ...next.splice(from, 1));
    set(next);
  };
  const onKey = (e: KeyboardEvent, field: string) => {
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    const at = columns.findIndex((c) => c.field === field);
    move(field, at + (e.key === 'ArrowUp' ? -1 : 1));
  };

  return (
    <>
      <Button size="sm" variant="ghost" icon="columns" onClick={() => setOpen(true)}>
        {t('columns.open', lang)}
      </Button>
      <Dialog open={open} onOpenChange={setOpen} title={t('columns.title', lang)}>
        <p className="mb-2 text-xs text-muted">{t('columns.keys', lang)}</p>
        <ul aria-label={t('columns.title', lang)} className="flex max-h-80 flex-col overflow-auto">
          {rows.map((c) => {
            const on = shown.has(c.field);
            const at = columns.findIndex((x) => x.field === c.field);
            return (
              <li
                key={c.field}
                draggable={on}
                onDragStart={() => setDragged(c.field)}
                onDragOver={(e) => on && e.preventDefault()}
                onDrop={() => dragged && on && move(dragged, at)}
                onKeyDown={(e) => onKey(e, c.field)}
                className={cn(
                  'flex items-center gap-2 rounded-sd-sm px-1 py-0.5 text-sm',
                  on && 'cursor-grab',
                )}
              >
                <label className="flex flex-1 items-center gap-2">
                  <Checkbox
                    checked={on}
                    disabled={on && columns.length === 1}
                    onCheckedChange={(v) => toggle(c.field, v)}
                  />
                  {c.label}
                </label>
                {on ? (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={t('columns.up', lang, { name: c.label })}
                      disabled={at === 0}
                      onClick={() => move(c.field, at - 1)}
                    >
                      ↑
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={t('columns.down', lang, { name: c.label })}
                      disabled={at === columns.length - 1}
                      onClick={() => move(c.field, at + 1)}
                    >
                      ↓
                    </Button>
                  </>
                ) : null}
              </li>
            );
          })}
        </ul>
        <label className="mt-3 flex items-center gap-2 text-sm">
          {t('columns.density', lang)}
          <NativeSelect
            value={density ?? ''}
            onChange={(e) =>
              onChange({
                columns,
                ...(e.target.value ? { density: e.target.value as 'compact' } : {}),
              })
            }
          >
            <option value="">{t('columns.normal', lang)}</option>
            <option value="compact">{t('columns.compact', lang)}</option>
            <option value="comfortable">{t('columns.comfortable', lang)}</option>
          </NativeSelect>
        </label>
      </Dialog>
    </>
  );
}

/**
 * The edge of a header cell that sets the column's width: drag it, or focus it and use
 * the left and right arrows.
 */
export function ResizeHandle({
  name,
  width,
  onWidth,
}: {
  name: string;
  /** Pixels now (measured when the column has none). */
  width: () => number;
  onWidth: (px: number) => void;
}) {
  const { lang } = useApp();
  const clamp = (px: number) => Math.round(Math.min(WIDTH.max, Math.max(WIDTH.min, px)));
  const onPointerDown = (e: PointerEvent<HTMLSpanElement>) => {
    e.preventDefault();
    const start = e.clientX;
    const from = width();
    const onMove = (m: globalThis.PointerEvent) => onWidth(clamp(from + m.clientX - start));
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };
  return (
    <span
      role="separator"
      aria-orientation="vertical"
      aria-label={t('columns.resize', lang, { name })}
      aria-valuemin={WIDTH.min}
      aria-valuemax={WIDTH.max}
      aria-valuenow={Math.round(width())}
      tabIndex={0}
      className="absolute top-0 right-0 h-full w-1.5 cursor-col-resize hover:bg-accent focus:bg-accent focus:outline-none"
      onPointerDown={onPointerDown}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        onWidth(clamp(width() + (e.key === 'ArrowRight' ? WIDTH.step : -WIDTH.step)));
      }}
    />
  );
}
