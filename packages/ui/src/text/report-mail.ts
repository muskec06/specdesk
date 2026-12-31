// SPDX-License-Identifier: AGPL-3.0-or-later
/** A report as an email (faz-21/03): a plain text and an HTML table. Server side only. */
import { signedCells, type ReportRowModel, type ReportViewModel } from '../model/report.js';
import { chartTable } from './chart-table.js';
import { table } from './render.js';

/** Mail programs cut long messages; the rest is behind the link. */
export const MAIL_ROWS = 200;

const TEXT = {
  en: {
    empty: 'There is nothing in this report now.',
    rest: (n: number, of: number) => `The first ${n} of ${of} rows. Open the report for all.`,
    gone: (what: string) =>
      `This report shows more than before: the app no longer has the condition ${what}. Open the report and ask for the email again.`,
    why: 'You asked for this report by email. To change or stop it, open the report and choose “Email me”.',
  },
  tr: {
    empty: 'Bu raporda şu anda kayıt yok.',
    rest: (n: number, of: number) => `İlk ${n} satır (toplam ${of}). Tümü için raporu açın.`,
    gone: (what: string) =>
      `Bu rapor eskisinden fazlasını gösteriyor: ${what} koşulu uygulamada artık yok. Raporu açıp e-postayı yeniden isteyin.`,
    why: 'Bu raporu e-postayla siz istediniz. Değiştirmek veya durdurmak için raporu açıp “E-postayla gönder” düğmesine basın.',
  },
};

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const MARKED = {
  danger: ';font-weight:600;color:#9f1d1d;background:#fbe4e4',
  warning: ';font-weight:600;color:#7a4a00;background:#fdf0d5',
  success: ';font-weight:600;color:#14603a;background:#e0f4e8',
};
const CELL = 'padding:6px 10px;border-bottom:1px solid #d9dee5';

export function reportMail(
  vm: ReportViewModel,
  o: { lang: 'en' | 'tr'; app: string; gone?: readonly string[] },
): { subject: string; text: string; html: string; empty: boolean } {
  const w = TEXT[o.lang];
  const empty = !vm.rows.length;
  const gone = o.gone?.length ? w.gone(o.gone.join(', ')) : '';
  const rows = vm.rows.slice(0, MAIL_ROWS).map((r) => signedCells(vm, r));
  const total = vm.totals && [
    ...Array.from({ length: vm.groups }, (_, i) => (i === 0 ? vm.totalLabel : '')),
    ...vm.totals,
  ];
  const cut = vm.rows.length > MAIL_ROWS ? w.rest(MAIL_ROWS, vm.rows.length) : '';
  // A thousand dots are nothing to read; they are in the attached file.
  const steps = empty || vm.chartModel?.scatter ? undefined : chartTable(vm.chartModel, o.lang);
  const text = [
    ...(gone ? [gone, ''] : []),
    ...(empty ? [w.empty] : table(vm.columns, total ? [...rows, total] : rows)),
    ...(vm.note && !empty ? [vm.note] : []),
    ...(cut ? [cut] : []),
    ...(steps
      ? [
          '',
          ...table(
            steps.columns.map((c) => ({
              field: c.label,
              label: c.label,
              type: c.type === 'text' ? 'text' : 'decimal',
              align: c.type === 'text' ? 'left' : 'right',
            })),
            steps.rows.map((r) => r.texts),
          ),
        ]
      : []),
    '',
    w.why,
  ].join('\n');
  const line = (cells: string[], tag: 'td' | 'th', bold = '', r?: ReportRowModel) =>
    `<tr>${cells
      .map((c, i) => {
        const align = vm.columns[i]!.align;
        const tone = r?.marks?.[i - vm.groups]?.tone;
        return `<${tag} align="${align}" style="${CELL};text-align:${align}${bold}${tone ? MARKED[tone] : ''}">${esc(c)}</${tag}>`;
      })
      .join('')}</tr>`;
  const strong = ';font-weight:600';
  const html = [
    `<div style="font-family:system-ui,Segoe UI,Arial,sans-serif;font-size:14px;color:#1c2430">`,
    `<h1 style="font-size:18px;margin:0 0 12px">${esc(vm.title)}</h1>`,
    gone ? `<p><strong>${esc(gone)}</strong></p>` : '',
    empty
      ? `<p>${esc(w.empty)}</p>`
      : `<table cellspacing="0" style="border-collapse:collapse;font-size:14px"><thead>${line(
          vm.columns.map((c) => c.label),
          'th',
          strong,
        )}</thead><tbody>${rows.map((r, i) => line(r, 'td', '', vm.rows[i])).join('')}${total ? line(total, 'td', strong) : ''}</tbody></table>`,
    vm.note && !empty ? `<p>${esc(vm.note)}</p>` : '',
    cut ? `<p>${esc(cut)}</p>` : '',
    steps
      ? `<table cellspacing="0" style="border-collapse:collapse;font-size:14px;margin-top:16px">${[
          steps.columns.map((c) => c.label),
          ...steps.rows.map((r) => r.texts),
        ]
          .map((cells, i) => {
            const tag = i ? 'td' : 'th';
            return `<tr>${cells
              .map((c, j) => {
                const align = j ? 'right' : 'left';
                return `<${tag} align="${align}" style="${CELL};text-align:${align}${i ? '' : strong}">${esc(c)}</${tag}>`;
              })
              .join('')}</tr>`;
          })
          .join('')}</table>`
      : '',
    `<p style="color:#5b6675;font-size:12px">${esc(w.why)}</p></div>`,
  ].join('');
  return { subject: `${vm.title} · ${o.app}`, text, html, empty };
}
