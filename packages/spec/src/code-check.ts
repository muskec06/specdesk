// SPDX-License-Identifier: AGPL-3.0-or-later
/** A code that is scanned has to find its record (D-312): SD061 on a field, VW021 on a view. */
import type { ParsedObject } from './load-fields.js';
import type { SpecModel } from './model.js';
import { searchFields } from './search.js';
import type { SourceFile } from './source.js';

export function checkFieldCodes(o: ParsedObject): void {
  const search = o.def.search;
  for (const f of o.fields) {
    for (const c of f.children)
      if ('code' in c.def && c.def.code)
        (c.src ?? o.src).diag('SD061', [...c.path, 'code'], 'a row of a table has no code', {
          hint: 'put it on a field of the record; a print shows one behind a link: item.barcode',
        });
    if ('code' in f.def && f.def.code && search && !search.includes(f.name))
      (f.src ?? o.src).diag('SD061', [...f.path, 'code'], 'a scanned code finds nothing', {
        hint: `add ${f.name} to the object's search`,
      });
  }
}

export function checkViewCodes(
  model: SpecModel,
  files: readonly { src: SourceFile; data: Record<string, unknown> }[],
): void {
  for (const v of model.views ?? []) {
    if ((v.type !== 'print' && v.type !== 'form') || v.code !== 'code128') continue;
    const def = model.objects.find((o) => o.name === v.object)!;
    const src = files.find(
      (f) =>
        f.data['object'] === v.object &&
        Object.hasOwn((f.data['views'] as object | undefined) ?? {}, v.name),
    )?.src;
    const bad = (message: string, hint: string) =>
      src?.diag('VW021', ['views', v.name, 'code'], message, { hint });
    if (def.naming === undefined)
      bad(`${def.name} has no number to draw`, 'give the object a naming, or use code: qr');
    else if (!searchFields(def).includes('record_name'))
      bad('a scanned number finds nothing', "add record_name to the object's search");
  }
}
