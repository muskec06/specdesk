// SPDX-License-Identifier: AGPL-3.0-or-later
/** How many records are where (faz-32/01): a bar of its parts, their names and numbers below. */
import { Link, useNavigate } from 'react-router';
import { cn } from '../cn.js';
import { t } from '../i18n-more.js';
import type { StripModel, StripPart } from '../model/status.js';
import { partColors, seriesColor } from './colors.js';
import { useApp } from './context.js';

const colorOf = (p: StripPart) => (p.tone ? partColors([p])[0] : seriesColor(p.color));

export function StatusStrip({ strip }: { strip: StripModel }) {
  const { lang } = useApp();
  const navigate = useNavigate();
  const some = strip.parts.some((p) => p.chosen);
  const pale = (p: StripPart) => some && !p.chosen;
  const says = (p: StripPart) => `${p.label}: ${p.count} (${p.percent}%)`;
  return (
    <div className="flex flex-col gap-1.5" data-strip={strip.field}>
      {/* For the pointer; the names below are the links. */}
      <div aria-hidden className="flex h-2.5 gap-0.5 overflow-hidden rounded-full">
        {strip.parts.map((p) =>
          p.count ? (
            <span
              key={p.value ?? ''}
              title={says(p)}
              className={cn('min-w-1 cursor-pointer', pale(p) && 'opacity-30')}
              style={{ flex: `${p.count} 0 0`, background: colorOf(p) }}
              onClick={() => void navigate(p.href)}
            />
          ) : null,
        )}
      </div>
      <ul aria-label={strip.label} className="-mx-1.5 flex flex-wrap gap-x-1 text-sm">
        {strip.parts.map((p) => (
          <li key={p.value ?? ''} className="flex">
            <Link
              to={p.href}
              title={p.chosen ? t('list.stripAll', lang) : says(p)}
              aria-current={p.chosen ? 'true' : undefined}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-sd-sm px-1.5 py-0.5 hover:bg-surface-2 touch:min-h-11',
                p.chosen && 'bg-accent-soft',
              )}
            >
              <span
                aria-hidden
                className={cn('h-2 w-2 shrink-0 rounded-full', pale(p) && 'opacity-30')}
                style={{ background: colorOf(p) }}
              />
              <span className={p.chosen ? 'text-text' : 'text-muted'}>{p.label}</span>{' '}
              <span className="font-medium tabular-nums">{p.count}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
