// SPDX-License-Identifier: AGPL-3.0-or-later
/** Bars and areas made of parts (faz-31/06a, D-307); a page with such a chart loads this file. */
import { useState } from 'react';
import { cn } from '../cn.js';
import { t, type Lang } from '../i18n.js';
import type { ChartModel, StackPart } from '../model/dashboard.js';
import {
  FOCUS,
  H,
  PAD,
  PALE,
  fit,
  partColors,
  roundTop,
  seriesColor,
  useParts,
  useWidth,
} from './charts.js';

/** Colors by meaning when every named part has one, else by the place of the value. */
export function stackColors(parts: readonly StackPart[]): string[] {
  const named = parts.filter((p) => !p.plain);
  const tones = named.every((p) => p.tone) ? partColors(named) : undefined;
  return parts.map((p) =>
    p.plain
      ? `color-mix(in oklab, var(--sd-muted) ${p.plain === 'rest' ? 45 : 75}%, var(--sd-surface))`
      : (tones?.[named.indexOf(p)] ?? seriesColor(p.color ?? 0)),
  );
}

const Swatch = ({ color }: { color: string | undefined }) => (
  <span className="h-2.5 w-2.5 shrink-0 rounded-[2px]" style={{ background: color }} />
);

export function StackChart({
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
  const [ref, w] = useWidth();
  const [at, setAt] = useState<number>();
  const marks = useParts(c, onPick);
  const parts = c.stack!.parts;
  const colors = stackColors(parts);
  const n = c.points.length;
  // What is below zero has no place in a stack; the table has it.
  const tall = (i: number, k: number) => Math.max(0, c.points[i]!.parts?.[k]?.value ?? 0);
  const upTo = (i: number, k: number) => {
    let sum = 0;
    for (let j = 0; j <= k; j++) sum += tall(i, j);
    return sum;
  };
  const last = parts.length - 1;
  const heights = c.points.map((_, i) => upTo(i, last));
  const max = Math.max(...heights, 0) || 1;
  const base = H - PAD.bottom;
  const y = (v: number) => base - ((base - PAD.top) * v) / max;
  // An area needs two points; one alone is a bar.
  const area = c.chart === 'line' && n > 1;
  const slot = area ? (w - PAD.left - PAD.right - 24) / (n - 1) : (w - PAD.left - PAD.right) / n;
  const x = (i: number) => (area ? PAD.left + 12 + i * slot : PAD.left + (i + 0.5) * slot);
  const bw = Math.max(4, Math.min(72, slot > 40 ? slot * 0.6 : slot - 2));
  const chars = Math.floor(slot / 6);
  const every = chars >= 4 ? 1 : Math.ceil(24 / slot);
  const roomy = Math.max(...c.points.map((p) => p.text.length)) <= chars;
  const top = heights.indexOf(Math.max(...heights));
  const anchor = (i: number) =>
    area && i === 0 ? 'start' : area && i === n - 1 ? 'end' : 'middle';
  const seen = at === undefined ? undefined : c.points[at];
  return (
    <figure aria-labelledby={id}>
      <div ref={ref} className="relative" onPointerLeave={() => setAt(undefined)}>
        <svg
          viewBox={`0 0 ${w} ${H}`}
          width={w}
          height={H}
          className="block w-full shrink-0"
          role={onPick ? 'group' : 'img'}
          aria-label={
            onPick
              ? c.label
              : `${c.label}: ${c.points.map((p) => `${p.label} ${p.text} (${p.detail})`).join('; ')}`
          }
        >
          {area
            ? parts.map((p, k) => (
                <polygon
                  key={p.id}
                  points={[
                    ...c.points.map((_, i) => `${x(i)},${y(upTo(i, k))}`),
                    ...c.points.map((_, i) => `${x(n - 1 - i)},${y(upTo(n - 1 - i, k - 1))}`),
                  ].join(' ')}
                  fill={colors[k]}
                  opacity={c.picked === undefined ? 1 : PALE}
                  className="stroke-surface"
                  strokeWidth={1.5}
                  strokeLinejoin="round"
                  pointerEvents="none"
                />
              ))
            : null}
          <line x1={PAD.left} x2={w - PAD.right} y1={base} y2={base} className="stroke-border" />
          {c.points.map((p, i) => {
            const topmost = parts.findLastIndex((_, k) => tall(i, k) > 0);
            const chosen = area && c.picked === p.key;
            return (
              <g key={p.key ?? ''}>
                {/* Hit target: the whole column. */}
                <rect
                  x={x(i) - slot / 2}
                  y={PAD.top}
                  width={slot}
                  height={base - PAD.top}
                  fill="transparent"
                  className={FOCUS}
                  {...marks.button(i)}
                  onPointerEnter={() => setAt(i)}
                />
                {area
                  ? null
                  : parts.map((part, k) => {
                      const from = y(upTo(i, k - 1));
                      // The parts stand 1.5 px apart; the lowest stands on the line.
                      const h = from - y(upTo(i, k)) - (k < topmost ? 1.5 : 0);
                      if (tall(i, k) === 0 || h <= 0) return null;
                      return (
                        <path
                          key={part.id}
                          d={
                            k === topmost
                              ? roundTop(x(i) - bw / 2, from - h, bw, h)
                              : `M${x(i) - bw / 2},${from}v${-h}h${bw}v${h}Z`
                          }
                          fill={colors[k]}
                          opacity={marks.pale(p) ? PALE : 1}
                          pointerEvents="none"
                        />
                      );
                    })}
                {area && (at === i || chosen) ? (
                  <line
                    x1={x(i)}
                    x2={x(i)}
                    y1={chosen ? y(heights[i]!) : PAD.top}
                    y2={base}
                    className={chosen ? 'stroke-text' : 'stroke-muted'}
                    strokeWidth={chosen ? 2 : 1}
                    strokeDasharray={chosen ? undefined : '3 3'}
                    pointerEvents="none"
                  />
                ) : null}
                {slot >= 28 && heights[i]! > 0 && (roomy || i === top) ? (
                  <text
                    x={x(i)}
                    y={y(heights[i]!) - 4}
                    textAnchor={anchor(i)}
                    // An area that falls runs behind its last number.
                    className="fill-text stroke-surface text-[10px] tabular-nums"
                    strokeWidth={area ? 3 : 0}
                    paintOrder="stroke"
                    pointerEvents="none"
                  >
                    {p.text}
                  </text>
                ) : null}
                {i % every === 0 ? (
                  <text
                    x={x(i)}
                    y={H - 10}
                    textAnchor={anchor(i)}
                    className="fill-muted text-[10px]"
                    pointerEvents="none"
                  >
                    {fit(p.axis ?? p.label, Math.max(4, chars * every))}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
        {seen && at !== undefined ? (
          // Beside its column, so that it hides neither the column nor the pointer.
          <div
            aria-hidden="true"
            className="sd-fade-in pointer-events-none absolute top-0 z-10 rounded-sd-sm border border-border bg-surface px-2 py-1.5 text-xs whitespace-nowrap shadow-lg"
            style={x(at) > w / 2 ? { right: w - x(at) + bw / 2 + 6 } : { left: x(at) + bw / 2 + 6 }}
          >
            <p className="flex justify-between gap-4 font-semibold">
              {seen.label}
              <span className="tabular-nums">{seen.text}</span>
            </p>
            {/* From the top down, as the column stands. */}
            {parts
              .flatMap((p, k) =>
                seen.parts?.[k]
                  ? [
                      <p key={p.id} className="flex items-center gap-1.5">
                        <Swatch color={colors[k]} />
                        <span className="max-w-40 flex-1 truncate">{p.label}</span>
                        <span className="pl-3 tabular-nums">{seen.parts[k].text}</span>
                      </p>,
                    ]
                  : [],
              )
              .reverse()}
          </div>
        ) : null}
      </div>
      <figcaption id={id} className="sr-only">
        {c.label}
      </figcaption>
      <ul aria-label={c.stack!.label} className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {parts.map((p, k) => (
          <li key={p.id} className="flex items-center gap-1.5">
            <Swatch color={colors[k]} />
            {p.label}
          </li>
        ))}
      </ul>
      <details className="mt-1 text-xs">
        <summary className="cursor-pointer text-muted touch:py-3.5">
          {t('chart.table', lang)}
        </summary>
        <div
          className="mt-1 overflow-x-auto"
          role="region"
          aria-label={`${c.label}: ${t('chart.table', lang)}`}
          tabIndex={0}
        >
          <table className="w-full whitespace-nowrap">
            <thead>
              <tr className="text-left text-muted">
                <th className="font-medium">{c.groupLabel}</th>
                <th className="pl-3 text-right font-medium">{c.measureLabel}</th>
                {parts.map((p) => (
                  <th key={p.id} className="pl-3 text-right font-medium">
                    {p.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {c.points.map((p) => (
                <tr key={p.key ?? ''}>
                  <td>
                    {onPick ? (
                      <button
                        type="button"
                        data-row-part=""
                        aria-pressed={c.picked === p.key}
                        onClick={() => onPick(p.key)}
                        className={cn(
                          'w-full text-left hover:underline touch:min-h-11',
                          c.picked === p.key && 'font-semibold',
                        )}
                      >
                        {p.label}
                      </button>
                    ) : (
                      p.label
                    )}
                  </td>
                  <td className="pl-3 text-right font-medium tabular-nums">{p.text}</td>
                  {parts.map((part, k) => (
                    <td key={part.id} className="pl-3 text-right tabular-nums">
                      {p.parts?.[k]?.text ?? '—'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
