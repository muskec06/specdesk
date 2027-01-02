// SPDX-License-Identifier: AGPL-3.0-or-later
import { Badge, Link, Problems, Steps, useRecords, type ComponentViewProps } from '@specdesk/ui';
import { NONE, query, worstFirst, type Props } from './repairs.js';

/** A card for each fault; who may not run its steps sees the card without buttons. */
export default function Repairs({ props }: ComponentViewProps<Props>) {
  const { rows, loading, problems, ctx } = useRecords('fault', query(props));
  if (problems.length) return <Problems of={problems} />;
  if (!rows.length) return loading ? null : <p className="text-sm text-muted">{NONE[ctx.lang]}</p>;
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {worstFirst(rows).map((r) => (
        <li key={r.id} className="flex flex-col gap-2 rounded-sd-sm border border-border p-3">
          <div className="flex items-start justify-between gap-2">
            <Link to={ctx.href('fault', r.id)} className="text-sm font-semibold hover:underline">
              {String(r['title'])}
            </Link>
            <Badge tone={ctx.tone('weight', r['weight']) ?? 'neutral'}>
              {ctx.format('weight', r['weight'])}
            </Badge>
          </div>
          <p className="flex-1 text-xs text-muted">
            {ctx.format('machine', r['machine'])} · {ctx.format('status', r['status'])}
          </p>
          <Steps object="fault" record={r} />
        </li>
      ))}
    </ul>
  );
}
