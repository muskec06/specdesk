// SPDX-License-Identifier: AGPL-3.0-or-later
import { Badge } from '../components/feedback.js';
import type { Cell } from '../model/views.js';

/** A cell's text; a value with a meaning wears its badge (D-203). */
export function CellText({
  cell,
}: {
  cell: { text: string; tone?: Cell['tone'] | undefined; badges?: Cell['badges'] | undefined };
}) {
  if (cell.badges)
    return (
      <span className="inline-flex flex-wrap gap-1">
        {cell.badges.map((b) => (
          <Badge key={b.text} tone={b.tone}>
            {b.text}
          </Badge>
        ))}
      </span>
    );
  return cell.tone && cell.text ? <Badge tone={cell.tone}>{cell.text}</Badge> : <>{cell.text}</>;
}
