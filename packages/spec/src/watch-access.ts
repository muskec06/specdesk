// SPDX-License-Identifier: AGPL-3.0-or-later
/** Who may know of a number that is counted once for everybody (D-310). */
import { modelFor } from './field-access.js';
import type { Field, ObjectDef, ReportViewDef, SpecModel } from './model.js';
import { access } from './permissions.js';

/**
 * Why a role may not: an object it does not read every record of (the report's own, or one its
 * groups go over), the report itself (its `roles`), or a field of it. undefined: it may.
 */
export function watchBlocked(
  model: SpecModel,
  view: ReportViewDef,
  role: string,
): ObjectDef | 'field' | 'view' | undefined {
  const def = model.objects.find((o) => o.name === view.object)!;
  const objects = [def];
  for (const g of view.group_by)
    for (const side of g.field.split('|')) {
      let at: ObjectDef | undefined = def;
      for (const step of side.replace(/^-/, '').split('.')) {
        const f: Field | undefined = at?.fields.find((x) => x.name === step);
        const table: Field | undefined = f?.type === 'table' ? f : undefined;
        const child: Field | undefined = table?.fields?.find((x) => x.name === side.split('.')[1]);
        const to: string | undefined = (child ?? f)?.to;
        at = model.objects.find((o) => o.name === to);
        if (at) objects.push(at);
        if (table) break;
      }
    }
  const part = objects.find((o) => access(o, [role], 'read') !== 'all');
  if (part) return part;
  if (view.roles && !view.roles.includes(role)) return 'view';
  const views = modelFor(model, [role]).views;
  return views?.some((x) => x.object === view.object && x.name === view.name) ? undefined : 'field';
}
