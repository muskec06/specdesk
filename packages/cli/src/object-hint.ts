// SPDX-License-Identifier: AGPL-3.0-or-later
import type { SpecModel } from '@specdesk/spec';

/** The object that had this name before, as the spec says it (D-387). */
export const nowCalled = (model: SpecModel, name: string): string | undefined =>
  model.objects.find((o) => o.renamed_from === name)?.name;

/** What to use in place of an object there is not: its name of today, else those there are. */
export function objectHint(model: SpecModel, name: string): string {
  const now = nowCalled(model, name);
  return now ? `it is '${now}' now` : `objects: ${model.objects.map((o) => o.name).join(', ')}`;
}
