// SPDX-License-Identifier: AGPL-3.0-or-later
/** The steps of a workflow, each as wide as it is large (faz-32/06b, D-321); all of it is text too. */
import { Link } from 'react-router';
import type { Lang } from '../i18n.js';
import { t } from '../i18n-more.js';
import type { ReactNode } from 'react';
import type { ChartModel } from '../model/dashboard-models.js';
import { ONE_SERIES } from './charts.js';

export function Funnel({ c, id, lang }: { c: ChartModel; id: string; lang: Lang }) {
  const max = Math.max(...c.points.map((p) => p.value)) || 1;
  return (
    <figure aria-labelledby={id}>
      <ol
        className="grid items-center gap-x-3 py-2 text-xs"
        style={{ gridTemplateColumns: 'fit-content(35%) minmax(3rem, 1fr) auto' }}
      >
        {c.points.map((p) => (
          <li key={p.key} className="col-span-3 grid grid-cols-subgrid items-center">
            {p.share ? (
              <span className="col-start-2 py-0.5 text-center text-muted tabular-nums">
                {`↓ ${p.share.text}`}
              </span>
            ) : null}
            <span className="col-start-1 [overflow-wrap:anywhere]">
              {p.href ? (
                <Link to={p.href} className="sd-tap hover:underline">
                  {p.label}
                </Link>
              ) : (
                p.label
              )}
            </span>
            <Bar to={p.href}>
              <rect
                x={`${50 - (50 * p.value) / max}%`}
                width={`${(100 * p.value) / max}%`}
                height="100%"
                rx="4"
                fill={ONE_SERIES}
              />
            </Bar>
            <span className="text-right font-medium tabular-nums">{p.text}</span>
            {p.stayed && (p.stayed.open.value || p.stayed.ended.value) ? (
              <span className="col-start-2 flex flex-wrap justify-center gap-x-3 pt-0.5 text-muted tabular-nums">
                {(['open', 'ended'] as const).map((k) =>
                  p.stayed![k].value ? (
                    <Link key={k} to={p.stayed![k].href} className="sd-tap hover:underline">
                      {t(`funnel.${k}`, lang, { n: p.stayed![k].text })}
                    </Link>
                  ) : null,
                )}
              </span>
            ) : null}
          </li>
        ))}
      </ol>
      <figcaption id={id} className="sr-only">
        {c.label}
      </figcaption>
      <p className="mt-1 text-xs text-muted">{t('funnel.note', lang)}</p>
    </figure>
  );
}

/** The bar leads where its name does; the name is the way for the keyboard and for readers. */
function Bar({ to, children }: { to: string | undefined; children: ReactNode }) {
  const bar = (
    <svg className="h-7 w-full" aria-hidden="true">
      {children}
    </svg>
  );
  return to ? (
    <Link to={to} tabIndex={-1} aria-hidden="true" className="transition-opacity hover:opacity-80">
      {bar}
    </Link>
  ) : (
    bar
  );
}
