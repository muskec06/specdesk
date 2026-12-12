// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Column, FormViewModel, ListViewModel, NavItem } from '../model/views.js';

/** Visible width of text (code points; enough for Latin and Turkish text). */
const width = (s: string): number => [...s].length;

function pad(s: string, w: number, align: 'left' | 'right'): string {
  const fill = ' '.repeat(Math.max(0, w - width(s)));
  return align === 'right' ? fill + s : s + fill;
}

/** A pipe table with aligned columns; long cells are cut at `max` characters. */
export function table(columns: Column[], rows: string[][], indent = '', max = 32): string[] {
  const cut = (s: string): string => (width(s) > max ? [...s].slice(0, max - 1).join('') + '…' : s);
  const head = columns.map((c) => cut(c.label));
  const body = rows.map((r) => r.map((c) => cut(c.replace(/\s*\n\s*/g, ' '))));
  const w = columns.map((_, i) => Math.max(width(head[i]!), ...body.map((r) => width(r[i] ?? ''))));
  const line = (cells: string[]) =>
    `${indent}| ${cells.map((c, i) => pad(c, w[i]!, columns[i]!.align)).join(' | ')} |`;
  return [line(head), ...body.map(line)];
}

/** Text form of a list screen (D-044). */
export function renderList(vm: ListViewModel): string {
  const range =
    vm.offset > 0 ? `${vm.offset + 1}–${vm.offset + vm.rows.length}` : String(vm.rows.length);
  const head = [`[list ${vm.object}] ${range} of ${vm.total}`];
  if (vm.sort.length) head.push(`sort ${vm.sort.join(',')}`);
  if (vm.filters.length) head.push(`filter ${vm.filters.join('&')}`);
  const lines = [head.join(' · ')];
  if (vm.rows.length === 0) lines.push('(no rows)');
  else
    lines.push(
      ...table(
        vm.columns,
        vm.rows.map((r) => r.cells.map((c) => c.text)),
      ),
    );
  const actions = vm.canCreate ? ['new'] : [];
  if (vm.offset + vm.rows.length < vm.total) actions.push('next page');
  if (vm.offset > 0) actions.push('previous page');
  if (actions.length) lines.push(`actions: ${actions.join(', ')}`);
  return lines.join('\n');
}

/** Text form of a form screen (D-044). */
export function renderForm(vm: FormViewModel): string {
  const head =
    vm.mode === 'create'
      ? `[form ${vm.object} new] ${vm.title}`
      : `[form ${vm.object} ${vm.title}] v${vm.version ?? '?'}`;
  const lines = [head];
  for (const f of vm.fields) {
    const name = `${f.label}${f.required ? '*' : ''}`;
    const ro = f.readonly && vm.canSave ? ' (read-only)' : '';
    if (f.table) {
      lines.push(`${name}: ${f.table.rows.length} row(s)${ro}`);
      if (f.table.rows.length) {
        lines.push(
          ...table(
            f.table.columns,
            f.table.rows.map((r) => r.cells.map((c) => c.text)),
            '  ',
          ),
        );
      }
      for (const [i, r] of f.table.rows.entries())
        for (const e of r.errors) lines.push(`  ! row ${i + 1} ${e}`);
    } else {
      lines.push(`${name}: ${f.text || '—'}${ro}`);
    }
    if (f.error) lines.push(`  ! ${f.error}`);
  }
  for (const e of vm.errors) lines.push(`! ${e}`);
  const actions = [vm.canSave ? 'save' : '', vm.canDelete ? 'delete' : ''].filter(Boolean);
  lines.push(actions.length ? `actions: ${actions.join(', ')}` : 'actions: (read only)');
  return lines.join('\n');
}

/** Text form of the navigation (the app's start screen). */
export function renderNav(app: string, items: NavItem[]): string {
  return [`[app ${app}]`, ...items.map((i) => `- ${i.label} ${i.href}`)].join('\n');
}
