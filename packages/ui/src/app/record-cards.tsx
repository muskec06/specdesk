// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '../cn.js';
import type { Cell, Column } from '../model/views.js';
import { CellText } from './cell-text.js';

interface CardRow {
  id: string;
  href: string;
  cells: Cell[];
}

export interface RecordCardsProps<R extends CardRow> {
  columns: Column[];
  rows: R[];
  label: string;
  /** Draws a value that is more than text, e.g. a picture; `undefined` keeps the text. */
  value?: (row: R, column: Column, cell: Cell) => ReactNode;
  /** Before the card's text, above its link: the selection checkbox. */
  lead?: (row: R) => ReactNode;
  /** Over the card at an index: the heading of the group that begins there. */
  heading?: (index: number) => ReactNode;
  className?: string;
}

/**
 * Records on a phone (faz-18/03): a card each in place of a table row. The first column is the
 * title and the whole card opens the record; values with a meaning are badges beside it, the
 * next text is a line of its own, the rest stands under its label. Empty values are left out.
 */
export function RecordCards<R extends CardRow>({
  columns,
  rows,
  label,
  value,
  lead,
  heading,
  className,
}: RecordCardsProps<R>) {
  return (
    <ul aria-label={label} className={cn('flex flex-col divide-y divide-border', className)}>
      {rows.flatMap((r, i) => {
        const head = heading?.(i);
        const cells = columns
          .map((column, i) => ({ column, cell: r.cells[i]! }))
          .slice(1)
          .filter((x) => x.cell.text);
        const badge = (x: (typeof cells)[number]) => x.column.type === 'select' && !x.cell.widget;
        const line = cells.find(
          (x) =>
            (x.column.type === 'text' || x.column.type === 'link') && x.column.align !== 'right',
        );
        const rest = cells.filter((x) => x !== line && !badge(x));
        return [
          ...(head
            ? [
                <li
                  key={`group-${r.id}`}
                  className="-mx-3 bg-surface-2 px-3 py-2 text-sm font-semibold"
                >
                  {head}
                </li>,
              ]
            : []),
          <li key={r.id} className="relative flex gap-3 py-3">
            {lead ? <div className="relative z-10 pt-0.5">{lead(r)}</div> : null}
            <div className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm">
              <div className="flex items-start gap-2">
                <Link
                  to={r.href}
                  className="min-w-0 flex-1 font-medium break-words text-accent after:absolute after:inset-0"
                >
                  <CellText
                    cell={{ text: r.cells[0]?.text || '—', mark: r.cells[0]?.mark }}
                    start
                  />
                </Link>
                {cells.filter(badge).map((x) => (
                  <span key={x.column.field} className="shrink-0">
                    <span className="sr-only">{x.column.label}: </span>
                    <CellText cell={{ tone: 'neutral', ...x.cell }} />
                  </span>
                ))}
              </div>
              {line ? (
                <p className="line-clamp-2 break-words">
                  <span className="sr-only">{line.column.label}: </span>
                  {line.cell.text}
                </p>
              ) : null}
              {rest.length ? (
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                  {rest.map((x) => (
                    <div key={x.column.field} className="min-w-0">
                      <dt className="truncate text-xs text-muted">{x.column.label}</dt>
                      <dd className="line-clamp-2 break-words tabular-nums">
                        {value?.(r, x.column, x.cell) ?? <CellText cell={x.cell} start />}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : null}
            </div>
          </li>,
        ];
      })}
    </ul>
  );
}
