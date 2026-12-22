// SPDX-License-Identifier: AGPL-3.0-or-later
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Button } from '../components/button.js';
import { Avatar, ErrorState, Spinner } from '../components/feedback.js';
import { Dialog } from '../components/overlays.js';
import { t } from '../i18n.js';
import { SourceError, type Member } from '../model/source.js';
import { commentModels } from '../model/views.js';
import { useApp } from './context.js';

const errorLines = (e: unknown) =>
  e instanceof SourceError ? e.lines() : [e instanceof Error ? e.message : String(e)];

/** The `@text` being typed right before the caret, if any. */
export function mentionAt(text: string, caret: number): { start: number; query: string } | null {
  const m = /(^|\s)@([\w.+@-]*)$/.exec(text.slice(0, caret));
  return m ? { start: caret - m[2]!.length - 1, query: m[2]!.toLowerCase() } : null;
}

/** Members whose email or name starts with (or contains) the query, at most six. */
export function suggest(members: Member[], query: string): Member[] {
  const hit = (m: Member) =>
    m.email.toLowerCase().includes(query) || (m.full_name ?? '').toLowerCase().includes(query);
  return members.filter(hit).slice(0, 6);
}

/** A text box that completes `@` mentions from the tenant's members. */
function CommentBox({
  value,
  onChange,
  onSubmit,
  label,
  members,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  label: string;
  members: Member[];
  autoFocus?: boolean;
}) {
  const { lang } = useApp();
  const ref = useRef<HTMLTextAreaElement>(null);
  const listId = useId();
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  const [closed, setClosed] = useState(false);
  // The caret after a picked mention, placed once the new value is rendered.
  const pending = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (pending.current === null || !ref.current) return;
    ref.current.setSelectionRange(pending.current, pending.current);
    pending.current = null;
  }, [value]);
  const at = mentionAt(value, caret);
  const options = at && !closed ? suggest(members, at.query) : [];
  const pick = (m: Member) => {
    if (!at) return;
    const insert = `@${m.email} `;
    const next = value.slice(0, at.start) + insert + value.slice(caret);
    onChange(next);
    const pos = at.start + insert.length;
    setCaret(pos);
    pending.current = pos;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (options.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        setActive((i) => (i + step + options.length) % options.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        pick(options[Math.min(active, options.length - 1)]!);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setClosed(true);
        return;
      }
    }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      onSubmit();
    }
  };
  return (
    <div className="relative">
      <textarea
        ref={ref}
        aria-label={label}
        placeholder={t('comments.placeholder', lang)}
        value={value}
        rows={3}
        autoFocus={autoFocus}
        role="combobox"
        aria-expanded={options.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        onChange={(e) => {
          onChange(e.target.value);
          setCaret(e.target.selectionStart);
          setClosed(false);
          setActive(0);
        }}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
        onKeyDown={onKeyDown}
        className="w-full rounded-sd-sm border border-border bg-surface p-2 text-sm"
      />
      {options.length ? (
        <ul
          id={listId}
          role="listbox"
          aria-label={t('comments.suggestions', lang)}
          className="absolute left-0 top-full z-10 mt-1 w-72 rounded-sd-sm border border-border bg-surface py-1 text-sm shadow-lg"
        >
          {options.map((m, i) => (
            <li
              key={m.id}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'bg-accent-soft px-3 py-1' : 'px-3 py-1'}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(m);
              }}
            >
              {m.full_name ?? m.email} <span className="text-muted">{m.email}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Comment text with `@email` mentions shown as the member's name. */
function Body({ text, members }: { text: string; members: Member[] }): ReactNode {
  const parts = text.split(/(@[\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g);
  return parts.map((p, i) => {
    if (i % 2 === 0) return p;
    const m = members.find((x) => x.email.toLowerCase() === p.slice(1).toLowerCase());
    return (
      <span key={i} className="font-medium text-accent" title={p.slice(1)}>
        @{m?.full_name ?? p.slice(1)}
      </span>
    );
  });
}

/**
 * Comments of a record (faz-15/01b): read and add for whoever may read the record; edit own;
 * delete own, or any when `canDelete` (a role that may delete the record).
 */
export function Comments({
  object,
  id,
  canDelete,
}: {
  object: string;
  id: string;
  canDelete: boolean;
}) {
  const { source, lang, offline } = useApp();
  const client = useQueryClient();
  const key = ['comments', object, id];
  const list = useQuery({ queryKey: key, queryFn: () => source.comments!(object, id) });
  const people = useQuery({ queryKey: ['members'], queryFn: () => source.members() });
  const members = people.data ?? [];
  const items = useMemo(() => commentModels(list.data ?? [], { lang }), [list.data, lang]);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string[] | null>(null);

  const run = async (work: () => Promise<unknown>, done?: () => void) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      done?.();
      await client.invalidateQueries({ queryKey: key });
      await client.invalidateQueries({ queryKey: ['activity', object, id] });
    } catch (e) {
      setError(errorLines(e));
    } finally {
      setBusy(false);
    }
  };
  const add = () => {
    if (!draft.trim() || busy) return;
    void run(
      () => source.addComment!(object, id, draft),
      () => setDraft(''),
    );
  };
  const save = () => {
    if (!editing || !editing.text.trim() || busy) return;
    const e = editing;
    void run(
      () => source.editComment!(object, id, e.id, e.text),
      () => setEditing(null),
    );
  };

  return (
    <section
      className="flex flex-col gap-3 rounded-sd border border-border bg-surface p-4"
      aria-label={t('comments.title', lang)}
    >
      <h2 className="text-sm font-semibold">
        {t('comments.title', lang)}
        {items.length ? ` (${items.length})` : ''}
      </h2>
      {list.isPending ? <Spinner size="sm" label={t('comments.title', lang)} /> : null}
      {list.isError ? <ErrorState lang={lang} lines={errorLines(list.error)} /> : null}
      {list.isSuccess && !items.length ? (
        <p className="text-sm text-muted">{t('comments.empty', lang)}</p>
      ) : null}
      <ol className="flex flex-col gap-3 text-sm">
        {items.map((c) => (
          <li key={c.id} className="flex flex-col gap-1">
            <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
              <Avatar name={c.author} />
              <span className="font-medium text-text">{c.author}</span> · {c.at}
              {c.edited ? ` · ${t('comments.edited', lang)}` : ''}
            </p>
            {editing?.id === c.id ? (
              <div className="flex flex-col gap-2">
                <CommentBox
                  value={editing.text}
                  onChange={(text) => setEditing({ id: c.id, text })}
                  onSubmit={save}
                  label={t('comments.edit', lang)}
                  members={members}
                  autoFocus
                />
                <div className="flex gap-2">
                  <Button size="sm" variant="primary" loading={busy} onClick={save}>
                    {t('comments.save', lang)}
                  </Button>
                  <Button size="sm" onClick={() => setEditing(null)}>
                    {t('comments.cancel', lang)}
                  </Button>
                </div>
              </div>
            ) : (
              <p className="whitespace-pre-wrap">
                <Body text={c.body} members={members} />
              </p>
            )}
            {!offline && editing?.id !== c.id && (c.mine || canDelete) ? (
              <div className="flex gap-2">
                {c.mine ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setEditing({ id: c.id, text: c.body })}
                  >
                    {t('comments.edit', lang)}
                  </Button>
                ) : null}
                <Button size="sm" variant="ghost" onClick={() => setRemoving(c.id)}>
                  {t('comments.delete', lang)}
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ol>
      {error ? <ErrorState lang={lang} lines={error} /> : null}
      {offline ? null : (
        <>
          <CommentBox
            value={draft}
            onChange={setDraft}
            onSubmit={add}
            label={t('comments.add', lang)}
            members={members}
          />
          <div className="flex items-center gap-3">
            <Button
              size="sm"
              variant="primary"
              loading={busy}
              disabled={!draft.trim()}
              onClick={add}
            >
              {t('comments.add', lang)}
            </Button>
            <span className="text-xs text-muted max-sm:hidden">{t('comments.keys', lang)}</span>
          </div>
        </>
      )}
      <Dialog
        open={removing !== null}
        onOpenChange={(o) => {
          if (!o) setRemoving(null);
        }}
        title={t('comments.deleteConfirm', lang)}
        footer={
          <>
            <Button onClick={() => setRemoving(null)}>{t('comments.cancel', lang)}</Button>
            <Button
              variant="danger"
              loading={busy}
              onClick={() => {
                const cid = removing!;
                void run(
                  () => source.deleteComment!(object, id, cid),
                  () => setRemoving(null),
                );
              }}
            >
              {t('comments.delete', lang)}
            </Button>
          </>
        }
      />
    </section>
  );
}
