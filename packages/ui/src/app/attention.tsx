// SPDX-License-Identifier: AGPL-3.0-or-later
/** What needs somebody, and why (faz-32/03, D-317). */
import { MARK_SIGNS } from '@specdesk/spec/browser';
import { Link } from 'react-router';
import { Badge } from '../components/feedback.js';
import { t } from '../i18n.js';
import { t as more } from '../i18n-more.js';
import { countText } from '../model/attention.js';
import type { AttentionModel } from '../model/dashboard-models.js';
import { useApp } from './context.js';

export function Attention({ block: b }: { block: AttentionModel }) {
  const { lang } = useApp();
  if (!b.rows.length) return <p className="text-sm text-muted">{more('attention.none', lang)}</p>;
  return (
    <>
      <ul className="flex flex-col divide-y divide-border text-sm">
        {b.rows.map((r) => (
          <li
            key={r.key}
            className="relative flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 touch:min-h-11"
          >
            <Link
              to={r.href}
              className="min-w-0 font-medium break-words after:absolute after:inset-0 hover:text-accent hover:underline"
            >
              {r.title}
            </Link>
            <Badge tone={r.tone}>
              <span aria-hidden>{MARK_SIGNS[r.tone]}&nbsp;</span>
              <span className="sr-only">{t(`mark.${r.tone}`, lang)}: </span>
              {r.why}
            </Badge>
            {r.details.length ? (
              <span className="flex min-w-0 flex-wrap gap-x-3 text-muted sm:ml-auto">
                {r.details.map((d, i) => (
                  <span key={i} className="break-words tabular-nums">
                    {d.label ? <span className="sr-only">{d.label}: </span> : null}
                    {d.text}
                  </span>
                ))}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {b.total > b.rows.length || b.parts.length > 1 ? (
        <ul
          aria-label={more('attention.all', lang)}
          className="flex flex-wrap gap-x-4 gap-y-1 text-xs"
        >
          {b.parts.map((p, i) => (
            <li key={i}>
              <Link to={p.href} className="sd-tap text-muted hover:text-text hover:underline">
                {p.why} <span className="font-semibold tabular-nums">{countText(p)}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
