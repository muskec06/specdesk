// SPDX-License-Identifier: AGPL-3.0-or-later
/** Was the history changed in the database? On the organisation screen (faz-35/07). */
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { historyCheckView } from '../model/history-check.js';
import { useApp } from './context.js';

export function HistoryCheck() {
  const { source, model, lang } = useApp();
  const q = useQuery({
    queryKey: ['history-check', lang],
    queryFn: async () => historyCheckView(source, model, await source.historyCheck!(), lang),
    retry: false,
  });
  // An older server has no such address.
  if (!q.data) return null;
  const { title, text, bad, rows, more } = q.data;
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p
        {...(bad ? { role: 'alert' } : {})}
        className={
          bad ? 'rounded-sd-sm border border-danger p-2 text-sm text-danger' : 'text-sm text-muted'
        }
      >
        {text}
      </p>
      {rows.length ? (
        <ul className="flex flex-col gap-1 text-sm">
          {rows.map((r, i) => (
            <li key={i} className="break-words">
              {r.href ? (
                <Link to={r.href} className="font-medium">
                  {r.name}
                </Link>
              ) : (
                <span className="font-medium">{r.name}</span>
              )}
              <span className="text-muted"> · {r.what}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {more ? <p className="text-sm text-muted">{more}</p> : null}
    </section>
  );
}
