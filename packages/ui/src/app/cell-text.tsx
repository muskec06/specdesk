// SPDX-License-Identifier: AGPL-3.0-or-later
import { Badge } from '../components/feedback.js';
import type { Cell } from '../model/views.js';

/** A cell's text; a value with a meaning wears its badge (D-203). */
export function CellText({ cell }: { cell: Pick<Cell, 'text' | 'tone'> }) {
  return cell.tone && cell.text ? <Badge tone={cell.tone}>{cell.text}</Badge> : <>{cell.text}</>;
}
