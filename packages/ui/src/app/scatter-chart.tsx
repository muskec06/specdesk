// SPDX-License-Identifier: AGPL-3.0-or-later
/** Two numbers of each record, a dot that leads to it (faz-32/06b, D-321). */
import { useState, type PointerEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { t, type Lang } from '../i18n.js';
import type { ChartModel } from '../model/dashboard-models.js';
import { ONE_SERIES, useWidth } from './charts.js';

const H = 260;
const TOP = 22;
const BOTTOM = 40;
/** How near the pointer has to be to a dot, in pixels. */
const NEAR = 24;

export function Scatter({ c, id, lang }: { c: ChartModel; id: string; lang: Lang }) {
  const [ref, w] = useWidth();
  const [at, setAt] = useState<number>();
  const go = useNavigate();
  const s = c.scatter!;
  const left = Math.max(...s.y.ticks.map((k) => k.text.length)) * 6 + 10;
  // Half of the last name along the side stands beyond its place.
  const right = Math.max(12, s.x.ticks.at(-1)!.text.length * 3 + 2);
  const base = H - BOTTOM;
  const x = (v: number) => left + ((w - left - right) * (v - s.x.from)) / (s.x.to - s.x.from);
  const y = (v: number) => base - ((base - TOP) * (v - s.y.from)) / (s.y.to - s.y.from);
  const wide = Math.max(...s.x.ticks.map((k) => k.text.length)) * 6 + 8;
  const every = Math.ceil(wide / ((w - left - right) / (s.x.ticks.length - 1)));
  /** The nearest dot: they are small and may lie on each other. */
  const nearest = (e: PointerEvent<SVGSVGElement>): number | undefined => {
    const box = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - box.left) * w) / (box.width || w);
    const py = e.clientY - box.top;
    let best: number | undefined;
    let min = NEAR;
    c.points.forEach((p, i) => {
      const d = Math.hypot(x(p.x!.value) - px, y(p.value) - py);
      if (d < min) [min, best] = [d, i];
    });
    return best;
  };
  const seen = at === undefined ? undefined : c.points[at];
  return (
    <figure aria-labelledby={id}>
      <div
        ref={ref}
        className="relative"
        onPointerLeave={(e) => {
          // A lifted finger leaves too; what it touched stays named.
          if (e.pointerType !== 'touch') setAt(undefined);
        }}
      >
        <svg
          viewBox={`0 0 ${w} ${H}`}
          width={w}
          height={H}
          className="block w-full shrink-0"
          style={{ cursor: seen ? 'pointer' : undefined }}
          role="img"
          aria-label={`${c.label}: ${s.x.label} ${s.x.ticks[0]!.text}–${s.x.ticks.at(-1)!.text}, ${s.y.label} ${s.y.ticks[0]!.text}–${s.y.ticks.at(-1)!.text}`}
          onPointerMove={(e) => {
            if (e.pointerType !== 'touch') setAt(nearest(e));
          }}
          onPointerUp={(e) => {
            const hit = nearest(e);
            // A finger covers the dot: the first touch says which it is, the second opens it.
            if (hit !== undefined && (e.pointerType !== 'touch' || hit === at))
              void go(c.points[hit]!.href!);
            else setAt(hit);
          }}
        >
          {s.y.ticks.map((k) => (
            <g key={k.value}>
              <line
                x1={left}
                x2={w - right}
                y1={y(k.value)}
                y2={y(k.value)}
                className="stroke-border"
              />
              <text
                x={left - 6}
                y={y(k.value)}
                textAnchor="end"
                dominantBaseline="central"
                className="fill-muted text-[10px] tabular-nums"
              >
                {k.text}
              </text>
            </g>
          ))}
          {s.x.ticks.map((k, i) =>
            i % every ? null : (
              <text
                key={k.value}
                x={x(k.value)}
                y={base + 14}
                textAnchor="middle"
                className="fill-muted text-[10px] tabular-nums"
              >
                {k.text}
              </text>
            ),
          )}
          <text x={0} y={10} className="fill-text text-[10px] font-medium">
            {`↑ ${s.y.label}`}
          </text>
          <text x={w} y={H - 6} textAnchor="end" className="fill-text text-[10px] font-medium">
            {`${s.x.label} →`}
          </text>
          {c.points.map((p) => (
            <circle
              key={p.key}
              cx={x(p.x!.value)}
              cy={y(p.value)}
              r={4}
              fill={ONE_SERIES}
              fillOpacity={0.75}
              className="stroke-surface"
              strokeWidth={1}
            />
          ))}
          {seen ? (
            <circle
              cx={x(seen.x!.value)}
              cy={y(seen.value)}
              r={6}
              fill={ONE_SERIES}
              className="stroke-text"
              strokeWidth={2}
            />
          ) : null}
        </svg>
        {seen ? (
          <div
            aria-hidden="true"
            className="sd-fade-in pointer-events-none absolute z-10 max-w-60 rounded-sd-sm bg-text px-2 py-1 text-xs text-bg tabular-nums shadow-lg"
            style={{
              top: y(seen.value) + (y(seen.value) < H / 2 ? 12 : -12),
              ...(x(seen.x!.value) > w / 2
                ? { right: w - x(seen.x!.value) }
                : { left: x(seen.x!.value) }),
              transform: y(seen.value) < H / 2 ? undefined : 'translateY(-100%)',
            }}
          >
            <p className="truncate font-semibold">{seen.label}</p>
            <p>{`${s.x.label}: ${seen.x!.text}`}</p>
            <p>{`${s.y.label}: ${seen.text}`}</p>
          </div>
        ) : null}
      </div>
      <figcaption id={id} className="sr-only">
        {c.label}
      </figcaption>
      {s.more ? <p className="mt-1 text-xs text-muted">{s.more}</p> : null}
      <Records c={c} lang={lang} />
    </figure>
  );
}

/** The same as a table, made when it is opened: it can be a thousand rows. */
function Records({ c, lang }: { c: ChartModel; lang: Lang }) {
  const [open, setOpen] = useState(false);
  const s = c.scatter!;
  return (
    <details className="mt-1 text-xs" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer text-muted touch:py-3.5">{t('chart.table', lang)}</summary>
      {open ? (
        <div
          className="mt-1 max-h-80 overflow-auto"
          role="region"
          aria-label={`${c.label}: ${t('chart.table', lang)}`}
          tabIndex={0}
        >
          <table className="w-full">
            <thead>
              <tr className="text-left text-muted">
                <th className="font-medium">{c.groupLabel}</th>
                <th className="pl-3 text-right font-medium">{s.x.label}</th>
                <th className="pl-3 text-right font-medium">{s.y.label}</th>
              </tr>
            </thead>
            <tbody>
              {c.points.map((p) => (
                <tr key={p.key}>
                  <td>
                    <Link to={p.href!} className="sd-tap hover:underline">
                      {p.label}
                    </Link>
                  </td>
                  <td className="pl-3 text-right tabular-nums">{p.x!.text}</td>
                  <td className="pl-3 text-right tabular-nums">{p.text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </details>
  );
}
