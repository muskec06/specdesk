// SPDX-License-Identifier: AGPL-3.0-or-later
import { countText } from '../model/attention.js';
import type { CardValue } from '../model/cards.js';
import type { StripModel } from '../model/status.js';
import { labelLayout, labelPaper } from '../model/label.js';
import type { DraftsViewModel } from '../model/drafts.js';
import { formatSize, MARK_SIGNS } from '@specdesk/spec/browser';
import { t } from '../i18n-more.js';
import { label, type Lang } from '../i18n.js';
import type { PublicForm } from '../model/source.js';
import { activityLines } from '../model/activity.js';
import type { InboxViewModel } from '../model/inbox.js';
import type { IntegrationsViewModel } from '../model/integrations.js';
import type { AccountViewModel } from '../model/account.js';
import type { HistoryCheckModel } from '../model/history-check.js';
import type { OrganisationViewModel } from '../model/organisation.js';
import type { MessageDraft } from '../model/send.js';
import type { PeopleViewModel } from '../model/people.js';
import type { RepeatsViewModel } from '../model/repeats.js';
import type { DeletedViewModel } from '../model/trash.js';
import type { WatchModel } from '../model/watch-texts.js';
import type { WorkViewModel } from '../model/work.js';
import { proposalLines, type ProposalsViewModel } from '../model/proposals.js';
import type { SearchViewModel } from '../model/search.js';
import type { BoardViewModel } from '../model/board.js';
import { addDays, eventTime, hourDay, hourSpan, type CalendarEvent } from '../model/calendar.js';
import type { GanttViewModel } from '../model/gantt.js';
import type { CalendarViewModel } from '../model/calendar.js';
import {
  gridRows,
  type BlockModel,
  type ChartModel,
  type DashboardModel,
  type Picture,
} from '../model/dashboard-models.js';
import type { PageFilterModel } from '../model/page-filters.js';
import type { PrintItem, PrintViewModel } from '../model/print.js';
import type { TreeLevel, TreeNode } from '../model/tree.js';
import { signed } from '../model/marks.js';
import { readings, signalChart, type Reading } from '../model/signal-values.js';
import { signedCells, type ReportViewModel } from '../model/report.js';
import { markdownLines } from '../model/markdown.js';
import type { Column, NavGroup } from '../model/views.js';
import type { FormField, FormViewModel } from '../model/form-view.js';
import type { ListViewModel } from '../model/list-view.js';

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
  if (vm.view) head.push(`view ${vm.view}`);
  if (vm.sort.length) head.push(`sort ${vm.sort.join(',')}`);
  if (vm.search) head.push(`search "${vm.search}"`);
  if (vm.filters.length) head.push(`filter ${vm.filters.join('&')}`);
  if (vm.saved.length)
    head.push(
      `saved ${vm.saved
        .map((f) => {
          const marks = [
            f.active ? 'active' : '',
            f.default ? 'default' : '',
            !f.active && f.shared && !f.mine ? 'shared' : '',
          ].filter(Boolean);
          return `${f.name}${marks.length ? ` (${marks.join(', ')})` : ''}`;
        })
        .join(', ')}`,
    );
  if (vm.density) head.push(`density ${vm.density}`);
  const lines = [head.join(' · ')];
  if (vm.applied?.dropped)
    lines.push(`notice: view '${vm.applied.name}' lost columns ${vm.applied.dropped.join(', ')}`);
  if (vm.applied?.gone)
    lines.push(`notice: view '${vm.applied.name}' shows more, gone: ${vm.applied.gone.join(', ')}`);
  if (vm.strip) lines.push(`${vm.strip.field}: ${stripText(vm.strip)}`);
  if (vm.rows.length === 0) lines.push('(no rows)');
  else if (vm.as === 'cards') lines.push(...cardLines(vm), '(as a table: ?_as=table)');
  else
    lines.push(
      ...withHeadings(
        vm.groups,
        table(vm.columns, [
          ...vm.rows.map((r) => r.cells.map((c) => signed(c.text, c.mark))),
          ...(vm.totals && !vm.totals.problem ? [footOf(vm.columns, vm.totals)] : []),
        ]),
      ),
      ...(vm.totals?.problem ? [`! ${vm.totals.label}: ${vm.totals.problem}`] : []),
      ...(vm.totals?.note ? [`(${vm.totals.note})`] : []),
    );
  if (vm.edit) lines.push(`cells to edit: ${vm.edit.join(', ')}`);
  const actions = vm.canCreate ? ['new'] : [];
  if (vm.offset + vm.rows.length < vm.total) actions.push('next page');
  if (vm.offset > 0) actions.push('previous page');
  if (actions.length) lines.push(`actions: ${actions.join(', ')}`);
  const bulk = vm.canDelete ? ['delete'] : [];
  if (vm.bulk.length) bulk.push(`set ${vm.bulk.join('|')}`);
  if (vm.rows.length && bulk.length) lines.push(`selection: ${bulk.join(', ')}`);
  return lines.join('\n');
}

/** `* Open 12 (40%) | Done 18 (60%)`: the counts of a select field, `*` what is chosen. */
const stripText = (s: StripModel): string =>
  s.parts.map((p) => `${p.chosen ? '* ' : ''}${p.label} ${p.count} (${p.percent}%)`).join(' | ') ||
  '(no rows)';

/** A card in two lines: what stands out, then its values. */
const cardLines = (vm: ListViewModel): string[] =>
  vm.rows.flatMap((r, i) => {
    const { card } = r;
    if (!card) return [];
    const g = vm.groups?.find((x) => x.from === i);
    const named = (x: CardValue) => `${x.label}: ${signed(x.text, x.mark)}`;
    const top = [
      `[card] ${card.title}`,
      card.status?.text ? `(${card.status.text})` : '',
      card.number ? `# ${named(card.number)}` : '',
      card.fill ? `| ${card.fill.label} ${card.fill.text}` : '',
      card.image ? '| picture' : '',
    ];
    return [
      ...(g ? [`-- ${g.label}${g.goesOn ? ' (continued)' : ''} (${g.count}) --`] : []),
      top.filter(Boolean).join(' '),
      ...(card.show.length ? [`  ${card.show.map(named).join(' | ')}`] : []),
    ];
  });

/** The sums under their columns; what they are of stands in the first one. */
const footOf = (columns: Column[], t: NonNullable<ListViewModel['totals']>): string[] =>
  columns.map((c, i) => [i ? '' : t.label, t.cells[c.field]].filter(Boolean).join(' '));

/** Headings of the groups between the rows of a table, which has one line above them. */
const withHeadings = (groups: ListViewModel['groups'], [head, ...rows]: string[]): string[] => [
  head!,
  ...rows.flatMap((r, i) => {
    const g = groups?.find((x) => x.from === i);
    if (!g) return [r];
    const sums = Object.entries(g.totals ?? {}).map(([f, v]) => ` · ${f} ${v || '-'}`);
    return [`-- ${g.label}${g.goesOn ? ' (continued)' : ''} (${g.count})${sums.join('')} --`, r];
  }),
];

/** Text form of a tree view (faz-22/04): opened three levels deep, `▸` marks what is closed. */
export function renderTree(top: TreeLevel, nodes: TreeNode[]): string {
  const head = [`[tree ${top.object}] ${nodes.length} of ${top.total} at the top`];
  if (top.view) head.push(`view ${top.view}`);
  if (top.sort.length) head.push(`sort ${top.sort.join(',')}`);
  if (top.search) head.push(`search "${top.search}"`);
  if (top.filters.length) head.push(`filter ${top.filters.join('&')}`);
  const lines = (list: TreeNode[], depth: number): string[][] =>
    list.flatMap(({ row, count, open }) => {
      const [first = '', ...rest] = row.cells.map((c) => c.text);
      const mark = count ? `${open.length ? '▾' : '▸'} ` : '';
      const loop = top.loops.includes(row.id) ? ' (in a loop)' : '';
      const all = [
        `${'  '.repeat(depth)}${mark}${first}${count ? ` (${count})` : ''}${loop}`,
        ...rest,
      ];
      const left = open.length && open.length < count ? count - open.length : 0;
      return [
        all,
        ...lines(open, depth + 1),
        ...(left ? [[`${'  '.repeat(depth + 1)}… ${left} more`]] : []),
      ];
    });
  const rows = lines(nodes, 0).map((r) => top.columns.map((_, i) => r[i] ?? ''));
  return [
    head.join(' · '),
    ...(rows.length ? table(top.columns, rows) : ['(no rows)']),
    ...(top.canCreate ? ['actions: new, new under a row'] : []),
  ].join('\n');
}

/** Text form of a form screen (D-044). */
export function renderForm(vm: FormViewModel, lang: Lang = 'en'): string {
  const head =
    vm.mode === 'create'
      ? `[form ${vm.object} new] ${vm.title}`
      : `[form ${vm.object} ${vm.title}]${vm.number ? ` ${vm.number}` : ''} v${vm.version ?? '?'}`;
  const lines = [head];
  if (vm.copyOf)
    lines.push(
      `copy of ${vm.copyOf.title}${vm.copyOf.left.length ? `; not copied: ${vm.copyOf.left.join(', ')}` : ''}`,
    );
  if (vm.corrects) lines.push(`corrects ${vm.corrects.name}`);
  if (vm.replacedBy) lines.push(`replaced by ${vm.replacedBy.name}`);
  if (vm.locked) lines.push('locked: only transitions and corrections');
  if (vm.closedBy)
    lines.push(
      `closed with ${vm.closedBy.name}${vm.closedBy.state ? ` (${vm.closedBy.state})` : ''}`,
    );
  for (const s of vm.signals ?? [])
    lines.push(`# ${s.label}: ${s.text}${s.old ? ` (${s.old})` : ''}`);
  if (vm.silence?.silenced) lines.push(`alerts of live values: ${vm.silence.silenced}`);
  if (vm.assignments?.length)
    lines.push(
      `assigned: ${vm.assignments
        .map((a) => {
          const tags = [
            a.due ? `due ${a.due}` : '',
            a.overdue ? 'overdue' : '',
            a.done ? 'done' : '',
          ]
            .filter(Boolean)
            .join(', ');
          return tags ? `${a.user} (${tags})` : a.user;
        })
        .join('; ')}`,
    );
  const byName = new Map(vm.fields.map((f) => [f.name, f]));
  if (vm.summary) lines.push(`summary: ${vm.summary.join(', ')}`);
  for (const sec of vm.sections) {
    if (sec.label) lines.push(sec.kind === 'tab' ? `== ${sec.label} ==` : `-- ${sec.label} --`);
    for (const n of sec.fields) formField(lines, byName.get(n)!, vm.canSave && !vm.reading, lang);
  }
  if (vm.drawn) lines.push(`code ${vm.drawn.kind}: ${vm.drawn.text}`);
  for (const e of vm.errors) lines.push(`! ${e}`);
  const actions = [
    vm.reading ? 'edit' : vm.canSave ? 'save' : '',
    vm.canDelete ? 'delete' : '',
  ].filter(Boolean);
  if (!actions.length) actions.push('(read only)');
  if (vm.copyHref) actions.push('copy');
  if (vm.canRepeat) actions.push('repeat');
  if (vm.silence?.told)
    actions.push(
      vm.silence.silenced ? 'tell of live values again' : 'silence alerts of live values',
    );
  if (vm.canAmend) actions.push('correct');
  lines.push(`actions: ${actions.join(', ')}`);
  for (const x of vm.approvals ?? []) lines.push(`approvals ${x.label}: ${x.text}`);
  if (vm.transitions?.length)
    lines.push(
      `transitions: ${vm.transitions.map((t) => `${t.label} [${t.name}] -> ${t.toLabel}${t.allowed ? '' : ` (blocked: ${t.reason})`}`).join(', ')}`,
    );
  for (const r of vm.related ?? []) {
    lines.push(`>> ${r.title} (${r.total}) · by ${r.linkField}${r.newHref ? ' · new' : ''}`);
    if (r.rows.length)
      lines.push(
        ...table(
          r.columns,
          r.rows.map((row) => row.cells.map((c) => c.text)),
          '  ',
        ),
      );
  }
  if (vm.comments) {
    lines.push(vm.comments.length ? `comments (${vm.comments.length}):` : 'comments: none');
    for (const c of vm.comments)
      lines.push(
        `  ${c.author} · ${c.at}${c.edited ? ' (edited)' : ''}: ${c.body.replace(/\s+/g, ' ')}`,
      );
  }
  if (vm.activity) {
    lines.push(
      vm.activity.length
        ? `activity (${vm.activity.length}${vm.activityMore ? ', older: yes' : ''}):`
        : 'activity: none',
    );
    if (vm.tampered) lines.push(`! ${vm.tampered}`);
    lines.push(...activityLines(vm.activity));
  }
  return lines.join('\n');
}

function formField(lines: string[], f: FormField, canSave: boolean, lang: Lang): void {
  {
    const name = `${f.label}${f.required ? '*' : ''}`;
    const ro = f.readonly && canSave ? ` (${t('text.readonly', lang)})` : '';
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
        for (const c of f.table.columns) {
          const w = r.worked?.[c.field];
          if (w?.typed && w.text)
            lines.push(`  row ${i + 1} ${c.label}: ${t('text.typed', lang, { value: w.text })}`);
        }
      for (const [i, r] of f.table.rows.entries())
        for (const e of r.errors) lines.push(`  ! row ${i + 1} ${e}`);
    } else if (f.computed) {
      // Computed (D-066): `Label = value`, never editable.
      lines.push(`${name} = ${f.text || '—'}`);
    } else {
      const w = f.worked;
      const how = !w?.text
        ? ''
        : ` (${t(w.typed ? 'text.typed' : 'text.worked', lang, { value: w.text })})`;
      lines.push(`${name}: ${f.text || '—'}${ro}${how}`);
    }
    if (f.drawn) lines.push(`  code ${f.drawn.kind}: ${f.drawn.text}`);
    if (f.error) lines.push(`  ! ${f.error}`);
  }
}

/** Text form of `/f/<name>`, as somebody without an account sees it (faz-21/04b). */
export function renderPublicForm(form: PublicForm, lang: Lang): string {
  const lines = [`[public form ${form.name}] ${label(form.label, lang)}`];
  if (form.intro) lines.push(label(form.intro, lang));
  for (const f of form.fields) {
    const about = [
      f.show
        ? `one of a list with ${f.show.map((s) => label(s.label, lang)).join(', ')}`
        : (f.format ?? f.type),
      f.options?.map((o) => label(o.label, lang)).join(' | '),
      f.max_length === undefined ? '' : `max ${f.max_length}`,
      f.pattern_message ? label(f.pattern_message, lang) : '',
      f.default === undefined ? '' : `default ${String(f.default)}`,
      f.accept?.join(', '),
      f.multiple ? 'several' : '',
      f.max_size === undefined ? '' : `max ${formatSize(f.max_size)}`,
    ].filter(Boolean);
    lines.push(`${label(f.label, lang)}${f.required ? '*' : ''}: ${about.join(', ')}`);
  }
  lines.push(
    `actions: ${t('public.send', lang)}`,
    `after sending: ${form.thanks ? label(form.thanks, lang) : t('public.thanks', lang)}`,
  );
  return lines.join('\n');
}

/** Text form of the navigation (the app's start screen), in menu groups. */
export function renderNav(app: string, groups: NavGroup[], theme?: string): string {
  const lines = [`[app ${app}]`];
  if (theme) lines.push(theme);
  for (const g of groups) {
    if (g.label) lines.push(`${g.label}:`);
    for (const i of g.items) lines.push(`${g.label ? '  ' : ''}- ${i.label} ${i.href}`);
  }
  return lines.join('\n');
}

/** Text form of a board (D-057): one section per column, one line per card. */
export function renderBoard(vm: BoardViewModel): string {
  const head = [`[board ${vm.object} ${vm.view}] ${vm.total} cards`, `group ${vm.field}`];
  if (vm.filters.length) head.push(`filter ${vm.filters.join('&')}`);
  if (vm.readonly) head.push('read-only');
  const lines = [head.join(' · ')];
  for (const c of vm.columns) {
    const n = c.limit === undefined ? String(c.cards.length) : `${c.cards.length}/${c.limit}`;
    const over = c.limit !== undefined && c.cards.length > c.limit ? ' over limit' : '';
    lines.push(`-- ${c.label} (${n})${over}${c.sum ? ` ${c.sum}` : ''} --`);
    if (!c.cards.length) lines.push('  (empty)');
    for (const card of c.cards) {
      const extra = card.fields.filter((f) => f.text).map((f) => f.text);
      if (card.colorLabel) extra.unshift(`[${card.colorLabel}]`);
      const moves = Object.keys(card.moves ?? {});
      if (moves.length) extra.push(`-> ${moves.join(', ')}`);
      lines.push(`  - ${[card.title, ...extra].join(' · ')}`);
    }
  }
  if (!vm.readonly)
    lines.push(
      vm.workflow
        ? `actions: move card (runs the ${vm.field} transition to that column)`
        : `actions: move card (sets ${vm.field})`,
    );
  return lines.join('\n');
}

/** ▲ +12%, ▼ -5% or — (same as the UI). */
function changeText(r: { change?: number; direction: 'up' | 'down' | 'flat' }): string {
  const arrow = r.direction === 'up' ? '▲' : r.direction === 'down' ? '▼' : '—';
  if (r.direction === 'flat') return r.change === undefined ? arrow : '0%';
  return r.change === undefined ? arrow : `${arrow} ${r.change > 0 ? '+' : ''}${r.change}%`;
}

/** `alt [file] -> link`; record pictures name the record, not its id. */
const pictureLine = (p: Picture): string =>
  [
    p.caption && p.caption !== p.alt ? `${p.alt} · ${p.caption}` : p.alt || '(no alt text)',
    `[${p.file}]`,
    p.href && !p.caption ? `-> ${p.href}` : '',
  ]
    .filter(Boolean)
    .join(' ');

const cellName = (b: BlockModel): string =>
  b.kind === 'text' || b.kind === 'links' || b.kind === 'tabs'
    ? b.kind
    : b.kind === 'section'
      ? `section ${b.label ?? ''}`.trim()
      : (b.label ?? (b.kind === 'component' ? b.name : b.kind));

/** The parts of a chart; of a heat map only rows and columns with something in them. */
function shownCells(b: ChartModel) {
  const all = (b.stack?.parts ?? []).map((p, k) => ({ p, k }));
  if (!b.heat) return { parts: all, points: b.points };
  const parts = all.filter(({ k }) => b.points.some((x) => x.parts![k]));
  const points = b.points.filter((x) => x.parts!.some(Boolean));
  const [rows, columns] = [b.points.length - points.length, all.length - parts.length];
  const empty = [rows && `${rows} rows`, columns && `${columns} columns`].filter(Boolean);
  return { parts, points, ...(empty.length ? { empty: `nothing in ${empty.join(' and ')}` } : {}) };
}

/** Some of the values a filter by a text offers, as an agent sees no list to open. */
const valuesOf = (f: PageFilterModel) => {
  if (f.kind !== 'value' || !f.options?.length) return '';
  const some = f.options.slice(0, 5).map((x) => x.value);
  return ` of ${some.join(', ')}${some.length < f.options.length ? ', …' : ''}`;
};

/**
 * Text form of a dashboard page (D-059): header, then per grid row a `row:` line of
 * `[span]` cells (faz-12/02) and the blocks' content: KPI lines, chart tables, mini lists.
 */
export function renderDashboard(
  vm: DashboardModel,
  /** What values of signals are aged and written by. */
  { now = new Date(), lang = 'en' }: { now?: Date; lang?: Lang } = {},
): string {
  const at = { now: now.getTime(), lang };
  const lines = [`[page ${vm.name}] ${vm.title}`];
  if (vm.subtitle) lines.push(vm.subtitle);
  if (vm.cover || vm.band) lines.push(vm.cover ? `cover ${vm.cover}` : 'band');
  if (vm.actions.length)
    lines.push(`actions: ${vm.actions.map((l) => `${l.label} ${l.href}`).join(' · ')}`);
  if (vm.filters?.length)
    lines.push(
      `filters: ${vm.filters.map((f) => `${f.label}: ${f.text} (?${f.name}=${f.value}${valuesOf(f)})`).join(' · ')}`,
    );
  if (vm.pick) lines.push(`narrowed to ${vm.pick.text} (${vm.pick.href})`);
  if (vm.full) {
    lines.push(vm.full === 'window' ? 'whole window, drawn by code' : 'whole page, drawn by code');
    if (!vm.blocks.length) lines.push(t('dash.notForYou', lang));
    for (const b of vm.blocks) dashboardBlock(lines, b, at);
    return lines.join('\n');
  }
  lines.push(`grid: ${vm.columns} columns`);
  dashboardGrid(lines, vm.blocks, vm.columns, at);
  return lines.join('\n');
}

type At = { now: number; lang: Lang };
function dashboardGrid(lines: string[], blocks: BlockModel[], columns: number, at: At): void {
  for (const row of gridRows(blocks, columns)) {
    lines.push(`row: ${row.map((b) => `[${b.span}] ${cellName(b)}`).join(' · ')}`);
    for (const b of row) {
      dashboardBlock(lines, b, at);
      if ('note' in b && b.note) lines.push(`(${b.note})`);
      if (b.unfollowed) lines.push(`(not filtered by ${b.unfollowed.join(', ')})`);
    }
  }
}

function dashboardBlock(lines: string[], b: BlockModel, at: At): void {
  const { now, lang } = at;
  switch (b.kind) {
    case 'text':
      lines.push(...markdownLines(b.text));
      break;
    case 'kpi': {
      const prev =
        b.about !== undefined
          ? ` (${b.about}${b.change === undefined ? '' : `, ${b.change > 0 ? '+' : ''}${b.change}%`}${b.news ? `, ${b.news}` : ''})`
          : b.previous === undefined
            ? ''
            : ` (${b.chosen ?? `this ${b.period}`}; previous ${b.previous}${b.change === undefined ? '' : `, ${b.change > 0 ? '+' : ''}${b.change}%`}${b.news ? `, ${b.news}` : ''})`;
      lines.push(`# ${b.label}: ${b.value}${prev}`);
      if (b.trend?.some((v) => v)) lines.push(`trend: ${b.trend.map((v) => v ?? '—').join(' ')}`);
      break;
    }
    case 'chart': {
      const { parts, points, empty } = shownCells(b);
      lines.push(
        `## ${b.label} (${b.chart}, ${b.measureLabel}${b.stack ? `, by ${b.stack.label}` : ''})`,
      );
      if (!b.points.length) lines.push('(no data)');
      else if (b.chart === 'funnel' || b.scatter)
        lines.push(
          ...table(
            [
              { field: 'key', label: b.groupLabel, type: 'text', align: 'left' },
              ...(b.scatter
                ? [b.scatter.x.label, b.scatter.y.label]
                : [b.measureLabel, '% of before', 'still open', 'ended otherwise']
              ).map(
                (text) => ({ field: text, label: text, type: 'decimal', align: 'right' }) as const,
              ),
            ],
            b.points
              .slice(0, 20)
              .map((p) =>
                p.x
                  ? [p.label, p.x.text, p.text]
                  : [
                      p.label,
                      p.text,
                      p.share ? `${p.share.percent}%` : '',
                      p.stayed?.open.text ?? '',
                      p.stayed?.ended.text ?? '',
                    ],
              ),
          ),
          ...(b.points.length > 20 ? [`(${b.points.length - 20} more points)`] : []),
          ...(b.scatter?.more ? [`(${b.scatter.more})`] : []),
        );
      else
        lines.push(
          ...table(
            [
              { field: 'key', label: b.groupLabel, type: 'text', align: 'left' },
              ...(b.heat
                ? []
                : [
                    {
                      field: 'value',
                      label: b.lines?.[0] ?? b.measureLabel,
                      type: 'decimal',
                      align: 'right',
                    } as const,
                  ]),
              ...parts.map(({ p }) => ({
                field: p.id,
                label: p.axis ?? p.label,
                type: 'decimal' as const,
                align: 'right' as const,
              })),
              ...(b.lines
                ? [
                    {
                      field: 'before',
                      label: b.lines[1],
                      type: 'decimal',
                      align: 'right',
                    } as const,
                    { field: 'change', label: 'Change', type: 'text', align: 'right' } as const,
                  ]
                : []),
            ],
            points.map((p) => [
              b.picked === p.key && !p.rest ? `* ${p.label}` : p.label,
              ...(b.heat ? [] : [p.text]),
              ...parts.map(({ k }) => p.parts?.[k]?.text ?? '—'),
              ...(b.lines
                ? [
                    p.before?.text ?? '',
                    p.before?.change === undefined
                      ? ''
                      : `${p.before.change > 0 ? '+' : ''}${p.before.change}%`,
                  ]
                : []),
            ]),
          ),
        );
      if (empty) lines.push(`(${empty})`);
      if (b.heat?.left) lines.push(`(${b.heat.left})`);
      const lead =
        b.chart === 'funnel'
          ? b.points.find((p) => p.value)
          : b.points.flatMap((p) => p.parts ?? []).find((x) => x?.href);
      if (lead?.href)
        lines.push(
          `a ${b.heat ? 'cell' : 'step'} opens its records: ${decodeURIComponent(lead.href)}`,
        );
      if (b.soFar) lines.push(`(${b.soFar})`);
      if (b.picks && b.points.length) {
        // Ids say nothing to a reader; other values are what the route takes.
        const keys = b.points.flatMap((p) => (p.key === null || p.later ? [] : [p.key]));
        const ids = keys.some((k) => /^[0-9a-f]{8}-/.test(k));
        const some = keys.length > 8 ? [...keys.slice(0, 8), '…'] : keys;
        lines.push(`narrows the page: ?_pick=${b.picks}:${ids ? '<id>' : some.join('|')}`);
      }
      if (b.inside && b.points.length)
        lines.push(`opens by ${b.inside}: ?_in= with one of the same`);
      if (b.opened)
        lines.push(
          `inside ${b.opened.text}; around it: ${b.opened.back ? `?_in=${b.opened.back}` : 'without _in'}`,
        );
      break;
    }
    case 'signal': {
      const known = new Map(b.first.map((v) => [v.key, v]));
      const rows = readings(
        b,
        (k) => known.get(k),
        () => b.first,
        now,
        lang,
      );
      const quiet = () => {
        if (b.silence) lines.push(...b.silence.lines);
        if (b.silence?.told)
          lines.push(
            `(alerts can be silenced${b.show === 'number' || b.show === 'line' ? '' : ', one or all'}${b.silence.lines.length ? ', or told again' : ''})`,
          );
      };
      const say = (r: Reading) =>
        `${signed(r.text, r.tone ? { tone: r.tone } : undefined)}${r.old ? ` (${r.old})` : ''}`;
      if (b.show === 'number' || b.show === 'line') {
        const text = rows[0] ? say(rows[0]) : '— (no such record)';
        if (b.show === 'number') lines.push(`# ${b.label}: ${text}`);
        else
          lines.push(`## ${b.label} (line)`, `now: ${text}`, '(points since the page was opened)');
        if (b.there?.length)
          lines.push(
            `(keys there are: ${b.there.slice(0, 8).join(', ')}${b.there.length > 8 ? ', …' : ''})`,
          );
        quiet();
        break;
      }
      const c = signalChart(b, rows, lang);
      lines.push(`## ${b.label} (${c.chart}, ${c.measureLabel})`);
      if (!rows.length) lines.push('(no data)');
      else
        lines.push(
          ...table(
            [
              { field: 'key', label: c.groupLabel, type: 'text', align: 'left' },
              { field: 'value', label: c.measureLabel, type: 'decimal', align: 'right' },
            ],
            rows.map((r, i) => [r.label, `${c.points[i]!.text}${r.old ? ` (${r.old})` : ''}`]),
          ),
          ...(c.note ? [`(${c.note})`] : []),
        );
      if (b.left) lines.push(`(${b.left} more not shown)`);
      quiet();
      break;
    }
    case 'list':
      lines.push(`## ${b.label}`, renderList(b.list));
      break;
    case 'links':
      lines.push(`links: ${b.links.map((l) => `${l.label} ${l.href}`).join(' · ')}`);
      break;
    case 'error':
      lines.push(`## ${b.label}`, ...b.lines.map((l) => `! ${l}`));
      break;
    case 'timeline':
      lines.push(`## ${b.label}`);
      if (!b.days.length) lines.push('(no rows)');
      for (const d of b.days) {
        lines.push(`${d.day}:`);
        for (const i of d.items) lines.push(`  - ${[i.title, ...i.details].join(' · ')}`);
      }
      break;
    case 'activity':
      lines.push(`## ${b.label}`);
      if (!b.items.length) lines.push('(no activity)');
      lines.push(...activityLines(b.items.map((i) => ({ ...i, what: `${i.what} · ${i.title}` }))));
      break;
    case 'progress':
      lines.push(`# ${b.label}: ${b.value} of ${b.goal} (${b.percent}%, ${b.tone})`);
      break;
    case 'compare':
      lines.push(
        `## ${b.label} (${b.chosen ?? `this ${b.period}`} vs previous, ${b.measureLabel})`,
      );
      lines.push(
        ...table(
          [
            { field: 'g', label: b.groupLabel ?? '', type: 'text', align: 'left' },
            { field: 'c', label: 'Current', type: 'decimal', align: 'right' },
            { field: 'p', label: 'Previous', type: 'decimal', align: 'right' },
            { field: 'd', label: 'Change', type: 'text', align: 'right' },
          ],
          b.rows.map((r) => [r.label, r.current, r.previous, changeText(r)]),
        ),
      );
      break;
    case 'status':
      lines.push(`## ${b.label} (${b.strip.total})`, `${b.strip.field}: ${stripText(b.strip)}`);
      break;
    case 'attention':
      lines.push(`## ${b.label} (${countText({ ...b, count: b.total })})`);
      for (const r of b.rows)
        lines.push(
          `  ${MARK_SIGNS[r.tone]} ${[r.title, r.why, ...r.details.map((d) => (d.label ? `${d.label}: ${d.text}` : d.text))].join(' | ')}`,
        );
      if (!b.rows.length) lines.push(`(${t('attention.none', 'en')})`);
      else
        lines.push(
          `all: ${b.parts.map((p) => `${p.why} ${countText(p)} -> ${p.href}`).join(' | ')}`,
        );
      break;
    case 'image':
      if (b.label) lines.push(`## ${b.label}`);
      lines.push(b.picture ? `image: ${pictureLine(b.picture)}` : 'image: (no image)');
      break;
    case 'gallery':
      if (b.label) lines.push(`## ${b.label}`);
      if (!b.pictures.length) lines.push('(no images)');
      for (const pic of b.pictures) lines.push(`  - ${pictureLine(pic)}`);
      break;
    case 'record':
      lines.push(`## ${b.label}`);
      if (b.form) {
        lines.push(`form: ${b.form.title}`);
        for (const f of b.form.fields)
          lines.push(`  ${f.label}${f.required ? '*' : ''}: ${f.text}`.trimEnd());
        lines.push('  [Save]');
        break;
      }
      if (!b.title) {
        lines.push('(no record)');
        break;
      }
      lines.push(`record: ${b.title}`);
      for (const f of b.fields) lines.push(`  ${f.label}: ${f.text}`);
      if (b.history) {
        lines.push('  history:');
        for (const h of b.history)
          lines.push(`  - ${h.what}${h.changes.length ? `: ${h.changes.join('; ')}` : ''}`);
      }
      break;
    case 'component':
      if (b.label) lines.push(`## ${b.label}`);
      lines.push(
        ...(b.missing
          ? [`(component ${b.name} is not loaded)`]
          : b.text.replace(/\s+$/, '').split('\n')),
      );
      break;
    case 'section': {
      const how = [
        `${b.columns} columns`,
        b.collapsible ? (b.collapsed ? 'collapsed' : 'collapsible') : '',
        b.framed ? 'card' : '',
      ].filter(Boolean);
      lines.push(`== ${b.label ?? 'section'} (${how.join(', ')}) ==`);
      if (b.description) lines.push(b.description);
      dashboardGrid(lines, b.blocks, b.columns, at);
      lines.push('== end ==');
      break;
    }
    case 'tabs':
      lines.push(`tabs: ${b.tabs.map((t) => t.label).join(' | ')}`);
      for (const t of b.tabs) {
        lines.push(`=== tab: ${t.label} ===`);
        dashboardGrid(lines, t.blocks, b.span, at);
      }
      lines.push('=== end tabs ===');
      break;
  }
}

/** Text form of a calendar (D-060): the days that have records, one line per record. */
export function renderCalendar(vm: CalendarViewModel, lang: 'en' | 'tr' = 'en'): string {
  const head = [
    `[calendar ${vm.object} ${vm.view}] ${vm.label}`,
    vm.mode,
    `${vm.total} records`,
    `date ${vm.field}${vm.endField ? `..${vm.endField}` : ''}`,
  ];
  if (vm.hours) {
    const { from, to } = hourSpan(vm.days.flatMap((d) => hourDay(d.events, d.date).blocks));
    head.push(`hours ${from}-${to}`);
  }
  if (vm.readonly) head.push('read-only');
  const lines = [head.join(' · ')];
  const fmt = new Intl.DateTimeFormat(lang === 'tr' ? 'tr-TR' : 'en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  for (const d of vm.days) {
    const { allDay, blocks } = hourDay(d.events, d.date);
    if (!vm.columns && !(vm.hours ? allDay.length + blocks.length : d.events.length)) continue;
    lines.push(`${fmt.format(new Date(`${d.date}T00:00:00Z`))}${d.today ? ' (today)' : ''}`);
    const line = (e: CalendarEvent, more = '') =>
      `  - ${[
        eventTime(e),
        e.title,
        e.colorLabel,
        e.end !== e.start ? `${e.start}..${e.end}` : '',
        more,
      ]
        .filter(Boolean)
        .join(' · ')}`;
    if (vm.columns) {
      for (const c of vm.columns) {
        const own = d.events.filter((e) => e.group === c.key);
        const parts = hourDay(own, d.date);
        lines.push(`  ${c.label}${own.length ? '' : ': free'}`);
        lines.push(...parts.allDay.map((e) => `  ${line(e, 'all day')}`));
        lines.push(...parts.blocks.map((b) => `  ${line(b.event)}`));
      }
    } else if (vm.hours) {
      lines.push(...allDay.map((e) => line(e, 'all day')));
      for (const b of blocks)
        lines.push(line(b.event, b.lanes > 1 ? `side by side ${b.lane + 1}/${b.lanes}` : ''));
    } else lines.push(...d.events.map((e) => line(e)));
  }
  if (!vm.total) lines.push('(no records)');
  const actions = [`previous ${vm.prev}`, `next ${vm.next}`];
  if (!vm.readonly) actions.push(`move record (sets ${vm.field})`);
  if (vm.newHref) actions.push('new on a day');
  lines.push(`actions: ${actions.join(', ')}`);
  return lines.join('\n');
}

/** Text form of a time line (faz-22/05): each record with its first and last day. */
export function renderGantt(vm: GanttViewModel): string {
  const head = [
    `[gantt ${vm.object} ${vm.view}] ${vm.from}..${addDays(vm.to, -1)}`,
    vm.scale,
    vm.shown < vm.total ? `${vm.shown} of ${vm.total} records` : `${vm.total} records`,
    `bars ${vm.start}..${vm.end}`,
  ];
  if (vm.groupBy) head.push(`group ${vm.groupBy}`);
  if (!vm.moves.bar && !vm.moves.end) head.push('read-only');
  const lines = [head.join(' · ')];
  for (const g of vm.groups) {
    if (g.label !== undefined) lines.push(`${g.label} (${g.bars.length})`);
    for (const b of g.bars)
      lines.push(
        `  - ${[`${b.start}..${b.endValue ? b.end : '?'}`, b.title, b.colorLabel].filter(Boolean).join(' · ')}`,
      );
  }
  if (!vm.shown) lines.push('(no records)');
  const actions = [`previous ${vm.prev}`, `next ${vm.next}`];
  if (vm.moves.bar) actions.push('move a bar');
  if (vm.moves.start) actions.push(`set ${vm.start}`);
  if (vm.moves.end) actions.push(`set ${vm.end}`);
  lines.push(`actions: ${actions.join(', ')}`);
  return lines.join('\n');
}

/** Text form of the notification inbox (D-076): unread first, no times (stable output). */
export function renderInbox(vm: InboxViewModel): string {
  const lines = [`[inbox] ${vm.unread} unread`];
  if (!vm.items.length) lines.push('  (no notifications)');
  for (const i of vm.items) lines.push(`  ${i.unread ? '*' : '-'} ${i.title} · ${i.object}`);
  if (vm.unread) lines.push('actions: open, mark read, mark all read');
  return lines.join('\n');
}

/** Text form of a search across the app (faz-16/02). */
export function renderSearch(vm: SearchViewModel): string {
  const n = vm.groups.reduce((s, g) => s + g.total, 0);
  const lines = [`[search "${vm.q}"] ${n} in ${vm.groups.length} object(s)`];
  if (!vm.groups.length) lines.push(`  (${vm.empty})`);
  for (const g of vm.groups) {
    lines.push(`${g.label} (${g.total})`);
    // Record ids are left out: the text stays the same across databases.
    for (const h of g.hits) lines.push(`  ${h.title}${h.sub ? ` · ${h.sub}` : ''}`);
    if (g.more) lines.push(`  ${g.more.text} → ${g.more.href}`);
  }
  return lines.join('\n');
}

/** Text form of an object's deleted records (faz-21/02b). */
export function renderDeleted(vm: DeletedViewModel): string {
  const lines = [`[deleted] ${vm.title} · ${vm.total}`, vm.keep];
  if (!vm.rows.length) lines.push(`  (${vm.empty})`);
  for (const r of vm.rows) lines.push(`  ${[r.title, ...r.facts, r.gone].join(' · ')}`);
  if (vm.rows.length) lines.push('actions: restore');
  return lines.join('\n');
}

/** Text form of the records that come back (faz-23/03). */
export function renderRepeats(vm: RepeatsViewModel): string {
  const lines = [`[repeats] ${vm.title} · ${vm.rows.length}`, vm.note];
  if (!vm.rows.length) lines.push(`  (${vm.empty})`);
  for (const r of vm.rows) {
    lines.push(`  ${r.title}`, `    ${r.when}`, `    ${r.how}`);
    if (r.problem) lines.push(`    ! ${r.problem}`);
  }
  if (vm.rows.length && vm.canEnd) lines.push('actions: end');
  return lines.join('\n');
}

/** Text form of the drafts on the device (faz-24/04). */
export function renderDrafts(vm: DraftsViewModel): string {
  const lines = [`[drafts] ${vm.title} · ${vm.rows.length}`, vm.rows.length ? vm.note : vm.empty];
  for (const r of vm.rows)
    lines.push(`  ${r.title} · ${r.at}`, ...r.problems.map((x) => `    ! ${x}`));
  if (vm.rows.length) lines.push('actions: open, send, discard');
  return lines.join('\n');
}

const watchLine = (w: WatchModel) =>
  `  ${w.open ? w.tone : 'well again'}: ${w.title}: ${w.value} · ${w.when}${w.silenced ? ` · ${w.silenced}` : ''}`;

/** Text form of the my-work screen (faz-17/03). */
export function renderWork(vm: WorkViewModel): string {
  const lines = [
    `[work] ${vm.title} · assignments ${vm.assignments.length}${vm.overdue ? ` (${vm.overdue} overdue)` : ''}${vm.approvals.length ? ` · approvals ${vm.approvals.length}` : ''} · proposals ${vm.proposals.length}${vm.watches.length ? ` · past their limit ${vm.watches.length}` : ''}${vm.more ? ' · more' : ''}`,
  ];
  if (!vm.assignments.length && !vm.proposals.length && !vm.approvals.length && !vm.watches.length)
    lines.push(`  (${vm.empty})`);
  for (const a of vm.assignments)
    lines.push(`  ${a.title}${a.due ? ` · due ${a.due}` : ''}${a.overdue ? ' · overdue' : ''}`);
  for (const a of vm.approvals) {
    const ways = a.buttons.map((b) => `[${b.label}]`).join(' ');
    lines.push(`  approval: ${a.title} · ${ways || a.what}`);
    if (a.facts.length)
      lines.push(`    ${a.facts.map((f) => `${f.label}: ${f.text}`).join(' · ')}`);
  }
  for (const w of vm.watches) lines.push(watchLine(w));
  for (const p of vm.proposals) lines.push(...proposalLines(p));
  if (vm.away) lines.push(`  away: ${vm.away}`);
  for (const x of vm.standing) lines.push(`  ${x}`);
  const actions = [
    ...(vm.assignments.length ? ['mark done'] : []),
    ...(vm.watches.length ? ['silence for a time, tell again'] : []),
    ...(vm.proposals.length ? ['approve, reject (note)'] : []),
  ];
  if (actions.length) lines.push(`actions: ${actions.join(', ')}`);
  return lines.join('\n');
}

/** Text form of the agent proposals screen (faz-15/05b). */
export function renderProposals(vm: ProposalsViewModel): string {
  const lines = [`[proposals] ${vm.title} · ${vm.decided ? 'decided' : 'open'} ${vm.items.length}`];
  if (!vm.items.length) lines.push(`  (${vm.empty})`);
  for (const p of vm.items) lines.push(...proposalLines(p));
  if (!vm.decided && vm.items.length) lines.push('actions: approve, reject (note)');
  return lines.join('\n');
}

/** Text form of the people screen (faz-20/02b); never a link's secret. */
export function renderPeople(vm: PeopleViewModel): string {
  const cols = vm.columns.map((label, i) => ({
    field: String(i),
    label,
    type: 'text' as const,
    align: 'left' as const,
  }));
  const rows = vm.rows.map((r) => [
    r.name,
    r.email,
    r.roles,
    [r.link ? `${r.statusText} (${r.link})` : r.statusText, r.secondStep]
      .filter(Boolean)
      .join(' · '),
    r.lastSeen,
  ]);
  const actions = ['add person', 'roles', ...(vm.links ? ['new link'] : []), 'history'];
  return [
    `[people] ${vm.title} · ${vm.rows.length}`,
    ...table(cols, rows, '', 60),
    `actions: ${actions.join(', ')}, deactivate, activate`,
  ].join('\n');
}

/** The window that emails a record (faz-25/05). */
export function renderMessage(vm: MessageDraft): string {
  return [
    `[send ${vm.object} ${vm.recordName}] view ${vm.view} · ${vm.lang}`,
    `to: ${vm.to.join(', ') || '—'}`,
    `subject: ${vm.subject}`,
    `attached: ${vm.file}`,
    ...(vm.text ? ['', vm.text] : []),
  ].join('\n');
}

/** An email that goes by itself (faz-28/01b), written for one record. */
export function renderEmail(
  vm: Omit<MessageDraft, 'view' | 'version' | 'file' | 'lang'> & {
    name: string;
    on: string;
    lang: string;
    file?: string;
  },
): string {
  return [
    `[email ${vm.object} ${vm.recordName}] ${vm.name} · ${vm.on} · ${vm.lang}`,
    `to: ${vm.to.join(', ') || '— (no address: nothing is sent)'}`,
    `subject: ${vm.subject}`,
    ...(vm.file ? [`attached: ${vm.file}`] : []),
    '',
    vm.text,
  ].join('\n');
}

/** The person's own account (faz-26/01b); never a secret or a code. */
export function renderAccount(vm: AccountViewModel): string {
  const { step } = vm;
  return [
    `[account] ${vm.title}`,
    vm.person,
    ...(step
      ? [
          `${step.title}: ${[step.state, step.codes].filter(Boolean).join(' · ')}`,
          ...(step.note ? [step.note] : []),
        ]
      : []),
    `[sessions] ${vm.sessions.length}`,
    ...vm.sessions.map((s) =>
      [`- ${s.device}`, ...(s.current ? [`(${s.current})`] : []), `· ${s.text}`].join(' '),
    ),
    `[events] ${vm.events.length}`,
    ...vm.events.map((e) => `- ${e.at} ${e.what}`),
    `actions: ${[...(vm.password ? ['change password'] : []), ...(step?.actions ?? []), 'end session'].join(', ')}`,
  ].join('\n');
}

/** The details of the organisation (faz-25/04). */
export function renderOrganisation(vm: OrganisationViewModel, history?: HistoryCheckModel): string {
  return [
    `[organisation] ${vm.title}`,
    ...vm.rows.map((r) => `${r.label}: ${r.text.replace(/\n/g, ', ') || '—'}`),
    `logo: ${vm.logo ? 'yes' : 'none'}`,
    ...(history
      ? [
          `[history] ${history.title}`,
          `${history.bad ? '!! ' : ''}${history.text}`,
          ...history.rows.map((r) => `- ${r.name} · ${r.what}`),
          ...(history.more ? [history.more] : []),
        ]
      : []),
    'actions: save, choose logo',
  ].join('\n');
}

/** Text form of the integrations screen (faz-11/03b); never a key's secret. */
export function renderIntegrations(vm: IntegrationsViewModel): string {
  const lines = [`[integrations] ${vm.title} · ${vm.rows.length}`];
  if (!vm.rows.length) lines.push(`(${vm.empty})`);
  else {
    const cols = vm.columns.map((label, i) => ({
      field: String(i),
      label,
      type: 'text' as const,
      align: (i === 5 ? 'right' : 'left') as 'left' | 'right',
    }));
    const rows = vm.rows.map((r) => [
      r.name,
      r.roles,
      r.objects,
      r.rate,
      r.lastUsed,
      String(r.uses),
      r.status,
    ]);
    lines.push(...table(cols, rows, '', 48));
    lines.push('actions: new key, revoke');
  }
  return lines.join('\n');
}

/** Text form of a report view (D-108): the grouped table, then the total row. */
export function renderReport(
  vm: ReportViewModel,
  watches: WatchModel[] = [],
  lang: Lang = 'en',
): string {
  const head = [
    `[report ${vm.object}.${vm.view}] ${vm.title} · ${vm.rows.length} ${vm.cross ? 'row' : 'group'}(s)`,
  ];
  if (vm.filter) head.push(`filter ${vm.filter}`);
  if (vm.chart) head.push(`chart ${vm.chart}`);
  if (vm.cross) head.push(`across ${vm.cross.label}`);
  const lines = [head.join(' · ')];
  const cells = vm.rows.map((r) => signedCells(vm, r));
  // Each first-level group with its subtotal below it, where it has one.
  const rows = vm.sections
    ? vm.sections.flatMap((s) => {
        const own = s.rows.map((i) => cells[i]!);
        if (!s.subtotal.some(Boolean)) return own;
        const lead = Array.from({ length: vm.groups - 1 }, () => '');
        return [...own, [`${vm.totalLabel}: ${s.label}`, ...lead, ...s.subtotal]];
      })
    : cells;
  if (vm.totals) {
    const lead = Array.from({ length: vm.groups }, (_, i) => (i === 0 ? vm.totalLabel : ''));
    rows.push(vm.groups ? [...lead, ...vm.totals] : vm.totals);
  }
  if (!rows.length) lines.push('(no rows)');
  else lines.push(...table(vm.columns, rows));
  if (vm.truncated) lines.push(`(only the first ${vm.rows.length} groups are shown)`);
  if (vm.note) lines.push(`(${vm.note})`);
  if (vm.footer) lines.push(`on paper: ${label(vm.footer, lang)}`);
  if (vm.sign) lines.push(`to sign: ${vm.sign.join(' | ')}`);
  for (const w of watches) lines.push(watchLine(w));
  // Its numbers are not those of the table.
  if (vm.chartModel && (vm.chart === 'funnel' || vm.chart === 'scatter'))
    dashboardBlock(lines, vm.chartModel, { now: Date.now(), lang: 'en' });
  return lines.join('\n');
}

/** What stands on a label (D-319), and what found no room there. */
function labelLines(vm: PrintViewModel): string[] {
  const label = vm.label!;
  const { places } = labelPaper(label, 'A4');
  // An address as long as most are, for the size of its code.
  const server = 'https://app.example.com';
  const l = labelLayout(vm, places[0]!, server);
  const mm = (n: number) => Math.round(n * 10) / 10;
  return [
    `label ${mm(places[0]!.width)} x ${mm(places[0]!.height)} mm${'sheet' in label ? `, ${places.length} on a sheet of A4` : ''} · ${mm(l.font)} pt`,
    ...l.lines.map((x) => (x.bold ? `# ${x.text}` : x.text)),
    ...(l.code
      ? [
          `code ${mm(l.code.width)} x ${mm(l.code.height)} mm: ${l.code.shape.text.replace(server, '<address of the server>')}`,
        ]
      : []),
    ...(l.codeCut ? ['(no code: the label is too small for one a reader can read)'] : []),
    ...(l.cut.length ? [`(no room for: ${l.cut.join(' · ')})`] : []),
  ];
}

/** Text form of a print document (D-111): header, sections, child tables, totals, footer. */
export function renderPrint(vm: PrintViewModel): string {
  const pair = (i: PrintItem) =>
    `${i.label}: ${i.text || '—'}${i.drawn ? ` [${i.drawn.kind}]` : ''}`;
  const lines = [
    `[print ${vm.object} ${vm.recordName}] ${vm.view ? `view ${vm.view}` : 'default format'} · ${vm.lang}`,
  ];
  if (vm.label) return [...lines, ...labelLines(vm)].join('\n');
  if (vm.draft) lines.push(`across every page: ${t('print.draft', vm.lang)}`);
  if (vm.company)
    lines.push(
      [
        vm.company.name,
        vm.company.address?.replace(/\n/g, ', '),
        vm.company.logo && `logo ${vm.company.logo}`,
        vm.company.ownLogo && 'logo of the organisation',
      ]
        .filter(Boolean)
        .join(' · '),
    );
  lines.push(`# ${vm.title} ${vm.recordName}${vm.subtitle ? ` — ${vm.subtitle}` : ''}`);
  if (vm.drawn) lines.push(`code ${vm.drawn.kind}: ${vm.drawn.text}`);
  if (vm.header.length) lines.push(vm.header.map(pair).join(' · '));
  for (const s of vm.sections) {
    if (s.label) lines.push(`-- ${s.label} --`);
    lines.push(...s.items.map(pair));
  }
  for (const t of vm.tables) {
    lines.push(`-- ${t.label} (${t.rows.length}) --`);
    if (t.rows.length) lines.push(...table(t.columns, t.rows));
  }
  if (vm.totals.length) lines.push(...vm.totals.map((i) => `${i.label}: ${i.text || '—'}`));
  if (vm.footer) lines.push('', vm.footer);
  if (vm.company?.foot?.length) lines.push('', `foot: ${vm.company.foot.join(' · ')}`);
  return lines.join('\n');
}
