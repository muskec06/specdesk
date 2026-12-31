// SPDX-License-Identifier: AGPL-3.0-or-later
/** Lying bars (faz-31/06c, D-309): long names in full, the largest first. */
import { useState } from 'react';
import { cn } from '../cn.js';
import type { Lang } from '../i18n.js';
import type { ChartModel, ChartPoint } from '../model/dashboard-models.js';
import { DataTable, barLook, idOf, isPicked, useParts } from './charts.js';
import { Key, PartsTable, Says, stackColors } from './stack-chart.js';

const ROW = 'col-span-3 grid grid-cols-subgrid items-center';

export function LyingBars({
  c,
  id,
  lang,
  onPick,
}: {
  c: ChartModel;
  /** Of the figure's caption. */
  id: string;
  lang: Lang;
  onPick?: ((key: string | null) => void) | undefined;
}) {
  const marks = useParts(c, onPick);
  const [tip, setTip] = useState<{ p: ChartPoint; top: number }>();
  const parts = c.stack?.parts;
  const beside = c.stack?.beside;
  const colors = parts ? stackColors(parts) : [];
  // What is below zero has no bar; its number says it.
  const of = (p: ChartPoint, k: number) => Math.max(0, p.parts?.[k]?.value ?? 0);
  const long = (p: ChartPoint) =>
    !parts
      ? Math.max(0, p.value)
      : beside
        ? Math.max(...parts.map((_, k) => of(p, k)))
        : parts.reduce((n, _, k) => n + of(p, k), 0);
  // The others together are no bar among these: they would make all of them short.
  const max = Math.max(...c.points.filter((p) => !p.rest).map(long), 0) || 1;
  const share = (v: number) => `${(100 * v) / max}%`;

  const bar = (p: ChartPoint) => {
    if (p.rest) return null;
    if (!parts)
      return (
        <span
          className="block h-4 rounded-r-[4px]"
          style={{ width: share(long(p)), background: barLook(p, false).background }}
        />
      );
    if (beside)
      return (
        <span className="flex flex-col gap-0.5">
          {parts.map((part, k) =>
            of(p, k) ? (
              <span key={part.id} className="flex items-center gap-1 text-[10px] leading-none">
                <span
                  className="h-2.5 rounded-r-[3px]"
                  style={{
                    // Room for the number after it.
                    width: `calc(${of(p, k) / max} * (100% - 4.5rem))`,
                    background: colors[k],
                  }}
                />
                <span className="tabular-nums">{p.parts![k]!.text}</span>
              </span>
            ) : null,
          )}
        </span>
      );
    return (
      <span
        className="flex h-4 gap-[1.5px] overflow-hidden rounded-r-[4px]"
        style={{ width: share(long(p)) }}
      >
        {parts.map((part, k) =>
          of(p, k) ? (
            <span key={part.id} style={{ flex: `${of(p, k)} 0 0`, background: colors[k] }} />
          ) : null,
        )}
      </span>
    );
  };

  return (
    <figure aria-labelledby={id}>
      <div className="relative" onPointerLeave={() => setTip(undefined)}>
        <ul
          className="grid gap-x-3 gap-y-1 py-2 text-xs"
          style={{ gridTemplateColumns: 'fit-content(45%) minmax(3rem, 1fr) auto' }}
        >
          {c.points.map((p, i) => {
            const cells = (
              <>
                <span className={cn('[overflow-wrap:anywhere]', p.rest && 'text-muted')}>
                  {p.label}
                </span>
                <span style={{ opacity: barLook(p, marks.pale(p)).opacity }}>{bar(p)}</span>
                <span
                  className={cn('text-right tabular-nums', p.rest ? 'text-muted' : 'font-medium')}
                >
                  {p.text}
                </span>
              </>
            );
            return (
              <li
                key={idOf(p)}
                className={ROW}
                onPointerEnter={(e) =>
                  setTip({ p, top: e.currentTarget.offsetTop + e.currentTarget.offsetHeight })
                }
              >
                {onPick && !p.rest ? (
                  <button
                    type="button"
                    {...marks.button(i)}
                    className={cn(
                      ROW,
                      '-mx-1.5 rounded-sd-sm px-1.5 py-0.5 text-left hover:bg-surface-2 touch:min-h-11',
                      isPicked(c, p) && 'bg-accent-soft',
                    )}
                  >
                    {cells}
                  </button>
                ) : (
                  <div className={cn(ROW, 'py-0.5')}>{cells}</div>
                )}
              </li>
            );
          })}
        </ul>
        {tip && parts && !beside ? (
          <div
            aria-hidden="true"
            className="sd-fade-in pointer-events-none absolute right-0 z-10 rounded-sd-sm border border-border bg-surface px-2 py-1.5 text-xs whitespace-nowrap shadow-lg"
            style={{ top: tip.top + 4 }}
          >
            <Says c={c} p={tip.p} colors={colors} down />
          </div>
        ) : null}
      </div>
      <figcaption id={id} className="sr-only">
        {c.label}
      </figcaption>
      {parts ? <Key c={c} colors={colors} /> : null}
      {parts ? (
        <PartsTable c={c} lang={lang} onPick={onPick} />
      ) : (
        <DataTable c={c} lang={lang} onPick={onPick} />
      )}
    </figure>
  );
}
