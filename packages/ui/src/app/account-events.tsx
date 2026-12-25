// SPDX-License-Identifier: AGPL-3.0-or-later
import type { EventRow } from '../model/account.js';

/** Sign-ins and changes of an account, newest first. */
export function EventList({ rows }: { rows: EventRow[] }) {
  return (
    <ol className="flex flex-col gap-2 text-sm">
      {rows.map((e, i) => (
        <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-3">
          <span className={e.bad ? 'text-danger' : undefined}>{e.what}</span>
          <span className="text-xs text-muted">{e.at}</span>
        </li>
      ))}
    </ol>
  );
}
