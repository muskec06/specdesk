// SPDX-License-Identifier: AGPL-3.0-or-later
import { Badge } from '../components/feedback.js';
import { Marked } from './marked.js';
import type { Cell } from '../model/views.js';

/** A cell's text; a value with a meaning wears its badge (D-203). */
export function CellText({
  cell,
  start,
}: {
  cell: { text: string } & {
    [K in 'tone' | 'badges' | 'mark']?: Cell[K] | undefined;
  };
  /** Stands at the start of its line, as on a phone. */
  start?: boolean;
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
  if (cell.mark)
    return (
      <Marked mark={cell.mark} {...(start ? { start } : {})}>
        {cell.text}
      </Marked>
    );
  return cell.tone && cell.text ? <Badge tone={cell.tone}>{cell.text}</Badge> : <>{cell.text}</>;
}
