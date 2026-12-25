// SPDX-License-Identifier: AGPL-3.0-or-later
import { can, mayWriteField, searchFields, type ObjectDef } from '@specdesk/spec/browser';
import { useQuery } from '@tanstack/react-query';
import { createContext, useContext, useRef, useState, type KeyboardEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { Badge, EmptyState, ErrorState, Spinner } from '../components/feedback.js';
import { Icon } from '../components/icon.js';
import { t } from '../i18n-more.js';
import { label } from '../i18n.js';
import { searchOf, setSearch } from '../model/filters.js';
import { TREE_PAGE, loadTreeLevel, treeDef, type TreeLevel } from '../model/tree.js';
import { listViews } from '../model/views.js';
import { useApp } from './context.js';
import { CellView, SearchBox, ViewTabs } from './list.js';
import { usePhone } from './phone.js';
import { sayProblems } from '../model/say-error.js';

/** What was open in each tree, until the page is loaded again: back from a record finds it. */
const opened = new Map<string, ReadonlySet<string>>();

interface Tree {
  def: ObjectDef;
  view: string;
  query: string;
  phone: boolean;
  open: ReadonlySet<string>;
  setOpen: (id: string, on: boolean) => void;
  /** Address of the form for a record under this one; unset when the user may not make it. */
  under?: (id: string) => string;
  /** The row that Tab reaches. */
  focus: string | undefined;
  setFocus: (id: string) => void;
}
const TreeContext = createContext<Tree | null>(null);
const useTree = () => useContext(TreeContext)!;

function useLevel(tree: Omit<Tree, 'open'>, parent: string | undefined, offset: number) {
  const { model, source, me, lang } = useApp();
  const object = tree.def.name;
  return useQuery({
    // Under `list`: whatever makes the list stale makes the tree stale.
    queryKey: [
      'list',
      object,
      'tree',
      tree.view,
      tree.query,
      lang,
      me.roles.join(','),
      parent,
      offset,
    ],
    queryFn: () =>
      loadTreeLevel(
        source,
        model,
        object,
        tree.view,
        tree.query,
        { lang, roles: me.roles, userId: me.user.id },
        { ...(parent ? { under: parent } : {}), offset },
      ),
  });
}

/** The rows of one level, a page after another; each open row is followed by its own level. */
function Level({ parent, depth }: { parent?: string; depth: number }) {
  const [pages, setPages] = useState(1);
  return Array.from({ length: pages }, (_, i) => (
    <LevelPage
      key={i}
      {...(parent ? { parent } : {})}
      depth={depth}
      offset={i * TREE_PAGE}
      {...(i === pages - 1 ? { onMore: () => setPages(pages + 1) } : {})}
    />
  ));
}

function LevelPage({
  parent,
  depth,
  offset,
  onMore,
}: {
  parent?: string;
  depth: number;
  offset: number;
  onMore?: () => void;
}) {
  const { model, lang } = useApp();
  const q = useLevel(useTree(), parent, offset);
  const pad = { paddingLeft: `${0.75 + depth * 1.5}rem` };
  if (!q.data)
    return (
      <tr>
        <td colSpan={99} className="py-1.5" style={pad}>
          {q.isError ? (
            <ErrorState
              lang={lang}
              lines={sayProblems(q.error, lang, model.objects)}
              onRetry={() => void q.refetch()}
            />
          ) : (
            <Spinner label={t('state.loading', lang)} />
          )}
        </td>
      </tr>
    );
  const left = q.data.total - offset - q.data.rows.length;
  return (
    <>
      {q.data.rows.map((row) => (
        <TreeRow key={row.id} level={q.data} row={row} depth={depth} />
      ))}
      {onMore && left > 0 ? (
        <tr className="border-t border-line">
          <td colSpan={99} className="py-1" style={pad}>
            <Button size="sm" variant="ghost" onClick={onMore}>
              {t('tree.more', lang, { n: Math.min(left, TREE_PAGE), left })}
            </Button>
          </td>
        </tr>
      ) : null}
    </>
  );
}

function TreeRow({
  level,
  row,
  depth,
}: {
  level: TreeLevel;
  row: TreeLevel['rows'][number];
  depth: number;
}) {
  const { lang } = useApp();
  const navigate = useNavigate();
  const tree = useTree();
  const count = level.children[row.id] ?? 0;
  const open = count > 0 && tree.open.has(row.id);
  const name = row.cells[0]?.text || '—';

  const onKey = (e: KeyboardEvent<HTMLTableRowElement>) => {
    if (e.target !== e.currentTarget || e.ctrlKey || e.metaKey || e.altKey) return;
    const rows = [
      ...e.currentTarget.closest('table')!.querySelectorAll<HTMLElement>('tr[aria-level]'),
    ];
    const at = rows.indexOf(e.currentTarget);
    const above = () =>
      rows.slice(0, at).findLast((r) => Number(r.getAttribute('aria-level')) === depth);
    if (e.key === 'ArrowDown') rows[at + 1]?.focus();
    else if (e.key === 'ArrowUp') rows[at - 1]?.focus();
    else if (e.key === 'Home') rows[0]?.focus();
    else if (e.key === 'End') rows.at(-1)?.focus();
    else if (e.key === 'ArrowRight' && count) {
      if (open) rows[at + 1]?.focus();
      else tree.setOpen(row.id, true);
    } else if (e.key === 'ArrowLeft') {
      if (open) tree.setOpen(row.id, false);
      else above()?.focus();
    } else if (e.key === 'Enter') void navigate(row.href);
    else return;
    e.preventDefault();
  };

  const [first, ...rest] = level.columns;
  const cell = (i: number) => (
    <CellView
      column={level.columns[i]!}
      cell={row.cells[i]!}
      first={i === 0}
      href={row.href}
      object={level.object}
      id={row.id}
    />
  );
  return (
    <>
      <tr
        aria-level={depth + 1}
        aria-expanded={count ? open : undefined}
        tabIndex={tree.focus === undefined || tree.focus === row.id ? 0 : -1}
        className="group cursor-pointer border-t border-line hover:bg-surface-2 focus:bg-accent-soft focus:outline-none"
        onFocus={() => tree.setFocus(row.id)}
        onKeyDown={onKey}
        onClick={(e) => {
          if (!(e.target as HTMLElement).closest('button, a')) void navigate(row.href);
        }}
      >
        <td
          className={cn('h-9 py-1 pr-pad', !tree.phone && 'whitespace-nowrap')}
          style={{ paddingLeft: `${tree.phone ? 0.75 + depth : 0.5 + depth * 1.5}rem` }}
        >
          <span className="flex items-center gap-1.5">
            {count ? (
              <button
                type="button"
                tabIndex={-1}
                className="sd-tap rounded-sd-sm p-1 text-muted hover:bg-surface-2 hover:text-text"
                aria-label={t(open ? 'tree.close' : 'tree.open', lang, { name })}
                onClick={() => tree.setOpen(row.id, !open)}
              >
                <Icon name={open ? 'chevron_down' : 'chevron_right'} />
              </button>
            ) : (
              <span className="w-6 shrink-0" />
            )}
            <span className="min-w-0">
              {first ? cell(0) : null}
              {tree.phone ? (
                <span className="block text-xs text-muted">
                  {row.cells
                    .slice(1)
                    .map((c) => c.text)
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              ) : null}
            </span>
            {count ? (
              <span
                className="rounded-full bg-surface-2 px-1.5 text-xs text-muted tabular-nums"
                title={t('tree.count', lang, { n: count })}
              >
                {count}
              </span>
            ) : null}
            {level.loops.includes(row.id) ? (
              <span title={t('tree.loopHint', lang)}>
                <Badge tone="warning">{t('tree.loop', lang)}</Badge>
              </span>
            ) : null}
          </span>
        </td>
        {tree.phone
          ? null
          : rest.map((c, i) => (
              <td
                key={c.field}
                className={cn(
                  'px-pad py-1.5 whitespace-nowrap',
                  c.align === 'right' && 'text-right tabular-nums',
                )}
              >
                {cell(i + 1)}
              </td>
            ))}
        {tree.under ? (
          <td className="w-10 pr-2 text-right">
            <Link
              to={tree.under(row.id)}
              tabIndex={-1}
              aria-label={t('tree.add', lang, { name })}
              title={t('tree.add', lang, { name })}
              className="sd-tap inline-flex rounded-sd-sm p-1 text-muted opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 group-focus:opacity-100 hover:text-accent touch:opacity-100"
            >
              <Icon name="plus" />
            </Link>
          </td>
        ) : null}
      </tr>
      {open ? <Level parent={row.id} depth={depth + 1} /> : null}
    </>
  );
}

/** A tree view (faz-22/04): a level loads when its record is opened; a search is one list. */
export function TreePage({ def, view }: { def: ObjectDef; view: string }) {
  const { model, me, lang } = useApp();
  const navigate = useNavigate();
  const phone = usePhone();
  const object = def.name;
  const query = useLocation().search.replace(/^\?/, '');
  const go = (next: string) => void navigate({ search: next ? `?${next}` : '' });
  const { parent } = treeDef(model, object, view);
  const key = `${me.user.id} ${object}/${view}`;
  const [open, setOpen] = useState<ReadonlySet<string>>(() => opened.get(key) ?? new Set());
  const [focus, setFocus] = useState<string>();
  const latest = useRef(open);
  const change = (id: string, on: boolean) => {
    const next = new Set(latest.current);
    if (on) next.add(id);
    else next.delete(id);
    latest.current = next;
    opened.set(key, next);
    setOpen(next);
  };

  const canCreate = can(def, me.roles, 'create');
  const link = def.fields.find((f) => f.name === parent);
  const mayPlace =
    canCreate && !!link && !link.readonly && !link.hidden && mayWriteField(link, me.roles);
  const tree: Tree = {
    def,
    view,
    query,
    phone,
    open,
    setOpen: change,
    ...(mayPlace ? { under: (id) => `/${object}/new?${parent}=${id}` } : {}),
    focus,
    setFocus,
  };
  const top = useLevel(tree, undefined, 0);
  const vm = top.data;
  const create = canCreate ? (
    <Button
      variant="primary"
      icon="plus"
      className="ml-auto"
      onClick={() => void navigate(`/${object}/new`)}
    >
      {t('action.create', lang)}
    </Button>
  ) : null;

  let body;
  if (top.isError)
    body = (
      <ErrorState
        lang={lang}
        lines={sayProblems(top.error, lang, model.objects)}
        onRetry={() => void top.refetch()}
      />
    );
  else if (!vm) body = <Spinner label={t('state.loading', lang)} />;
  else if (!vm.total)
    body = searchOf(query) ? (
      <EmptyState
        lang={lang}
        title={t('list.noMatch', lang)}
        action={
          <Button size="sm" onClick={() => go(setSearch(query, ''))}>
            {t('list.clearFilters', lang)}
          </Button>
        }
      />
    ) : (
      <EmptyState lang={lang} />
    );
  else
    body = (
      <div className="relative overflow-x-auto sd-card">
        <table role="treegrid" className="w-full border-collapse text-sm" aria-label={vm.title}>
          {phone ? null : (
            <thead className="bg-surface-2 text-left text-xs text-muted">
              <tr>
                {vm.columns.map((c) => (
                  <th
                    key={c.field}
                    className={cn(
                      'px-pad py-2 font-medium whitespace-nowrap',
                      c.align === 'right' && 'text-right',
                    )}
                  >
                    {c.label}
                  </th>
                ))}
                {mayPlace ? <td /> : null}
              </tr>
            </thead>
          )}
          <tbody>
            <Level key={query} depth={0} />
          </tbody>
        </table>
      </div>
    );
  return (
    <TreeContext.Provider value={tree}>
      <section className="flex flex-col gap-3">
        <header className="flex items-center gap-2">
          <h1 className="text-xl font-semibold">{label(def.label, lang)}</h1>
          {create}
        </header>
        <ViewTabs tabs={listViews(model, object, lang)} />
        {searchFields(def).length ? (
          <div className="flex">
            <SearchBox query={query} onChange={go} />
          </div>
        ) : null}
        {body}
      </section>
    </TreeContext.Provider>
  );
}
