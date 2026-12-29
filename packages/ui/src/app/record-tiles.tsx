// SPDX-License-Identifier: AGPL-3.0-or-later
/** Records as cards (faz-32/02): what the view calls the most important of each, at a glance. */
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { cn } from '../cn.js';
import { Icon } from '../components/icon.js';
import type { ListViewModel } from '../model/views.js';
import { CellText } from './cell-text.js';
import { useApp } from './context.js';

type Row = ListViewModel['rows'][number];

export function RecordTiles({
  vm,
  lead,
  heading,
  className,
}: {
  vm: ListViewModel;
  /** Before the title, above the link of the card: the selection checkbox. */
  lead: (row: Row) => ReactNode;
  /** Over the card at an index: the heading of the group that begins there. */
  heading: (index: number) => ReactNode;
  className?: string | false;
}) {
  const { source } = useApp();
  const pictures = !!source.fileUrl && vm.rows.some((r) => r.card?.image);
  return (
    <ul
      aria-label={vm.title}
      data-cards
      className={cn(
        'grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-3',
        className,
      )}
    >
      {vm.rows.flatMap((r, i) => {
        const card = r.card;
        if (!card) return [];
        const head = heading(i);
        const { image, fill } = card;
        const src = image && source.fileUrl?.(image.object, image.id, image.field, image.file);
        return [
          ...(head
            ? [
                <li key={`group-${r.id}`} className="col-span-full pt-2 text-sm font-semibold">
                  {head}
                </li>,
              ]
            : []),
          <li
            key={r.id}
            className="relative flex flex-col overflow-hidden sd-card text-sm transition-shadow focus-within:ring-2 focus-within:ring-focus hover:shadow-md"
          >
            {src ? (
              <img src={src} alt="" loading="lazy" className="h-32 w-full object-cover" />
            ) : pictures ? (
              // Cards side by side keep their lines level.
              <span
                aria-hidden
                className="grid h-32 place-items-center bg-surface-2 text-muted max-sm:hidden"
              >
                <Icon name="image" className="h-6 w-6" />
              </span>
            ) : null}
            <div className="flex flex-1 flex-col gap-3 p-4">
              <div className="flex items-start gap-2">
                <div className="relative z-10 pt-0.5">{lead(r)}</div>
                <Link
                  to={r.href}
                  className="min-w-0 flex-1 font-semibold break-words outline-none after:absolute after:inset-0"
                >
                  {card.title}
                </Link>
                {card.status?.text ? (
                  <span className="shrink-0">
                    <span className="sr-only">{card.status.label}: </span>
                    <CellText cell={{ tone: 'neutral', ...card.status }} />
                  </span>
                ) : null}
              </div>
              {card.number ? (
                <p className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-2xl font-semibold tabular-nums">
                    <CellText cell={{ mark: card.number.mark, text: card.number.text }} start />
                  </span>
                  <span className="text-muted">{card.number.label}</span>
                </p>
              ) : null}
              {fill ? (
                <div className="flex flex-col gap-1">
                  <p className="flex justify-between gap-2 text-xs text-muted">
                    <span>{fill.label}</span>
                    <span className="tabular-nums">{fill.text}</span>
                  </p>
                  <span
                    role="progressbar"
                    aria-label={`${card.title}: ${fill.label}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.max(0, Math.min(fill.percent, 100))}
                    aria-valuetext={fill.text}
                    className="h-2 overflow-hidden rounded-full bg-surface-2"
                  >
                    <span
                      className="block h-full rounded-full bg-accent"
                      style={{ width: `${Math.max(0, Math.min(fill.percent, 100))}%` }}
                    />
                  </span>
                </div>
              ) : null}
              {card.show.length ? (
                <dl className="flex flex-wrap gap-x-6 gap-y-1.5">
                  {card.show.map((x) => (
                    <div key={x.field} className="max-w-full min-w-0">
                      <dt className="truncate text-xs text-muted">{x.label}</dt>
                      <dd className="line-clamp-2 break-words tabular-nums">
                        <CellText cell={x} start />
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
