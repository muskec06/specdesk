// SPDX-License-Identifier: AGPL-3.0-or-later
/** A report as an Excel file (faz-25/01b): numbers as numbers, the total in bold. Server side only. */
import { xlsxBuffer, type SheetCell, type SheetColumn } from '@specdesk/core';
import type { Lang } from '../i18n.js';
import { t } from '../i18n-more.js';
import type { ReportViewModel } from '../model/report.js';

export function reportSheet(vm: ReportViewModel, lang: Lang): Promise<Buffer> {
  // A day is a date; a month or a week is the text people see on the screen.
  const day = (i: number) => vm.columns[i]!.type === 'date' && !vm.columns[i]!.period;
  const columns = vm.columns.map((c, i): SheetColumn => {
    if (i < vm.groups) return { label: c.label, type: day(i) ? 'date' : 'text' };
    return {
      label: c.label,
      type: c.share ? 'percent' : 'number',
      ...(c.scale === undefined ? {} : { scale: c.scale }),
      ...(vm.rows.some((r) => r.marks?.[i - vm.groups]?.tone) ? { marks: true as const } : {}),
      ...(c.bar === undefined ? {} : { bar: c.bar }),
    };
  });
  return xlsxBuffer({
    name: vm.title,
    columns,
    above: [
      vm.title,
      ...(vm.note ? [vm.note] : []),
      ...(vm.truncated ? [t('report.truncated', lang, { n: vm.rows.length })] : []),
    ],
    rows: vm.rows.map((r): SheetCell[] => [
      ...r.keys.map((k, i) => (day(i) && k !== null ? k : r.cells[i]!)),
      ...r.values.map((value, i): SheetCell => {
        const tone = r.marks?.[i]?.tone;
        return tone ? { value, tone } : value;
      }),
    ]),
    ...(vm.totalValues
      ? {
          total: [
            ...Array.from({ length: vm.groups }, (_, i) => (i === 0 ? vm.totalLabel : null)),
            ...vm.totalValues,
          ],
        }
      : {}),
  });
}
