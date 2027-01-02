// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  Badge,
  Button,
  cn,
  Input,
  Link,
  NativeSelect,
  Problems,
  Steps,
  useActions,
  useLook,
  useRecords,
  useSignal,
  type ComponentContext,
  type ComponentViewProps,
} from '@specdesk/ui';
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type Ref } from 'react';
import {
  fit,
  halls,
  OPEN,
  ROOM,
  sizeOf,
  summary,
  TILE,
  WORDS,
  type Fit,
  type Hall,
  type Placed,
  type Props,
} from './hall_plan.js';
import { worstFirst } from './repairs.js';

/** The size of an element, and again when it changes. */
function useSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current!;
    const read = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    const seen = new ResizeObserver(read);
    seen.observe(el);
    read();
    return () => seen.disconnect();
  }, []);
  return [ref, size] as const;
}

const over = (m: Placed) => m.state === 'hot' || m.state === 'fast';

/** Walls, floor, gate and the two aisles, drawn to scale. */
function Floor({ size, turned }: { size: { width: number; depth: number }; turned: boolean }) {
  const { width: w, depth: d } = size;
  return (
    <svg
      viewBox={turned ? `0 0 ${d} ${w}` : `0 0 ${w} ${d}`}
      className="absolute inset-0 size-full"
      aria-hidden
    >
      <defs>
        <pattern id="floor" width="1" height="1" patternUnits="userSpaceOnUse">
          <path d="M1 0H0V1" fill="none" className="stroke-line" strokeWidth="0.02" />
        </pattern>
      </defs>
      {/* The other way round is the same hall, seen from its side. */}
      <g transform={turned ? 'matrix(0 1 1 0 0 0)' : undefined}>
        <rect width={w} height={d} className="fill-surface" />
        <rect width={w} height={d} fill="url(#floor)" />
        {[1 / 3, 2 / 3].map((part) => (
          <g key={part}>
            <rect y={d * part - 0.6} width={w} height="1" className="fill-surface-2" />
            {[-0.5, 0.5].map((side) => (
              <line
                key={side}
                x2={w}
                y1={d * part + side}
                y2={d * part + side}
                className="stroke-warning"
                strokeWidth="0.06"
                strokeDasharray="0.5 0.3"
                opacity="0.6"
              />
            ))}
            {/* The gate at the end of the aisle: no wall. */}
            <rect x={w - 0.1} y={d * part - 0.9} width="0.2" height="1.8" className="fill-bg" />
          </g>
        ))}
        {[0, 1, 2].map((i) => (
          <line
            key={i}
            x1={w - 0.1}
            x2={w - 0.1}
            y1={i ? (d * i) / 3 + 0.9 : 0}
            y2={i < 2 ? (d * (i + 1)) / 3 - 0.9 : d}
            className="stroke-muted"
            strokeWidth="0.2"
          />
        ))}
        <path
          d={`M${w} 0.1H0.1V${d - 0.1}H${w}`}
          fill="none"
          className="stroke-muted"
          strokeWidth="0.2"
        />
      </g>
    </svg>
  );
}

/** A wheel that turns while the machine does. */
function Wheel({ turns }: { turns: boolean }) {
  return (
    <svg
      viewBox="-10 -10 20 20"
      className={cn('size-3.5 shrink-0', turns && 'animate-spin [animation-duration:3s]')}
      aria-hidden
    >
      <circle r="6" fill="none" stroke="currentColor" strokeWidth="3" />
      {[0, 60, 120].map((a) => (
        <path
          key={a}
          d="M0-9V-7M0 9V7"
          stroke="currentColor"
          strokeWidth="3.5"
          transform={`rotate(${a})`}
        />
      ))}
    </svg>
  );
}

function Tile({
  m,
  f,
  open,
  still,
  onOpen,
  w,
}: {
  m: Placed;
  f: Fit | undefined;
  open: boolean;
  still: boolean;
  onOpen: () => void;
  w: (typeof WORDS)['en'];
}) {
  const place =
    f && m.at
      ? {
          left: (f.turned ? m.at.y : m.at.x) * f.scale,
          top: (f.turned ? m.at.x : m.at.y) * f.scale,
          width: TILE.width * f.scale,
          height: TILE.depth * f.scale,
        }
      : undefined;
  const quiet = m.state === 'still' || m.state === 'silent';
  return (
    <button
      type="button"
      data-machine={m.id}
      aria-expanded={open}
      onClick={onOpen}
      style={place}
      className={cn(
        'flex flex-col justify-between rounded-sd border-2 px-1.5 py-1 text-left text-xs transition-colors outline-none focus-visible:ring-4 focus-visible:ring-focus',
        place ? 'absolute -translate-1/2' : 'relative min-h-16 w-full',
        over(m)
          ? 'border-danger bg-danger-soft'
          : quiet
            ? 'border-border bg-surface-2'
            : 'border-success bg-surface',
        open && 'ring-4 ring-accent',
      )}
    >
      <span className="truncate text-sm font-semibold">{m.name}</span>
      <span
        className={cn(
          'flex items-center gap-0.5',
          over(m) ? 'font-semibold text-danger' : quiet ? 'text-muted' : 'text-success',
        )}
      >
        <Wheel turns={!quiet && !still} />
        <span className="truncate">{m.says}</span>
      </span>
      <span className={cn('truncate tabular-nums', m.temperature.old && 'opacity-60')}>
        {m.temperature.text}
      </span>
      {m.faults ? (
        <span className="absolute -top-2.5 -right-2.5 grid h-5 min-w-5 place-items-center rounded-full bg-warning px-1 font-semibold text-accent-text">
          <span className="sr-only">{w.faults}: </span>
          {m.faults}
        </span>
      ) : null}
    </button>
  );
}

/** One value of the machine, with the highest it may have. */
function Value({
  now,
  most,
  part,
  bad,
}: {
  now: string;
  most: string;
  part: number;
  bad: boolean;
}) {
  return (
    <div className="flex-1">
      <p className={cn('text-xl font-semibold tabular-nums', bad && 'text-danger')}>{now}</p>
      <span className="my-1 block h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
        <span
          className={cn('block h-full rounded-full', bad ? 'bg-danger' : 'bg-accent')}
          style={{ width: `${part * 100}%` }}
        />
      </span>
      <p className="text-xs text-muted">{most}</p>
    </div>
  );
}

function NewFault({ machine, ctx }: { machine: string; ctx: ComponentContext }) {
  const w = WORDS[ctx.lang];
  const { create, mayCreate, busy, problems } = useActions('fault');
  const [title, setTitle] = useState('');
  const [weight, setWeight] = useState('runs');
  if (!mayCreate) return null;
  const weights = ctx.object?.fields.find((f) => f.name === 'weight')?.options ?? [];
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (await create({ title, machine, weight })) setTitle('');
  };
  return (
    <form
      onSubmit={(e) => void send(e)}
      className="flex flex-col gap-2 border-t border-border pt-3"
    >
      <h3 className="text-sm font-semibold">{w.report}</h3>
      <Input
        aria-label={w.what}
        placeholder={w.what}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        invalid={problems.some((p) => p.field === 'title')}
      />
      <div className="flex gap-2">
        <NativeSelect aria-label={w.bad} value={weight} onChange={(e) => setWeight(e.target.value)}>
          {weights.map((o) => (
            <option key={o.value} value={o.value}>
              {ctx.format('weight', o.value)}
            </option>
          ))}
        </NativeSelect>
        <Button type="submit" loading={busy}>
          {w.send}
        </Button>
      </div>
      <Problems of={problems} />
    </form>
  );
}

/** The machine that was chosen: what it does, its open work orders and their next step. */
function Panel({
  m,
  onClose,
  lang,
  ref,
}: {
  m: Placed;
  onClose: () => void;
  lang: ComponentContext['lang'];
  ref: Ref<HTMLHeadingElement>;
}) {
  const w = WORDS[lang];
  const { rows, loading, problems, ctx } = useRecords('fault', `machine=${m.id}&${OPEN}`);
  return (
    <section
      aria-label={m.name}
      onKeyDown={(e) => e.key === 'Escape' && !e.defaultPrevented && onClose()}
      className="flex min-h-0 flex-col gap-3 overflow-y-auto border-border bg-surface p-4 max-md:max-h-[60%] max-md:border-t md:w-88 md:shrink-0 md:border-l"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 ref={ref} tabIndex={-1} className="text-lg font-semibold outline-none">
            <Link to={m.href} className="hover:underline">
              {m.name}
            </Link>
          </h2>
          <p className={cn('text-sm', over(m) ? 'font-semibold text-danger' : 'text-muted')}>
            {m.hall} · {m.says}
          </p>
        </div>
        <Button variant="ghost" size="sm" icon="close" aria-label={w.close} onClick={onClose} />
      </div>
      <div className="flex gap-4">
        <Value
          now={m.temperature.text}
          most={`${w.most} ${m.most.temperature} °C`}
          part={m.temperature.part}
          bad={m.state === 'hot'}
        />
        <Value
          now={m.speed.text}
          most={`${w.most} ${m.most.speed} rpm`}
          part={m.speed.part}
          bad={m.state === 'fast'}
        />
      </div>
      <Problems of={problems} />
      {rows.length ? (
        <ul className="flex flex-col gap-2">
          {worstFirst(rows).map((r) => (
            <li key={r.id} className="flex flex-col gap-2 rounded-sd-sm border border-border p-3">
              <div className="flex items-start justify-between gap-2">
                <Link
                  to={ctx.href('fault', r.id)}
                  className="text-sm font-semibold hover:underline"
                >
                  {String(r['title'])}
                </Link>
                <Badge tone={ctx.tone('weight', r['weight']) ?? 'neutral'}>
                  {ctx.format('weight', r['weight'])}
                </Badge>
              </div>
              <p className="text-xs text-muted">
                {r.record_name} · {ctx.format('status', r['status'])}
              </p>
              <Steps object="fault" record={r} />
            </li>
          ))}
        </ul>
      ) : loading || problems.length ? null : (
        <p className="text-sm text-muted">{w.noFault}</p>
      )}
      <NewFault key={m.id} machine={m.id} ctx={ctx} />
    </section>
  );
}

/** The halls from above. A machine is a button; what it opens stands beside the plan. */
export default function HallPlan({ props, data, ctx }: ComponentViewProps<Props>) {
  const look = useLook();
  const now = [...useSignal('temperature'), ...useSignal('speed')];
  const { rows: faults } = useRecords('fault', OPEN);
  const [chosen, setChosen] = useState<string>();
  const [box, room] = useSize();
  const title = useRef<HTMLHeadingElement>(null);
  const size = sizeOf(props);
  const w = WORDS[ctx.lang];
  // The list of faults hears of every change at once; the count on a machine is read with the page.
  const at = (id: string) => faults.filter((r) => r['machine'] === id).length;
  const all = halls(data, now, ctx).map((h) => ({
    ...h,
    machines: h.machines.map((m) => ({ ...m, faults: at(m.id) })),
  }));
  const f = fit(room, all.length, size);
  const [across, down] = f.turned ? [size.depth, size.width] : [size.width, size.depth];
  const open = all.flatMap((h) => h.machines).find((m) => m.id === chosen);
  const openId = open?.id;
  useEffect(() => {
    if (!openId) return;
    title.current?.focus();
    // On a phone the panel covers half of the plan.
    document.querySelector(`[data-machine="${openId}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [openId]);
  const close = () => {
    setChosen(undefined);
    document.querySelector<HTMLElement>(`[data-machine="${chosen}"]`)?.focus();
  };
  const tile = (m: Placed) => (
    <Tile
      key={m.id}
      m={m}
      f={m.at ? f : undefined}
      open={m.id === openId}
      still={look.still}
      onOpen={() => (m.id === openId ? close() : setChosen(m.id))}
      w={w}
    />
  );
  const plan = (h: Hall) => {
    const apart = h.machines.filter((m) => !m.at);
    return (
      <section key={h.key} aria-label={`${w.plan}: ${h.name}`} style={{ width: across * f.scale }}>
        <h2 className="flex h-10 items-center gap-2 font-semibold">
          {h.name}
          <span className="truncate text-sm font-normal text-muted">{summary(h, ctx)}</span>
        </h2>
        <div className="relative" style={{ height: down * f.scale }}>
          <Floor size={size} turned={f.turned} />
          {h.machines.filter((m) => m.at).map(tile)}
        </div>
        {apart.length ? (
          <>
            <h3 className="mt-3 mb-1 text-sm text-muted">{w.apart}</h3>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{apart.map(tile)}</div>
          </>
        ) : null}
      </section>
    );
  };
  return (
    <div className="flex h-full max-md:flex-col">
      <div ref={box} className="min-h-0 min-w-0 flex-1 overflow-auto">
        <div
          className="flex flex-wrap content-start justify-center"
          style={{ gap: ROOM.gap, padding: `0 ${ROOM.gap}px ${ROOM.gap}px` }}
        >
          {all.length ? all.map(plan) : <p className="py-6 text-muted">{w.none}</p>}
        </div>
      </div>
      {open ? <Panel m={open} onClose={close} lang={ctx.lang} ref={title} /> : null}
    </div>
  );
}
