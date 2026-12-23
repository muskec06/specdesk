// SPDX-License-Identifier: AGPL-3.0-or-later
import { can, searchFields, type Field, type ObjectDef } from '@specdesk/spec/browser';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type RowSelectionState,
} from '@tanstack/react-table';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { Badge, EmptyState, ErrorState } from '../components/feedback.js';
import { Icon } from '../components/icon.js';
import { Checkbox, Input, NativeSelect } from '../components/fields.js';
import { label, t, type Lang } from '../i18n.js';
import {
  addFilter,
  assignedToMe,
  dynamicText,
  filterableFields,
  operatorsFor,
  pageQuery,
  parseFilters,
  removeFilter,
  searchOf,
  setSearch,
  sortOf,
  toggleAssigned,
  setSort,
  toggleSort,
  type Filter,
  type FilterOp,
  withDefaults,
} from '../model/filters.js';
import { SourceError, type ViewColumn } from '../model/source.js';
import {
  findView,
  listQuery,
  listViews,
  loadListView,
  type Cell,
  type Column,
  type ListDraft,
  type ListViewModel,
  type ViewTab,
} from '../model/views.js';
import { WidgetView } from './component-view.js';
import { useApp } from './context.js';
import { ImportDialog } from './import-dialog.js';
import { FileThumb } from './file-field.js';
import { Picks } from '../components/picks.js';
import { usePhone } from './phone.js';
import { CellText } from './cell-text.js';
import { RecordCards } from './record-cards.js';
import { ColumnChooser, ResizeHandle } from './columns.js';
import { BulkBar, SavedFilters } from './list-tools.js';

type Row = ListViewModel['rows'][number];

/** Whether a key press belongs to a text field or dialog rather than the page. */
function typing(e: globalThis.KeyboardEvent): boolean {
  const el = e.target as HTMLElement | null;
  if (!el || e.ctrlKey || e.metaKey || e.altKey) return true;
  if (el.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return true;
  return document.querySelector('[role="dialog"]') !== null;
}

function valueText(field: Field | undefined, f: Filter, lang: Lang): string {
  if (f.op === 'null') return '';
  if (field?.type === 'bool') return t(f.value === 'true' ? 'value.yes' : 'value.no', lang);
  if (field?.options) {
    return f.value
      .split(',')
      .map((v) => {
        const o = field.options?.find((x) => x.value === v);
        return o ? label(o.label, lang) : v;
      })
      .join(', ');
  }
  return f.value
    .split(',')
    .map((v) => dynamicText(v, lang))
    .join(', ');
}

/**
 * Search box of a list (faz-16/01b): `q=` in the URL after a short pause; `/` focuses it,
 * Enter searches at once, Esc clears it.
 */
export function SearchBox({
  query,
  onChange,
}: {
  query: string;
  onChange: (query: string) => void;
}) {
  const { lang } = useApp();
  const current = searchOf(query);
  const [text, setText] = useState(current);
  const ref = useRef<HTMLInputElement>(null);
  const latest = useRef({ query, onChange });
  latest.current = { query, onChange };
  useEffect(() => setText(current), [current]);
  useEffect(() => {
    if (text.trim() === current.trim()) return;
    const id = setTimeout(
      () => latest.current.onChange(setSearch(latest.current.query, text)),
      250,
    );
    return () => clearTimeout(id);
  }, [text, current]);
  useLayoutEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === '/' && !typing(e)) {
        e.preventDefault();
        ref.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <span className="relative w-56 max-sm:w-full">
      <Icon name="search" className="absolute top-1/2 left-2.5 -translate-y-1/2 text-muted" />
      <Input
        ref={ref}
        type="search"
        role="searchbox"
        className="h-8! pl-8 touch:h-11!"
        value={text}
        placeholder={t('list.search', lang)}
        aria-label={t('list.search', lang)}
        aria-keyshortcuts="/"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onChange(setSearch(query, text));
          } else if (e.key === 'Escape' && text) {
            e.preventDefault();
            setText('');
            onChange(setSearch(query, ''));
          }
        }}
      />
    </span>
  );
}

export function FilterBar({
  def,
  query,
  onChange,
}: {
  def: ObjectDef;
  query: string;
  onChange: (query: string) => void;
}) {
  const { lang } = useApp();
  const fields = filterableFields(def);
  const filters = parseFilters(query);
  const [adding, setAdding] = useState(false);
  const [field, setField] = useState(fields[0]?.name ?? '');
  const def0 = fields.find((f) => f.name === field);
  const ops = def0 ? operatorsFor(def0.type) : [];
  const [op, setOp] = useState<FilterOp>(ops[0] ?? 'eq');
  const [value, setValue] = useState('');
  const [many, setMany] = useState<string[]>([]);
  const several = op === 'in' || op === 'has';

  const pickField = (name: string) => {
    setField(name);
    const f = fields.find((x) => x.name === name);
    setOp(f ? (operatorsFor(f.type)[0] ?? 'eq') : 'eq');
    setValue('');
    setMany([]);
  };
  const pickOp = (next: FilterOp) => {
    setOp(next);
    setValue(next === 'null' || def0?.type === 'bool' ? 'true' : '');
    setMany([]);
  };
  const raw = (): string => {
    if (several) return many.join(',');
    if (def0?.type === 'datetime' && value) {
      const d = new Date(value);
      return Number.isNaN(d.getTime()) ? value : d.toISOString();
    }
    return value.trim();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = raw();
    if (!def0 || !v) return;
    onChange(addFilter(query, { field: def0.name, op, value: v }));
    setAdding(false);
    setValue('');
    setMany([]);
  };

  const yesNo = (
    <NativeSelect
      aria-label={t('list.value', lang)}
      value={value || 'true'}
      onChange={(e) => setValue(e.target.value)}
    >
      <option value="true">{t('value.yes', lang)}</option>
      <option value="false">{t('value.no', lang)}</option>
    </NativeSelect>
  );
  let editor;
  if (op === 'null' || def0?.type === 'bool') editor = yesNo;
  else if (def0?.options && several)
    editor = (
      <Picks
        name={t('list.value', lang)}
        options={def0.options.map((o) => ({ value: o.value, label: label(o.label, lang) }))}
        value={many}
        onChange={setMany}
      />
    );
  else if (def0?.options) {
    editor = (
      <NativeSelect
        aria-label={t('list.value', lang)}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      >
        <option value="">{t('select.placeholder', lang)}</option>
        {def0.options.map((o) => (
          <option key={o.value} value={o.value}>
            {label(o.label, lang)}
          </option>
        ))}
      </NativeSelect>
    );
  } else {
    const type =
      def0?.type === 'date'
        ? 'date'
        : def0?.type === 'datetime'
          ? 'datetime-local'
          : ['int', 'decimal', 'money'].includes(def0?.type ?? '')
            ? 'number'
            : 'text';
    editor = (
      <Input
        aria-label={t('list.value', lang)}
        className="w-48"
        type={type}
        step={type === 'number' ? 'any' : undefined}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
    );
  }

  return (
    <div
      className="flex flex-wrap items-center gap-2"
      aria-label={t('list.filter', lang)}
      role="group"
    >
      {filters.map((f, i) => {
        const fd = def.fields.find((x) => x.name === f.field);
        const name = fd ? label(fd.label, lang) : f.field;
        const chip =
          f.op === 'null'
            ? `${name} ${t(f.value === 'false' ? 'op.notnull' : 'op.null', lang)}`
            : `${name} ${t(`op.${f.op}`, lang)} ${valueText(fd, f, lang)}`;
        return (
          <span
            key={`${i}-${f.field}`}
            className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-xs text-accent touch:py-2.5 touch:text-sm"
          >
            {chip}
            <button
              type="button"
              className="sd-tap rounded-full p-0.5 hover:bg-surface"
              aria-label={t('list.removeFilter', lang, { filter: chip })}
              onClick={() => onChange(removeFilter(query, i))}
            >
              <Icon name="close" className="h-3 w-3" />
            </button>
          </span>
        );
      })}
      {filters.length > 1 ? (
        <Button size="sm" variant="ghost" onClick={() => onChange(removeFilter(query))}>
          {t('list.clearFilters', lang)}
        </Button>
      ) : null}
      {fields.length === 0 ? null : adding ? (
        <form
          className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:*:w-full"
          aria-label={t('list.addFilter', lang)}
          onSubmit={submit}
        >
          <NativeSelect
            aria-label={t('list.field', lang)}
            value={field}
            onChange={(e) => pickField(e.target.value)}
          >
            {fields.map((f) => (
              <option key={f.name} value={f.name}>
                {label(f.label, lang)}
              </option>
            ))}
          </NativeSelect>
          <NativeSelect
            aria-label={t('list.operator', lang)}
            value={op}
            onChange={(e) => pickOp(e.target.value as FilterOp)}
          >
            {ops.map((o) => (
              <option key={o} value={o}>
                {t(`op.${o}`, lang)}
              </option>
            ))}
          </NativeSelect>
          {editor}
          <Button size="sm" type="submit" variant="primary">
            {t('list.apply', lang)}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
            {t('action.cancel', lang)}
          </Button>
        </form>
      ) : (
        <Button size="sm" variant="ghost" icon="filter" onClick={() => setAdding(true)}>
          {t('list.addFilter', lang)}
        </Button>
      )}
    </div>
  );
}

/** A list of values has no order (the API refuses it too). */
const sortable = (c: Column) => c.type !== 'multiselect';

function CellView({
  column,
  cell,
  first,
  href,
  object,
  id,
}: {
  column: Column;
  cell: Cell;
  first: boolean;
  href: string;
  object: string;
  id: string;
}) {
  const { lang } = useApp();
  if (column.type === 'attachment' && !first && cell.value)
    return (
      <FileThumb
        object={object}
        id={id}
        field={column.field}
        value={cell.value}
        text={cell.text}
        lang={lang}
      />
    );
  if (first) {
    return (
      <Link to={href} className="font-medium text-accent hover:underline" tabIndex={-1}>
        {cell.text || '—'}
      </Link>
    );
  }
  if (cell.widget)
    return (
      <WidgetView
        name={cell.widget.name}
        object={object}
        field={column.field}
        value={cell.value}
        record={cell.widget.record}
        text={cell.text}
      />
    );
  if (cell.href) {
    return (
      <Link
        to={cell.href}
        className="hover:underline"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        {cell.text}
      </Link>
    );
  }
  if (column.type === 'select' && cell.text)
    return <Badge tone={cell.tone ?? 'neutral'}>{cell.text}</Badge>;
  return <CellText cell={cell} />;
}

function Skeleton() {
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-2">
      <span className="sr-only">{t('state.loading')}</span>
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="h-row animate-pulse rounded-sd-sm bg-surface-2" />
      ))}
    </div>
  );
}

/** Links between the list-like views of an object (shown when there is more than one). */
export function ViewTabs({ tabs }: { tabs: ViewTab[] }) {
  const { lang } = useApp();
  const row = useRef<HTMLElement>(null);
  const path = useLocation().pathname;
  // In a narrow window the row scrolls: show the open view's tab, not only the first ones.
  useEffect(() => {
    const el = row.current;
    const tab = el?.querySelector<HTMLElement>('[aria-current="page"]');
    if (el && tab) el.scrollLeft = tab.offsetLeft - (el.clientWidth - tab.offsetWidth) / 2;
  }, [path, tabs.length]);
  if (tabs.length < 2) return null;
  return (
    <nav
      ref={row}
      aria-label={t('view.tabs', lang)}
      className="relative flex gap-1 overflow-x-auto border-b border-border"
    >
      {tabs.map((tab) => (
        <NavLink
          key={tab.name}
          to={tab.href}
          end
          className={({ isActive }) =>
            cn(
              '-mb-px inline-flex min-w-11 shrink-0 items-center justify-center border-b-2 px-3 py-1.5 text-sm whitespace-nowrap touch:min-h-11',
              isActive
                ? 'border-accent text-accent'
                : 'border-transparent text-muted hover:text-text',
            )
          }
        >
          {tab.label}
        </NavLink>
      ))}
    </nav>
  );
}

/** The default list of an object (D-043): filter bar, sortable table, paging; state in the URL. */
export function ListPage({ def, view = 'list' }: { def: ObjectDef; view?: string }) {
  const { model, source, me, lang } = useApp();
  const phone = usePhone();
  /** A phone shows the lesser list tools only when asked. */
  const [tools, setTools] = useState(false);
  const object = def.name;
  const location = useLocation();
  const navigate = useNavigate();
  const query = location.search.replace(/^\?/, '');
  const go = (next: string) => void navigate({ search: next ? `?${next}` : '' });
  const configured = findView(model, object, view);
  const viewSort = configured?.type === 'list' ? configured.sort : undefined;
  /** The user's query with the view's default sort: what the headers show and toggle. */
  const sorted = withDefaults(query, viewSort ? { sort: viewSort } : {});
  const tabs = listViews(model, object, lang);
  const canCreate = can(def, me.roles, 'create');
  const [importing, setImporting] = useState(false);
  const create = () => void navigate(`/${object}/new`);

  /** Columns and density changed on screen, not saved yet (faz-16/03b). */
  const [draft, setDraft] = useState<ListDraft>({});
  useEffect(() => setDraft({}), [object, query]);
  const shape = draft.columns?.map((c) => c.field).join(',') ?? '';
  const q = useQuery({
    // Widths are left out: resizing a column does not reload the rows.
    queryKey: ['list', object, view, query, lang, me.roles.join(','), shape, draft.density ?? ''],
    queryFn: () =>
      loadListView(
        source,
        model,
        object,
        query,
        { lang, roles: me.roles, userId: me.user.id },
        view,
        draft,
      ),
    placeholderData: keepPreviousData,
  });
  const vm = q.data;
  const widthOf = (field: string): number | undefined =>
    draft.columns?.find((c) => c.field === field)?.width ??
    vm?.columns.find((c) => c.field === field)?.width;
  const layout = (): ViewColumn[] =>
    draft.columns ??
    (vm?.columns ?? []).map((c) =>
      c.width ? { field: c.field, width: c.width } : { field: c.field },
    );
  const setWidth = (field: string, width: number) =>
    setDraft((d) => ({
      ...d,
      columns: (d.columns ?? layout()).map((c) => (c.field === field ? { ...c, width } : c)),
    }));
  const headRefs = useRef<Record<string, HTMLTableCellElement | null>>({});
  const pad =
    vm?.density === 'compact' ? 'py-0.5' : vm?.density === 'comfortable' ? 'py-2.5' : 'py-1.5';

  const [selection, setSelection] = useState<RowSelectionState>({});
  const [focus, setFocus] = useState(0);
  const rowRefs = useRef<(HTMLTableRowElement | null)[]>([]);
  useEffect(() => {
    setSelection({});
    setFocus(0);
  }, [query]);

  // `n` anywhere on the page (outside fields and dialogs) creates a record.
  useLayoutEffect(() => {
    if (!canCreate) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.key === 'n' || e.key === 'N') && !typing(e)) {
        e.preventDefault();
        void navigate(`/${object}/new`);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canCreate, navigate, object]);

  const columns = useMemo<ColumnDef<Row>[]>(() => {
    if (!vm) return [];
    return [
      {
        id: '_select',
        header: ({ table }) => (
          <Checkbox
            aria-label={t('list.selectAll', lang)}
            checked={table.getIsAllRowsSelected()}
            onCheckedChange={(v) => table.toggleAllRowsSelected(v)}
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            aria-label={t('list.selectRow', lang, { name: row.original.cells[0]?.text ?? '' })}
            checked={row.getIsSelected()}
            onCheckedChange={(v) => row.toggleSelected(v)}
          />
        ),
      },
      ...vm.columns.map((c, i): ColumnDef<Row> => ({
        id: c.field,
        header: c.label,
        cell: ({ row }) => (
          <CellView
            column={c}
            cell={row.original.cells[i]!}
            first={i === 0}
            href={row.original.href}
            object={vm.object}
            id={row.original.id}
          />
        ),
      })),
    ];
  }, [vm, lang]);

  const table = useReactTable({
    data: vm?.rows ?? [],
    columns,
    getRowId: (r) => r.id,
    getCoreRowModel: getCoreRowModel(),
    state: { rowSelection: selection },
    onRowSelectionChange: setSelection,
    enableRowSelection: true,
  });

  const move = (to: number) => {
    const n = vm?.rows.length ?? 0;
    if (!n) return;
    const next = Math.max(0, Math.min(n - 1, to));
    setFocus(next);
    rowRefs.current[next]?.focus();
  };
  const onRowKey = (e: KeyboardEvent<HTMLTableRowElement>, i: number, row: Row) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'ArrowDown') move(i + 1);
    else if (e.key === 'ArrowUp') move(i - 1);
    else if (e.key === 'Home') move(0);
    else if (e.key === 'End') move(Number.MAX_SAFE_INTEGER);
    else if (e.key === 'Enter') void navigate(row.href);
    else if (e.key === ' ') table.getRow(row.id).toggleSelected();
    else return;
    e.preventDefault();
  };

  const selected = Object.keys(selection).length;
  /** Sorting without column headers (phone); of several keys the first one shows. */
  const sortKey = new URLSearchParams(sorted).get('sort')?.split(',')[0] ?? '';
  const sort = (vm?.columns ?? []).filter(sortable).flatMap((c) =>
    (['asc', 'desc'] as const).map((dir) => ({
      key: dir === 'asc' ? c.field : `-${c.field}`,
      text: `${c.label} ${dir === 'asc' ? '↑' : '↓'}`,
    })),
  );
  const filtered = parseFilters(query).length > 0 || searchOf(query) !== '';
  let body;
  if (q.isPending) body = <Skeleton />;
  else if (q.isError) {
    const e = q.error;
    body = (
      <ErrorState
        lang={lang}
        lines={e instanceof SourceError ? e.lines() : [e.message]}
        onRetry={() => void q.refetch()}
      />
    );
  } else if (vm && vm.total === 0 && vm.offset === 0) {
    body = filtered ? (
      <EmptyState
        lang={lang}
        title={t('list.noMatch', lang)}
        action={
          <Button size="sm" onClick={() => go(setSearch(removeFilter(query), ''))}>
            {t('list.clearFilters', lang)}
          </Button>
        }
      />
    ) : (
      <EmptyState
        lang={lang}
        action={
          canCreate ? (
            <Button size="sm" variant="primary" onClick={create}>
              {t('form.new', lang, { object: label(def.label, lang) })}
            </Button>
          ) : undefined
        }
      />
    );
  } else if (vm) {
    const from = vm.rows.length ? vm.offset + 1 : 0;
    const to = vm.offset + vm.rows.length;
    const cards = (
      <>
        {selected ? (
          <label className="flex min-h-11 items-center gap-3 px-3 text-sm">
            <Checkbox
              aria-label={t('list.selectAll', lang)}
              checked={table.getIsAllRowsSelected()}
              onCheckedChange={(v) => table.toggleAllRowsSelected(v)}
            />
            <span aria-hidden>{t('list.selectAll', lang)}</span>
          </label>
        ) : null}
        <RecordCards
          label={vm.title}
          columns={vm.columns}
          rows={vm.rows}
          className={cn(
            'rounded-sd border border-border bg-surface px-3',
            q.isPlaceholderData && 'opacity-60',
          )}
          lead={(r) => (
            <Checkbox
              aria-label={t('list.selectRow', lang, { name: r.cells[0]?.text ?? '' })}
              checked={selection[r.id] === true}
              onCheckedChange={(v) => table.getRow(r.id).toggleSelected(v)}
            />
          )}
          value={(r, c, cell) =>
            cell.widget || c.type === 'attachment' ? (
              <CellView
                column={c}
                cell={cell}
                first={false}
                href={r.href}
                object={vm.object}
                id={r.id}
              />
            ) : undefined
          }
        />
      </>
    );
    body = (
      <>
        {phone ? (
          cards
        ) : (
          <div
            className={cn(
              // relative: screen-reader-only text in cells stays inside the scroll box.
              'relative overflow-x-auto rounded-sd border border-border bg-surface',
              q.isPlaceholderData && 'opacity-60',
            )}
          >
            <table
              className={cn(
                'w-full border-collapse',
                vm.density === 'compact' ? 'text-xs' : 'text-sm',
              )}
              aria-label={vm.title}
              data-density={vm.density}
            >
              <thead className="bg-surface-2 text-left text-xs text-muted">
                {table.getHeaderGroups().map((hg) => (
                  <tr key={hg.id}>
                    {hg.headers.map((h) => {
                      if (h.id === '_select') {
                        return (
                          <th key={h.id} className="w-8 px-pad py-2">
                            {flexRender(h.column.columnDef.header, h.getContext())}
                          </th>
                        );
                      }
                      const c = vm.columns.find((x) => x.field === h.id)!;
                      const dir = sortOf(sorted, c.field);
                      const width = widthOf(c.field);
                      return (
                        <th
                          key={h.id}
                          ref={(el) => {
                            headRefs.current[c.field] = el;
                          }}
                          style={width ? { width, minWidth: width, maxWidth: width } : undefined}
                          className={cn(
                            'relative px-pad py-2 font-medium whitespace-nowrap',
                            c.align === 'right' && 'text-right',
                          )}
                          aria-sort={
                            dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : undefined
                          }
                        >
                          <button
                            type="button"
                            className="inline-flex items-center gap-1 enabled:hover:text-text"
                            disabled={!sortable(c)}
                            onClick={() => go(toggleSort(sorted, c.field, !viewSort))}
                          >
                            {c.label}
                            <span aria-hidden>
                              {dir === 'asc' ? '↑' : dir === 'desc' ? '↓' : ''}
                            </span>
                          </button>
                          <ResizeHandle
                            name={c.label}
                            width={() =>
                              widthOf(c.field) ??
                              headRefs.current[c.field]?.getBoundingClientRect().width ??
                              0
                            }
                            onWidth={(px) => setWidth(c.field, px)}
                          />
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody>
                {table.getRowModel().rows.map((r, i) => (
                  <tr
                    key={r.id}
                    ref={(el) => {
                      rowRefs.current[i] = el;
                    }}
                    tabIndex={i === focus ? 0 : -1}
                    aria-selected={r.getIsSelected()}
                    className="cursor-pointer border-t border-border hover:bg-surface-2 focus:bg-accent-soft focus:outline-none"
                    onFocus={() => setFocus(i)}
                    onKeyDown={(e) => onRowKey(e, i, r.original)}
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest('button, a, [role="checkbox"]')) return;
                      void navigate(r.original.href);
                    }}
                  >
                    {r.getVisibleCells().map((cell) => {
                      const c = vm.columns.find((x) => x.field === cell.column.id);
                      const width = c && widthOf(c.field);
                      return (
                        <td
                          key={cell.id}
                          style={width ? { maxWidth: width } : undefined}
                          className={cn(
                            'px-pad whitespace-nowrap',
                            pad,
                            !!width && 'overflow-hidden text-ellipsis',
                            c?.align === 'right' && 'text-right tabular-nums',
                          )}
                          onClick={
                            cell.column.id === '_select' ? (e) => e.stopPropagation() : undefined
                          }
                        >
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex items-center gap-2 text-sm text-muted">
          {selected ? null : <span className="hidden sm:inline">{t('list.keys', lang)}</span>}
          <nav
            className="ml-auto flex items-center gap-2"
            aria-label={t('list.range', lang, { from, to, total: vm.total })}
          >
            <span>{t('list.range', lang, { from, to, total: vm.total })}</span>
            <Button
              size="sm"
              variant="ghost"
              aria-label={t('list.prev', lang)}
              disabled={vm.offset === 0}
              onClick={() => go(pageQuery(query, Math.max(0, vm.offset - vm.limit)))}
            >
              <Icon name="chevron_left" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label={t('list.next', lang)}
              disabled={to >= vm.total}
              onClick={() => go(pageQuery(query, vm.offset + vm.limit))}
            >
              <Icon name="chevron_right" />
            </Button>
          </nav>
        </div>
      </>
    );
  }

  return (
    <section className="flex flex-col gap-3">
      <header className="flex items-center gap-2">
        <h1 className="text-xl font-semibold">{label(def.label, lang)}</h1>
        {vm ? <span className="text-sm text-muted">{vm.total}</span> : null}
        {canCreate ? (
          <Button
            className="ml-auto"
            variant="primary"
            icon="plus"
            onClick={create}
            aria-keyshortcuts="N"
          >
            {t('action.create', lang)}
          </Button>
        ) : null}
      </header>
      <ViewTabs tabs={tabs} />
      <div className="flex flex-wrap items-start gap-2">
        {searchFields(def).length ? <SearchBox query={query} onChange={go} /> : null}
        <div className="flex-1 has-[form]:max-sm:basis-full">
          <FilterBar def={def} query={query} onChange={go} />
        </div>
        {phone && vm ? (
          <NativeSelect
            aria-label={t('list.sort', lang)}
            className="max-w-40"
            value={sort.some((x) => x.key === sortKey) ? sortKey : ''}
            onChange={(e) => go(setSort(query, e.target.value))}
          >
            <option value="">{t('list.sort', lang)}</option>
            {sort.map((x) => (
              <option key={x.key} value={x.key}>
                {x.text}
              </option>
            ))}
          </NativeSelect>
        ) : null}
        <Button
          size="sm"
          icon="more"
          className="sm:hidden"
          aria-label={t('list.tools', lang)}
          aria-expanded={tools}
          onClick={() => setTools((o) => !o)}
        />
        <div
          className={cn(
            'contents',
            tools ? 'max-sm:flex max-sm:w-full max-sm:flex-wrap max-sm:gap-2' : 'max-sm:hidden',
          )}
        >
          {source.assignments ? (
            <Button
              size="sm"
              variant="secondary"
              icon="assigned"
              className={
                assignedToMe(query) ? 'border-accent bg-accent-soft text-accent' : undefined
              }
              aria-pressed={assignedToMe(query)}
              onClick={() => go(toggleAssigned(query))}
            >
              {t('assign.mine', lang)}
            </Button>
          ) : null}
          {vm ? (
            <ColumnChooser
              def={def}
              columns={layout()}
              density={draft.density ?? vm.density}
              onChange={(d) => setDraft(d)}
            />
          ) : null}
          {vm ? (
            <SavedFilters
              object={object}
              vm={vm}
              query={query}
              draft={draft}
              onApply={go}
              onReset={() => setDraft({})}
            />
          ) : null}
          {vm && source.exportUrl ? (
            <Button asChild size="sm" variant="secondary">
              <a
                href={source.exportUrl(object, listQuery(model, object, query, view), {
                  format: 'csv',
                  columns: vm.columns
                    .map((c) => c.field)
                    .filter((n) => def.fields.some((f) => f.name === n && f.type !== 'table')),
                  lang,
                })}
                download
              >
                <Icon name="download" />
                {t('list.export', lang)}
              </a>
            </Button>
          ) : null}
          {canCreate && source.importCsv ? (
            <>
              <Button
                size="sm"
                variant="secondary"
                icon="upload"
                onClick={() => setImporting(true)}
              >
                {t('import.open', lang)}
              </Button>
              <ImportDialog def={def} open={importing} onOpenChange={setImporting} />
            </>
          ) : null}
        </div>
      </div>
      {vm ? (
        <BulkBar def={def} vm={vm} ids={Object.keys(selection)} onDone={() => setSelection({})} />
      ) : null}
      {body}
    </section>
  );
}
