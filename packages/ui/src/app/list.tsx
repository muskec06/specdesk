// SPDX-License-Identifier: AGPL-3.0-or-later
import { formatValue } from '../model/format.js';
import { clockValue } from '../model/clock.js';
import { useZone } from './zone.js';
import { can, searchFields, type Field, type ObjectDef } from '@specdesk/spec/browser';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { DropdownMenu } from '../components/overlays.js';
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
import { type ViewColumn } from '../model/source.js';
import {
  fieldOf,
  copyHref,
  findView,
  listQuery,
  listViews,
  loadListView,
  loadTitles,
  type ListGroupModel,
  type Cell,
  type Column,
  type ListDraft,
  type ListViewModel,
  type ViewTab,
} from '../model/views.js';
import { WidgetView } from './component-view.js';
import { useApp } from './context.js';
import { lazyPage } from './lazy-page.js';
import { FileThumb } from './file-field.js';
import { Picks } from '../components/picks.js';
import { usePhone } from './phone.js';
import { CellText } from './cell-text.js';
import { RecordCards } from './record-cards.js';
import { CardFoot, ListFoot, SumCells } from './sums.js';
import { ColumnChooser, ResizeHandle } from './columns.js';
import { typing } from './keys.js';
import { SavedFilters } from './list-tools.js';
import { sayProblems } from '../model/say-error.js';

export const BulkBar = lazyPage(() => import('./bulk-bar.js').then((m) => m.BulkBar), 'nothing');
const ListEditing = lazyPage(
  () => import('./list-editing.js').then((m) => m.ListEditing),
  'nothing',
);
const ImportDialog = lazyPage(() => import('./import-dialog.js').then((m) => m.ImportDialog));

type Row = ListViewModel['rows'][number];

/** A day without a time: on a datetime it means the whole day (D-246). */
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function valueText(field: Field | undefined, f: Filter, lang: Lang, timeZone = 'UTC'): string {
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
    .map((v) =>
      field?.type === 'datetime' && !DAY.test(v) && !Number.isNaN(Date.parse(v))
        ? formatValue(field, v, { lang, timeZone })
        : field?.type === 'datetime' && DAY.test(v)
          ? formatValue({ ...field, type: 'date' }, v, { lang })
          : dynamicText(v, lang),
    )
    .join(', ');
}

/** The names of the records filters ask for, by id: a tile of a page opens a list with them. */
function useFilterNames(def: ObjectDef, filters: Filter[]): Map<string, string> {
  const { source, model, lang } = useApp();
  const targets = new Map<string, Set<string>>();
  for (const f of filters) {
    const to = f.field === 'id' ? def.name : fieldOf(def, f.field, lang).to;
    if (f.op !== 'eq' || !to || f.value.startsWith('$')) continue;
    targets.set(to, (targets.get(to) ?? new Set()).add(f.value));
  }
  const key = [...targets].map(([to, ids]) => `${to}:${[...ids].join()}`);
  const found = useQuery({
    queryKey: ['filter-names', key],
    enabled: key.length > 0,
    queryFn: () => loadTitles(source, model, targets),
  }).data;
  return new Map([...(found ?? [])].map(([k, title]) => [k.slice(k.indexOf(':') + 1), title]));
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
  const zone = useZone();
  const fields = filterableFields(def);
  const filters = parseFilters(query);
  const names = useFilterNames(def, filters);
  const [adding, setAdding] = useState(false);
  const [field, setField] = useState(fields[0]?.name ?? '');
  const def0 = fields.find((f) => f.name === field);
  const ops = def0 ? operatorsFor(def0.type) : [];
  const [op, setOp] = useState<FilterOp>(ops[0] ?? 'eq');
  const [value, setValue] = useState('');
  const [many, setMany] = useState<string[]>([]);
  const several = op === 'in' || op === 'has';
  /** `is` and `is not` on a time ask for a day: nobody looks for a minute. */
  const wholeDay = def0?.type === 'datetime' && (op === 'eq' || op === 'ne');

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
    if (def0?.type === 'datetime' && !wholeDay) return clockValue(value, zone);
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
      def0?.type === 'date' || wholeDay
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
        const name = label(
          (f.field === 'id' ? def : (fd ?? fieldOf(def, f.field, lang))).label,
          lang,
        );
        const chip =
          f.field === 'replaced_by' && f.op === 'null'
            ? t(f.value === 'false' ? 'amend.only' : 'amend.without', lang)
            : f.op === 'null'
              ? `${name} ${t(f.value === 'false' ? 'op.notnull' : 'op.null', lang)}`
              : `${name} ${t(`op.${f.op}`, lang)} ${names.get(f.value) ?? valueText(fd, f, lang, zone)}`;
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

/** What a group of rows has in common, and how many there are on all pages. */
function GroupHead({ group, sums }: { group: ListGroupModel; sums?: boolean }) {
  const { lang } = useApp();
  return (
    <>
      {group.label}{' '}
      <span className="font-normal text-muted">
        {group.goesOn ? `${t('list.goesOn', lang)} ` : ''}
        {group.count}
        {sums
          ? Object.values(group.totals ?? {})
              .map((x) => ` · ${x}`)
              .join('')
          : ''}
      </span>
    </>
  );
}

/** A list of values has no order, and one over links is not the record's (the API refuses both). */
const sortable = (c: Column) => c.type !== 'multiselect' && !c.field.includes('.');

export function CellView({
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
      <Link
        to={href}
        className="font-semibold text-text hover:text-accent hover:underline"
        tabIndex={-1}
      >
        <CellText cell={{ text: cell.text || '—', mark: cell.mark }} />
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
  const { model, source, me, lang, drafting } = useApp();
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
  const full = drafting?.objects.find((x) => x.name === object);
  /** Also without a network, when it is kept as a draft (faz-24/04). */
  const canAdd = canCreate || (!!full && can(full, me.roles, 'create'));
  const [importing, setImporting] = useState(false);
  const create = () => void navigate(`/${object}/new`);

  /** Columns and density changed on screen, not saved yet (faz-16/03b). */
  const [draft, setDraft] = useState<ListDraft>({});
  useEffect(() => setDraft({}), [object, query]);
  const shape = draft.columns?.map((c) => c.field).join(',') ?? '';
  // Widths are left out: resizing a column does not reload the rows.
  const queryKey = [
    ...['list', object, view, query, lang],
    ...[me.roles.join(','), shape, draft.density ?? ''],
  ];
  const here = queryKey.join('\n');
  /** The list somebody types in: its rows neither move nor go meanwhile. */
  const [held, setHeld] = useState('');
  const table = useRef<HTMLTableElement>(null);
  const q = useQuery({
    queryKey,
    enabled: held !== here,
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
  /** The heading over row `i`, when a group begins there. */
  const heading = (i: number, show: (g: ListGroupModel) => ReactNode): ReactNode => {
    const g = vm?.groups?.find((x) => x.from === i);
    return g ? show(g) : null;
  };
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

  const [selection, setSelection] = useState<Record<string, true>>({});
  // There from the first tick on: it also tells afterwards what became of the records.
  const [bulk, setBulk] = useState(false);
  if (!bulk && Object.keys(selection).length) setBulk(true);
  const [focus, setFocus] = useState(0);
  const rowRefs = useRef<(HTMLTableRowElement | null)[]>([]);
  useEffect(() => {
    setSelection({});
    setFocus(0);
  }, [query]);

  // `n` anywhere on the page (outside fields and dialogs) creates a record.
  useLayoutEffect(() => {
    if (!canAdd) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.key === 'n' || e.key === 'N') && !typing(e)) {
        e.preventDefault();
        void navigate(`/${object}/new`);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canAdd, navigate, object]);

  // The arrows go into the rows from anywhere on the page that has no use for them (faz-27/05).
  useLayoutEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || e.defaultPrevented) return;
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (document.activeElement && document.activeElement !== document.body) return;
      const row = rowRefs.current[focus] ?? rowRefs.current[0];
      if (!row) return;
      e.preventDefault();
      row.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focus]);

  const all = !!vm?.rows.length && vm.rows.every((r) => selection[r.id]);
  const selectAll = (on: boolean) =>
    setSelection(on ? Object.fromEntries(vm!.rows.map((r) => [r.id, true])) : {});
  const select = (id: string, on: boolean) =>
    setSelection((old) =>
      Object.fromEntries([
        ...Object.entries(old).filter(([k]) => k !== id),
        ...(on ? [[id, true] as const] : []),
      ]),
    );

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
    else if (e.key.toLowerCase() === 'c' && canCreate && !e.ctrlKey && !e.metaKey && !e.altKey)
      void navigate(copyHref(object, row.id));
    else if (e.key === ' ') select(row.id, !selection[row.id]);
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
        lines={sayProblems(e, lang, model.objects)}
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
          canAdd ? (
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
    /** Not from a copy without a network. */
    const edits = drafting ? undefined : vm.edit;
    const cards = (
      <>
        {selected ? (
          <label className="flex min-h-11 items-center gap-3 px-3 text-sm">
            <Checkbox
              aria-label={t('list.selectAll', lang)}
              checked={all}
              onCheckedChange={selectAll}
            />
            <span aria-hidden>{t('list.selectAll', lang)}</span>
          </label>
        ) : null}
        <RecordCards
          label={vm.title}
          columns={vm.columns}
          rows={vm.rows}
          {...(vm.groups
            ? { heading: (i: number) => heading(i, (g) => <GroupHead group={g} sums />) }
            : {})}
          className={cn('sd-card px-3', q.isPlaceholderData && 'opacity-60')}
          lead={(r) => (
            <Checkbox
              aria-label={t('list.selectRow', lang, { name: r.cells[0]?.text ?? '' })}
              checked={selection[r.id] === true}
              onCheckedChange={(v) => select(r.id, v)}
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
        {vm.totals ? (
          <div className="sd-card px-3">
            <CardFoot columns={vm.columns} totals={vm.totals} />
          </div>
        ) : null}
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
              'relative overflow-x-auto sd-card',
              q.isPlaceholderData && 'opacity-60',
            )}
          >
            <table
              ref={table}
              role={edits ? 'grid' : undefined}
              className={cn(
                'w-full border-collapse',
                vm.density === 'compact' ? 'text-xs' : 'text-sm',
              )}
              aria-label={vm.title}
              data-density={vm.density}
            >
              <thead className="bg-surface-2 text-left text-xs text-muted">
                <tr>
                  <th className="w-8 px-pad py-2">
                    <Checkbox
                      aria-label={t('list.selectAll', lang)}
                      checked={all}
                      onCheckedChange={selectAll}
                    />
                  </th>
                  {vm.columns.map((c) => {
                    // Of several keys only the first one is marked: it is the order one sees.
                    const dir =
                      sortKey.replace(/^-/, '') === c.field ? sortOf(sorted, c.field) : undefined;
                    const width = widthOf(c.field);
                    return (
                      <th
                        key={c.field}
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
                          <span aria-hidden>{dir === 'asc' ? '↑' : dir === 'desc' ? '↓' : ''}</span>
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
              </thead>
              <tbody>
                {vm.rows.map((r, i) => (
                  <Fragment key={r.id}>
                    {heading(i, (g) => (
                      <tr className="border-t border-line bg-surface-2">
                        <SumCells
                          columns={vm.columns}
                          cells={g.totals ?? {}}
                          lead={1}
                          scope="rowgroup"
                          pad="px-pad py-1.5"
                        >
                          <GroupHead group={g} />
                        </SumCells>
                      </tr>
                    ))}
                    <tr
                      ref={(el) => {
                        rowRefs.current[i] = el;
                      }}
                      tabIndex={i === focus ? 0 : -1}
                      aria-selected={!!selection[r.id]}
                      className="cursor-pointer border-t border-line hover:bg-surface-2 focus:bg-accent-soft focus:outline-none"
                      onFocus={() => setFocus(i)}
                      onKeyDown={(e) => onRowKey(e, i, r)}
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest('button, a, [role="checkbox"]'))
                          return;
                        void navigate(r.href);
                      }}
                    >
                      <td className={cn('px-pad', pad)} onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          aria-label={t('list.selectRow', lang, { name: r.cells[0]?.text ?? '' })}
                          checked={!!selection[r.id]}
                          onCheckedChange={(v) => select(r.id, v)}
                        />
                      </td>
                      {vm.columns.map((c, k) => {
                        const width = widthOf(c.field);
                        const view = (
                          <CellView
                            column={c}
                            cell={r.cells[k]!}
                            first={k === 0}
                            href={r.href}
                            object={vm.object}
                            id={r.id}
                          />
                        );
                        const edit = edits?.includes(c.field) && !r.fixed;
                        return (
                          <td
                            key={c.field}
                            {...(edit ? { 'data-cell': `${r.id}/${c.field}`, tabIndex: -1 } : {})}
                            style={width ? { maxWidth: width } : undefined}
                            className={cn(
                              'px-pad whitespace-nowrap',
                              pad,
                              !!width && 'overflow-hidden text-ellipsis',
                              c.align === 'right' && 'text-right tabular-nums',
                              c.type === 'money' && 'font-medium',
                              k > 0 && /^date/.test(c.type) && 'text-muted',
                              edit &&
                                'cursor-text focus:outline-2 focus:-outline-offset-2! focus:outline-accent data-taken:overflow-visible data-taken:[&>:first-child]:hidden',
                            )}
                          >
                            {edit ? <div>{view}</div> : view}
                          </td>
                        );
                      })}
                    </tr>
                  </Fragment>
                ))}
              </tbody>
              {vm.totals ? (
                <ListFoot
                  columns={vm.columns}
                  totals={vm.totals}
                  lead={1}
                  pad={cn('px-pad', pad)}
                />
              ) : null}
            </table>
            {edits ? (
              <ListEditing
                key={here}
                def={def}
                vm={vm}
                table={table}
                queryKey={queryKey}
                onHold={(hold) => setHeld(hold ? here : '')}
              />
            ) : null}
          </div>
        )}
        <div className="flex items-center gap-2 text-sm text-muted">
          {selected ? null : (
            <span className="hidden sm:inline">
              {t(canCreate ? 'list.keys' : 'list.keysRead', lang)}
              {edits ? `. ${t('list.keysCells', lang)}` : ''}
            </span>
          )}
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
        {canAdd ? (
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
        <div
          className={cn(
            // More filters than fit beside the buttons, as a tile of a page brings, get their own row.
            parseFilters(query).length > 2
              ? 'order-last basis-full'
              : 'flex-1 has-[form]:max-sm:basis-full',
          )}
        >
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
              variant="ghost"
              icon="assigned"
              className={assignedToMe(query) ? 'bg-accent-soft text-accent' : undefined}
              aria-pressed={assignedToMe(query)}
              onClick={() => go(toggleAssigned(query))}
            >
              {t('assign.mine', lang)}
            </Button>
          ) : null}
          {vm ? (
            <ColumnChooser
              def={def}
              view={view}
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
            <DropdownMenu
              trigger={
                <Button size="sm" variant="ghost">
                  <Icon name="download" />
                  {t('list.export', lang)}
                </Button>
              }
              items={(['xlsx', 'csv'] as const).map((format) => ({
                label: t(`export.${format}`, lang),
                href: source.exportUrl!(object, listQuery(model, object, query, view), {
                  format,
                  columns: vm.columns
                    .map((c) => c.field)
                    .filter(
                      (n) =>
                        n.includes('.') ||
                        def.fields.some((f) => f.name === n && f.type !== 'table'),
                    ),
                  lang,
                  // An Excel file shows the marks and totals of the list.
                  ...(format === 'xlsx' &&
                  (vm.totals || vm.rows.some((r) => r.cells.some((c) => c.mark)))
                    ? { view }
                    : {}),
                }),
              }))}
            />
          ) : null}
          {source.repeats && def.repeat ? (
            <Button asChild size="sm" variant="ghost">
              <Link to={`/${object}/_repeats`}>
                <Icon name="repeat" />
                {t('repeat.open', lang)}
              </Link>
            </Button>
          ) : null}
          {source.deleted && can(def, me.roles, 'delete') ? (
            <Button asChild size="sm" variant="ghost">
              <Link to={`/${object}/_deleted`}>
                <Icon name="trash" />
                {t('trash.open', lang)}
              </Link>
            </Button>
          ) : null}
          {canCreate && source.importFile ? (
            <>
              <Button size="sm" variant="ghost" icon="upload" onClick={() => setImporting(true)}>
                {t('import.open', lang)}
              </Button>
              {importing ? <ImportDialog def={def} open onOpenChange={setImporting} /> : null}
            </>
          ) : null}
        </div>
      </div>
      {vm && bulk ? (
        <BulkBar def={def} vm={vm} ids={Object.keys(selection)} onDone={() => setSelection({})} />
      ) : null}
      {body}
    </section>
  );
}
