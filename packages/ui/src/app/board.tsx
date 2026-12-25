// SPDX-License-Identifier: AGPL-3.0-or-later
import { can, type ObjectDef } from '@specdesk/spec/browser';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { Icon } from '../components/icon.js';
import { DropdownMenu } from '../components/overlays.js';
import { Avatar, ErrorState, Spinner } from '../components/feedback.js';
import { t } from '../i18n-more.js';
import { label } from '../i18n.js';
import { loadBoardView, moveCard, type BoardCard, type BoardColumn } from '../model/board.js';
import { SourceError } from '../model/source.js';
import { listViews } from '../model/views.js';
import { markColor } from './charts.js';
import { useApp } from './context.js';
import { FileThumb } from './file-field.js';
import { CellText } from './cell-text.js';
import { FilterBar, ViewTabs } from './list.js';

const without = (m: Record<string, string>, id: string): Record<string, string> =>
  Object.fromEntries(Object.entries(m).filter(([k]) => k !== id));

/** A card being moved with the keyboard: where it came from and where it would land. */
type Lifted = { id: string; from: string; to: string };

const errorText = (e: unknown): string => {
  const i = e instanceof SourceError ? e.issues[0] : undefined;
  return i ? `${i.code} ${i.message}` : e instanceof Error ? e.message : String(e);
};

/**
 * Kanban board of a select field (D-057). Cards move by pointer drag or by keyboard
 * (Space lifts, arrows pick a column, Space drops, Escape cancels); a move is a PATCH of
 * the field with the card's version, shown at once and taken back if the API refuses it.
 */
export function BoardPage({ def, view }: { def: ObjectDef; view: string }) {
  const { model, source, me, lang } = useApp();
  const object = def.name;
  const client = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const query = location.search.replace(/^\?/, '');
  const go = (next: string) => void navigate({ search: next ? `?${next}` : '' });
  const key = ['board', object, view, query, lang, me.roles.join(',')];
  const q = useQuery({
    queryKey: key,
    queryFn: () =>
      loadBoardView(source, model, object, view, query, {
        lang,
        roles: me.roles,
        userId: me.user.id,
      }),
    placeholderData: keepPreviousData,
  });
  const vm = q.data;
  /** Moves shown before the API answers: card id → column value. */
  const [moved, setMoved] = useState<Record<string, string>>({});
  const [lifted, setLifted] = useState<Lifted>();
  const [dragging, setDragging] = useState<string>();
  const [over, setOver] = useState<string>();
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState<string>();
  const cardRefs = useRef(new Map<string, HTMLElement | null>());
  // A lifted card is drawn in another column (a new element): keep the focus on it.
  const liftedTo = lifted && `${lifted.id}:${lifted.to}`;
  useEffect(() => {
    const id = liftedTo?.split(':')[0];
    if (id) cardRefs.current.get(id)?.focus();
  }, [liftedTo]);

  if (q.isError) {
    return (
      <ErrorState
        lang={lang}
        lines={q.error instanceof SourceError ? q.error.lines() : [String(q.error)]}
        onRetry={() => void q.refetch()}
      />
    );
  }
  if (!vm) return <Spinner label={t('state.loading', lang)} />;

  // Columns with the pending and lifted moves applied.
  const target = (c: BoardCard, from: string): string =>
    lifted?.id === c.id ? lifted.to : (moved[c.id] ?? from);
  const all = vm.columns.flatMap((col) => col.cards.map((c) => ({ c, from: col.value })));
  const columns: BoardColumn[] = vm.columns.map((col) => ({
    ...col,
    cards: all.filter((x) => target(x.c, x.from) === col.value).map((x) => x.c),
  }));
  const where = (id: string) => columns.findIndex((col) => col.cards.some((c) => c.id === id));
  const find = (id: string) => all.find((x) => x.c.id === id);
  const colLabel = (value: string) => vm.columns.find((c) => c.value === value)?.label ?? value;

  /** Workflow boards: a card only lands where a transition it may run leads. */
  const canLand = (id: string | undefined, to: string): boolean =>
    !vm!.workflow || !!(id && find(id)?.c.moves?.[to]);

  async function commit(id: string, to: string) {
    const x = find(id);
    if (!x || x.from === to) {
      setMoved((m) => without(m, id));
      return;
    }
    if (!canLand(id, to)) {
      setMoved((m) => without(m, id));
      setNotice(t('board.noTransition', lang, { from: colLabel(x.from), to: colLabel(to) }));
      return;
    }
    setMoved((m) => ({ ...m, [id]: to }));
    setFailure(undefined);
    try {
      const now = await moveCard(source, vm!, x.c, to);
      // One approval of several (D-254): the card goes back to its column.
      const waits = vm!.workflow && now['_approvals'] !== undefined;
      setNotice(
        waits
          ? t('approval.noted', lang, { card: x.c.title })
          : t('board.moved', lang, { card: x.c.title, column: colLabel(to) }),
      );
      await client.invalidateQueries({ queryKey: ['board', object] });
      await client.invalidateQueries({ queryKey: ['list', object] });
    } catch (e) {
      const msg = t('board.returned', lang, { card: x.c.title, error: errorText(e) });
      setFailure(msg);
      setNotice(msg);
      if (e instanceof SourceError && e.status === 409)
        await client.invalidateQueries({ queryKey: ['board', object] });
    } finally {
      setMoved((m) => without(m, id));
    }
  }

  function focusCard(id: string | undefined) {
    if (id) cardRefs.current.get(id)?.focus();
  }

  function onCardKey(e: KeyboardEvent, card: BoardCard) {
    const ci = where(card.id);
    const col = columns[ci]!;
    const i = col.cards.findIndex((c) => c.id === card.id);
    if (lifted?.id === card.id) {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const ni = ci + (e.key === 'ArrowLeft' ? -1 : 1);
        const next = columns[ni];
        if (!next) return;
        setLifted({ ...lifted, to: next.value });
        setNotice(t('board.lifted', lang, { card: card.title, column: next.label }));
      } else if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        const { to } = lifted;
        setLifted(undefined);
        void commit(card.id, to);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setLifted(undefined);
        setNotice(t('board.cancelled', lang));
        setTimeout(() => focusCard(card.id));
      }
      return;
    }
    switch (e.key) {
      case ' ':
        e.preventDefault();
        if (vm!.readonly) return;
        setLifted({ id: card.id, from: col.value, to: col.value });
        setNotice(t('board.lifted', lang, { card: card.title, column: col.label }));
        break;
      case 'Enter':
        e.preventDefault();
        void navigate(card.href);
        break;
      case 'ArrowDown':
      case 'ArrowUp':
        e.preventDefault();
        focusCard(col.cards[i + (e.key === 'ArrowDown' ? 1 : -1)]?.id);
        break;
      case 'ArrowLeft':
      case 'ArrowRight': {
        e.preventDefault();
        const step = e.key === 'ArrowLeft' ? -1 : 1;
        for (let n = ci + step; n >= 0 && n < columns.length; n += step) {
          const c = columns[n]!.cards[Math.min(i, columns[n]!.cards.length - 1)];
          if (c) return focusCard(c.id);
        }
        break;
      }
    }
  }

  const movable = !vm.readonly;
  /** Touch screens have no drag and drop: the columns a card may go to, as a menu. */
  const moveMenu = (card: BoardCard, from: string) => {
    const to = columns.filter((c) => c.value !== from && canLand(card.id, c.value));
    if (!to.length) return null;
    return (
      <span className="absolute top-0 right-0 hidden touch:block">
        <DropdownMenu
          trigger={
            <Button
              size="sm"
              variant="ghost"
              icon="more"
              aria-label={t('board.move', lang, { card: card.title })}
            />
          }
          items={to.map((c) => ({ label: c.label, onSelect: () => void commit(card.id, c.value) }))}
        />
      </span>
    );
  };
  return (
    <section className="flex flex-col gap-3">
      <header className="flex items-center gap-2">
        <h1 className="text-xl font-semibold">{label(def.label, lang)}</h1>
        <span className="text-sm text-muted">{t('board.cards', lang, { n: vm.total })}</span>
        {can(def, me.roles, 'create') ? (
          <Button
            className="ml-auto"
            variant="primary"
            icon="plus"
            onClick={() => void navigate(`/${object}/new`)}
          >
            {t('action.create', lang)}
          </Button>
        ) : null}
      </header>
      <ViewTabs tabs={listViews(model, object, lang)} />
      <FilterBar def={def} query={query} onChange={go} />
      {vm.readonly ? (
        <p className="text-sm text-muted">{t('board.readonly', lang, { field: vm.fieldLabel })}</p>
      ) : (
        <p id="board-help" className="sr-only">
          {t('board.help', lang)}
        </p>
      )}
      {failure ? (
        <div role="alert" className="flex items-center gap-2 text-sm text-danger">
          <span className="flex-1">{failure}</span>
          <Button size="sm" variant="ghost" onClick={() => setFailure(undefined)}>
            <Icon name="close" />
          </Button>
        </div>
      ) : null}
      <p role="status" aria-live="polite" className="sr-only">
        {notice}
      </p>
      <div className="relative flex gap-3 overflow-x-auto pb-2 max-sm:snap-x max-sm:snap-mandatory">
        {columns.map((col) => {
          const full = col.limit !== undefined && col.cards.length > col.limit;
          const headId = `col-${col.value || 'none'}`;
          return (
            <section
              key={col.value}
              aria-labelledby={headId}
              data-over={over === col.value || undefined}
              className={cn(
                'flex max-w-80 min-w-64 flex-1 flex-col gap-2 rounded-sd bg-surface-2 p-2 max-sm:w-[82vw] max-sm:max-w-none max-sm:flex-none max-sm:snap-start sm:min-w-48',
                over === col.value && 'ring-2 ring-focus',
                lifted?.to === col.value && lifted.from !== col.value && 'ring-2 ring-accent',
              )}
              aria-disabled={(dragging && !canLand(dragging, col.value)) || undefined}
              onDragOver={(e) => {
                if (!movable || !dragging || !canLand(dragging, col.value)) return;
                e.preventDefault();
                setOver(col.value);
              }}
              onDragLeave={() => setOver((o) => (o === col.value ? undefined : o))}
              onDrop={(e) => {
                e.preventDefault();
                const id = dragging;
                setDragging(undefined);
                setOver(undefined);
                if (id) void commit(id, col.value);
              }}
            >
              <h2 id={headId} className="flex items-center gap-2 px-1 text-sm font-semibold">
                {col.tone ? (
                  <span
                    aria-hidden
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ background: markColor(col) }}
                  />
                ) : null}
                <span className="flex-1">{col.label}</span>
                <span
                  className={cn('tabular-nums text-muted', full && 'text-danger')}
                  aria-label={
                    full ? `${col.cards.length}/${col.limit} ${t('board.over', lang)}` : undefined
                  }
                >
                  {col.limit === undefined ? col.cards.length : `${col.cards.length}/${col.limit}`}
                </span>
              </h2>
              {col.sum ? (
                <p className="-mt-1.5 px-1 text-xs text-muted tabular-nums">
                  <span className="sr-only">
                    {t('board.sum', lang, { field: vm.sumLabel ?? '' })}:{' '}
                  </span>
                  {col.sum}
                </p>
              ) : null}
              <ul className="flex min-h-12 flex-col gap-2">
                {col.cards.map((card) => (
                  <li key={card.id} className="relative">
                    <div
                      ref={(el) => {
                        cardRefs.current.set(card.id, el);
                      }}
                      role="button"
                      tabIndex={0}
                      aria-roledescription={t('board.card', lang)}
                      aria-describedby={movable ? 'board-help' : undefined}
                      aria-pressed={movable ? lifted?.id === card.id : undefined}
                      draggable={movable}
                      onDragStart={(e) => {
                        e.dataTransfer?.setData('text/plain', card.id);
                        setDragging(card.id);
                      }}
                      onDragEnd={() => {
                        setDragging(undefined);
                        setOver(undefined);
                      }}
                      onKeyDown={(e) => onCardKey(e, card)}
                      onClick={() => void navigate(card.href)}
                      style={
                        markColor(card)
                          ? { borderInlineStart: `3px solid ${markColor(card)}` }
                          : undefined
                      }
                      className={cn(
                        'flex cursor-pointer flex-col gap-0.5 rounded-sd-sm border border-line bg-surface p-3 text-sm sd-raised transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-focus',
                        lifted?.id === card.id && 'rotate-1 shadow-md ring-2 ring-accent',
                        moved[card.id] !== undefined && 'opacity-60',
                      )}
                    >
                      <CardBody card={card} object={vm.object} movable={movable} />
                    </div>
                    {movable ? moveMenu(card, col.value) : null}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </section>
  );
}

/**
 * What a card says, each kind in its place (faz-21/01c): the title, who or what it is about, the
 * rest, and at the foot when, how much and whose.
 */
function CardBody({
  card,
  object,
  movable,
}: {
  card: BoardCard;
  object: string;
  movable: boolean;
}) {
  const { lang } = useApp();
  const fields = card.fields.filter((f) => f.text);
  const amount = fields.find((f) => f.type === 'money');
  const about = fields.find((f) => (f.type === 'link' || f.type === 'text') && !f.user);
  const when = fields.filter((f) => f.type === 'date' || f.type === 'datetime');
  const people = fields.filter((f) => f.user);
  const placed = new Set([amount, about, ...when, ...people]);
  const name = (f: { label: string }) => <span className="sr-only">{f.label}: </span>;
  return (
    <>
      <span className={cn('font-medium break-words', movable && 'touch:pr-9')}>{card.title}</span>
      {about ? (
        <span className="text-xs break-words">
          {name(about)}
          {about.text}
        </span>
      ) : null}
      {card.colorLabel ? (
        <span className="flex items-center gap-1 text-xs">
          <span
            aria-hidden
            className="h-2 w-2 shrink-0 rounded-full"
            style={{ background: markColor(card) }}
          />
          {card.colorLabel}
        </span>
      ) : null}
      {fields
        .filter((f) => !placed.has(f))
        .map((f) => (
          <span key={f.field} className="text-xs text-muted">
            {name(f)}
            {f.cell ? (
              <CellText cell={f.cell} />
            ) : f.files ? (
              <FileThumb
                object={object}
                id={card.id}
                field={f.field}
                value={f.files}
                text={f.text}
                lang={lang}
              />
            ) : (
              f.text
            )}
          </span>
        ))}
      {when.length || people.length || amount ? (
        <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          {when.map((f) => (
            <span key={f.field} className="inline-flex items-center gap-1">
              <Icon name="calendar" className="h-3.5 w-3.5" />
              {name(f)}
              {f.text}
            </span>
          ))}
          {amount ? (
            <span className="ml-auto text-sm font-semibold text-text tabular-nums">
              {name(amount)}
              {amount.text}
            </span>
          ) : null}
          {people.map((f) => (
            <span key={f.field} className="ml-auto inline-flex min-w-0 items-center gap-1">
              {name(f)}
              <Avatar name={f.text} className="h-5 w-5 text-[9px]" />
              <span className="truncate">{f.text}</span>
            </span>
          ))}
        </span>
      ) : null}
    </>
  );
}
