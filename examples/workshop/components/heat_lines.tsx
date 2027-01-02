// SPDX-License-Identifier: AGPL-3.0-or-later
import { cn, Link, useLook, useSignal, type ComponentViewProps, type Look } from '@specdesk/ui';
import { useEffect, useRef, useState } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { lines, WORDS, type Line, type Props } from './heat_lines.js';

/** Seconds and degrees, one list each, as uPlot takes them. */
type Past = [number[], number[]];
const NONE: Past = [[], []];

/** The line of one machine and the highest temperature it may have. */
function Plot({ past, most, hot, look }: { past: Past; most: number; hot: boolean; look: Look }) {
  const box = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot>(undefined);
  const color = hot ? look.colors.danger : look.colors.accent;
  const soft = hot ? look.colors.dangerSoft : look.colors.accentSoft;
  const { danger } = look.colors;
  useEffect(() => {
    const el = box.current!;
    const size = () => ({ width: el.clientWidth, height: el.clientHeight });
    const made = new uPlot(
      {
        ...size(),
        cursor: { show: false },
        legend: { show: false },
        padding: [4, 0, 4, 0],
        axes: [{ show: false }, { show: false }],
        scales: { y: { range: [0, most * 1.15] } },
        series: [{}, { stroke: color, fill: soft, width: 2, points: { show: false } }],
        hooks: {
          draw: [
            (u) => {
              const y = u.valToPos(most, 'y', true);
              u.ctx.save();
              u.ctx.strokeStyle = danger;
              u.ctx.setLineDash([6, 6]);
              u.ctx.beginPath();
              u.ctx.moveTo(u.bbox.left, y);
              u.ctx.lineTo(u.bbox.left + u.bbox.width, y);
              u.ctx.stroke();
              u.ctx.restore();
            },
          ],
        },
      },
      [[], []],
      el,
    );
    plot.current = made;
    const seen = new ResizeObserver(() => made.setSize(size()));
    seen.observe(el);
    return () => {
      seen.disconnect();
      made.destroy();
    };
  }, [most, color, soft, danger]);
  // Also for a plot that was made anew in other colors.
  useEffect(() => plot.current?.setData(past), [past, most, color, soft, danger]);
  return <div ref={box} className="min-h-12 flex-1 overflow-hidden" aria-hidden />;
}

/** One tile for each machine, as many as fit, read from across the hall. */
export default function HeatLines({ props, data, ctx }: ComponentViewProps<Props>) {
  const look = useLook();
  const now = useSignal('temperature');
  const [pasts, setPasts] = useState<ReadonlyMap<string, Past>>(new Map());
  const all = lines(data, now, ctx);
  const w = WORDS[ctx.lang];

  useEffect(() => {
    const at = Date.now() / 1000;
    const from = at - (props.minutes ?? 10) * 60;
    setPasts((before) => {
      const next = new Map(before);
      for (const v of now) {
        if (v.stale || v.value === null) continue;
        const [times, values] = before.get(v.key) ?? NONE;
        const old = times.findIndex((t) => t >= from);
        const keep = <T,>(list: T[]) => (old < 0 ? [] : list.slice(old));
        next.set(v.key, [
          [...keep(times), at],
          [...keep(values), Number(v.value)],
        ]);
      }
      return next;
    });
  }, [now, props.minutes]);

  if (!all.length) return <p className="p-6 text-muted">{w.none}</p>;
  return (
    <ul className="grid h-full auto-rows-[minmax(9rem,1fr)] gap-3 overflow-auto p-3 max-sm:pb-16 sm:grid-cols-2 lg:grid-cols-4">
      {all.map((l) => (
        <Tile key={l.id} l={l} past={pasts.get(l.id) ?? NONE} look={look} w={w} />
      ))}
    </ul>
  );
}

function Tile({ l, past, look, w }: { l: Line; past: Past; look: Look; w: (typeof WORDS)['en'] }) {
  const hot = l.state === 'hot';
  return (
    <li
      className={cn(
        'relative flex min-h-0 flex-col gap-1 rounded-sd border bg-surface p-3 focus-within:ring-2 focus-within:ring-focus',
        hot ? 'border-danger' : 'border-border',
      )}
    >
      <p className="flex items-baseline justify-between gap-2">
        <Link
          to={l.href}
          className="truncate font-semibold outline-none after:absolute after:inset-0"
        >
          {l.name}
        </Link>
        <span className="text-xs text-muted">{l.hall}</span>
      </p>
      <p className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span className={cn('text-3xl font-semibold tabular-nums', hot && 'text-danger')}>
          {l.text}
        </span>
        <span className={cn('text-xs', hot ? 'font-semibold text-danger' : 'text-muted')}>
          {hot ? '!! ' : ''}
          {w[l.state]}, {w.most} {l.most} °C
        </span>
      </p>
      <span className="sr-only">{w.line}</span>
      <Plot past={past} most={l.most} hot={hot} look={look} />
    </li>
  );
}
