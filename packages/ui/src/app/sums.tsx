// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ReactNode } from 'react';
import { cn } from '../cn.js';
import type { Column } from '../model/views.js';
import type { ListViewModel } from '../model/list-view.js';

type Cells = Record<string, string>;
type Totals = NonNullable<ListViewModel['totals']>;

/** The cells of a table row with sums under (or over) their columns, after what they are of. */
export function SumCells({
  columns,
  cells,
  lead = 0,
  scope,
  pad,
  children,
}: {
  columns: Column[];
  cells: Cells;
  /** Columns before the first one, e.g. of tick boxes. */
  lead?: number;
  scope: 'row' | 'rowgroup';
  pad: string;
  children: ReactNode;
}) {
  const at = columns.findIndex((c) => c.field in cells);
  // Nothing before the first sum: its cell says both.
  const first = at === 0 ? 1 : at < 0 ? columns.length : at;
  return (
    <>
      <th colSpan={lead + first} scope={scope} className={cn(pad, 'text-left font-semibold')}>
        {children}
        {at === 0 ? <span className="ml-2 tabular-nums">{cells[columns[0]!.field]}</span> : null}
      </th>
      {columns.slice(first).map((c) => (
        <td key={c.field} className={cn(pad, 'text-right font-semibold tabular-nums')}>
          {cells[c.field]}
        </td>
      ))}
    </>
  );
}

const words = (t: Totals): ReactNode => (
  <>
    {t.label}
    {t.problem || t.note ? (
      <span className="ml-2 font-normal whitespace-normal text-muted">{t.problem ?? t.note}</span>
    ) : null}
  </>
);

/** The foot of a list: what its numbers add up to over all records (D-305). */
export function ListFoot({
  columns,
  totals,
  lead,
  pad,
}: {
  columns: Column[];
  totals: Totals;
  lead?: number;
  pad: string;
}) {
  return (
    <tfoot>
      <tr className="border-t-2 border-border">
        <SumCells
          columns={columns}
          cells={totals.cells}
          scope="row"
          pad={pad}
          {...(lead ? { lead } : {})}
        >
          {words(totals)}
        </SumCells>
      </tr>
    </tfoot>
  );
}

/** The same under the cards of a phone. */
export function CardFoot({ columns, totals }: { columns: Column[]; totals: Totals }) {
  return (
    <div className="flex flex-col gap-1 py-3 text-sm">
      <p className="font-semibold">{words(totals)}</p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5">
        {columns
          .filter((c) => c.field in totals.cells)
          .map((c) => (
            <div key={c.field} className="min-w-0">
              <dt className="truncate text-xs text-muted">{c.label}</dt>
              <dd className="font-semibold break-words tabular-nums">{totals.cells[c.field]}</dd>
            </div>
          ))}
      </dl>
    </div>
  );
}
