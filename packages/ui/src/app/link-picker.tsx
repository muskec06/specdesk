// SPDX-License-Identifier: AGPL-3.0-or-later
import { currentOnly, searchFields, type ObjectDef } from '@specdesk/spec/browser';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router';
import { cn } from '../cn.js';
import { ErrorState } from '../components/feedback.js';
import { Input } from '../components/fields.js';
import { Icon } from '../components/icon.js';
import { t } from '../i18n-more.js';
import type { Lang } from '../i18n.js';
import { recordTitle } from '../model/format.js';
import { useApp } from './context.js';
import { sayProblems } from '../model/say-error.js';

export interface Picked {
  id: string;
  title: string;
}

interface Option extends Picked {
  /** Second line: the record number when the title is a name, the email for users. */
  sub?: string | undefined;
}

export interface LinkPickerProps {
  id: string;
  /** Target object name, or `user` for tenant members. */
  target: string;
  /** The link field's filter (query language on the target, D-058). */
  filter?: string | undefined;
  /** The filter is not known yet: nothing is offered so long. */
  waiting?: boolean | undefined;
  value: string | null;
  /** Title of the current value. */
  text: string;
  onPick: (picked: Picked | null) => void;
  lang: Lang;
  /** What an empty box says; default nothing. */
  placeholder?: string | undefined;
  'aria-label'?: string | undefined;
  'aria-invalid'?: boolean | undefined;
  'aria-describedby'?: string | undefined;
  'aria-required'?: boolean | undefined;
}

export const PICK_LIMIT = 10;

/**
 * The query a picker search sends: the link field's filter, then `q=` over the target's
 * search fields (faz-16/01b), or `like` on the title field (or record number) without any.
 */
export function pickQuery(def: ObjectDef | undefined, search: string, filter?: string): string {
  const s = search.trim();
  const key = def && searchFields(def).length ? 'q' : `${def?.title_field ?? 'record_name'}[like]`;
  const base = def ? currentOnly(def, filter ?? '') : filter;
  const parts = [base, s ? `${key}=${encodeURIComponent(s)}` : '', `limit=${PICK_LIMIT}`];
  return parts.filter(Boolean).join('&');
}

/** A combobox that searches the target object and picks one record (or a member). */
export function LinkPicker({
  id,
  target,
  filter,
  waiting = false,
  value,
  text,
  onPick,
  lang,
  placeholder = '',
  ...aria
}: LinkPickerProps) {
  const { source, model } = useApp();
  const def = model.objects.find((o) => o.name === target);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  useEffect(() => {
    const h = setTimeout(() => setQuery(search), 150);
    return () => clearTimeout(h);
  }, [search]);

  const options = useQuery({
    queryKey: ['pick', target, filter, query],
    enabled: open && !waiting,
    queryFn: async (): Promise<Option[]> => {
      if (target === 'user') {
        const s = query.trim().toLowerCase();
        return (await source.members())
          .filter((m) => !s || (m.full_name ?? '').toLowerCase().includes(s) || m.email.includes(s))
          .slice(0, PICK_LIMIT)
          .map((m) => ({ id: m.id, title: m.full_name ?? m.email, sub: m.email }));
      }
      const page = await source.list(target, pickQuery(def, query, filter));
      return page.rows.map((d) => {
        const title = recordTitle(def, d);
        return {
          id: d.id,
          title,
          sub: [title, d.id].includes(d.record_name) ? undefined : d.record_name,
        };
      });
    },
  });
  const list = options.data ?? [];
  const listId = `${id}-options`;

  const pick = (o: Option | null) => {
    onPick(o && { id: o.id, title: o.title });
    setOpen(false);
    setSearch('');
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) setOpen(true);
      else
        setActive((a) =>
          Math.max(0, Math.min(list.length - 1, a + (e.key === 'ArrowDown' ? 1 : -1))),
        );
    } else if (e.key === 'Enter' && open) {
      e.preventDefault();
      const o = list[active];
      if (o) pick(o);
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      setSearch('');
    }
  };

  return (
    <div className="group/link relative flex items-center gap-1">
      <Input
        id={id}
        {...aria}
        // A long title is cut in a narrow column.
        title={open ? undefined : text || undefined}
        className={cn(
          value && !open && 'pr-14 touch:pr-24',
          // In a table row the name gets the whole width; a mouse or the focus brings the buttons.
          value && !open && 'pointer-fine:in-[td]:not-group-hover/link:pr-3',
        )}
        role="combobox"
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && list[active] ? `${listId}-${active}` : undefined}
        placeholder={open ? t('link.search', lang) : placeholder}
        value={open ? search : text}
        onFocus={() => {
          setOpen(true);
          setActive(0);
        }}
        onBlur={() => {
          setOpen(false);
          setSearch('');
        }}
        onChange={(e) => {
          setOpen(true);
          setSearch(e.target.value);
          setActive(0);
        }}
        onKeyDown={onKey}
      />
      {value && !open ? (
        <span className="absolute inset-y-0 right-1.5 flex items-center gap-0.5 touch:right-0 touch:gap-0 pointer-fine:in-[td]:not-group-hover/link:not-focus-within:opacity-0">
          {target !== 'user' ? (
            <Link
              to={`/${target}/${value}`}
              className="rounded-sd-sm p-1 text-muted hover:bg-surface-2 hover:text-accent touch:p-[15px]"
              aria-label={t('link.open', lang, { title: text })}
            >
              <Icon name="open" className="h-3.5 w-3.5" />
            </Link>
          ) : null}
          <button
            type="button"
            className="rounded-sd-sm p-1 text-muted hover:bg-surface-2 hover:text-danger touch:p-[15px]"
            aria-label={t('link.clear', lang, { title: text })}
            onClick={() => pick(null)}
          >
            <Icon name="close" className="h-3.5 w-3.5" />
          </button>
        </span>
      ) : null}
      {open ? (
        <ul
          id={listId}
          role="listbox"
          className="absolute top-full left-0 z-20 mt-1 max-h-64 w-full min-w-56 overflow-auto rounded-sd border border-border bg-surface shadow-pop"
        >
          {options.isError ? (
            <li className="p-2">
              <ErrorState lang={lang} lines={sayProblems(options.error, lang, model)} />
            </li>
          ) : options.isPending || query !== search ? (
            <li className="p-2 text-xs text-muted">{t('state.loading', lang)}</li>
          ) : list.length === 0 ? (
            <li className="p-2 text-xs text-muted">{t('link.none', lang)}</li>
          ) : (
            list.map((o, i) => (
              <li
                key={o.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                className={cn(
                  'cursor-pointer px-2 py-1 text-sm touch:py-3',
                  i === active && 'bg-accent-soft',
                )}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(o);
                }}
                onMouseEnter={() => setActive(i)}
              >
                {o.title}
                {o.sub ? <span className="ml-2 text-xs text-muted">{o.sub}</span> : null}
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}
