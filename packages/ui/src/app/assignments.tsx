// SPDX-License-Identifier: AGPL-3.0-or-later
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, type KeyboardEvent } from 'react';
import { Button } from '../components/button.js';
import { Avatar, Badge, ErrorState } from '../components/feedback.js';
import { Input, NativeSelect } from '../components/fields.js';
import { Dialog, DropdownMenu, type MenuItem } from '../components/overlays.js';
import { t } from '../i18n.js';
import { SourceError } from '../model/source.js';
import { assignmentModels, inZone, type AssignmentModel } from '../model/views.js';
import { useApp } from './context.js';

const errorLines = (e: unknown) =>
  e instanceof SourceError ? e.lines() : [e instanceof Error ? e.message : String(e)];

type Editing =
  | { kind: 'add'; user: string; due: string }
  | { kind: 'due'; a: AssignmentModel; due: string }
  | { kind: 'remove'; a: AssignmentModel };

/**
 * Who works on a record (faz-15/02b), beside the form: assignees with due dates, overdue
 * marked. `canAssign` (a role that may update the record) assigns, changes due dates and
 * removes; the assignee may also mark their own assignment done.
 */
export function Assignees({
  object,
  id,
  canAssign: may,
}: {
  object: string;
  id: string;
  canAssign: boolean;
}) {
  const { model, source, lang, offline } = useApp();
  const canAssign = may && !offline;
  const client = useQueryClient();
  const key = ['assignments', object, id];
  const list = useQuery({ queryKey: key, queryFn: () => source.assignments!(object, id) });
  const people = useQuery({
    queryKey: ['members'],
    queryFn: () => source.members(),
    enabled: canAssign,
  });
  const items = useMemo(
    () => assignmentModels(list.data ?? [], inZone(model, { lang })),
    [list.data, lang, model],
  );
  const [editing, setEditing] = useState<Editing | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string[] | null>(null);
  const open = items.filter((a) => !a.done);
  const taken = new Set(open.map((a) => a.email));
  const free = (people.data ?? []).filter((m) => !taken.has(m.email));

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      setEditing(null);
      await client.invalidateQueries({ queryKey: key });
      await client.invalidateQueries({ queryKey: ['activity', object, id] });
      await client.invalidateQueries({ queryKey: ['work'] });
    } catch (e) {
      setError(errorLines(e));
    } finally {
      setBusy(false);
    }
  };
  const confirm = () => {
    if (!editing || busy) return;
    const e = editing;
    if (e.kind === 'add' && e.user)
      void run(() => source.assign!(object, id, { user: e.user, due_date: e.due || null }));
    if (e.kind === 'due')
      void run(() => source.updateAssignment!(object, id, e.a.id, { due_date: e.due || null }));
    if (e.kind === 'remove') void run(() => source.removeAssignment!(object, id, e.a.id));
  };
  const enter = (e: KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      confirm();
    }
  };
  const menu = (a: AssignmentModel): MenuItem[] => [
    ...(!offline && !a.done && (a.mine || canAssign)
      ? [
          {
            label: t('assign.markDone', lang),
            onSelect: () =>
              void run(() => source.updateAssignment!(object, id, a.id, { done: true })),
          },
        ]
      : []),
    ...(canAssign && !a.done
      ? [
          {
            label: t('assign.changeDue', lang),
            onSelect: () => setEditing({ kind: 'due', a, due: a.dueDate ?? '' }),
          },
        ]
      : []),
    ...(canAssign
      ? [
          {
            label: t('assign.remove', lang),
            danger: true,
            onSelect: () => setEditing({ kind: 'remove', a }),
          },
        ]
      : []),
  ];

  if (list.isPending || (list.isSuccess && !items.length && !canAssign)) return null;
  const title =
    editing?.kind === 'add'
      ? t('assign.add', lang)
      : editing?.kind === 'due'
        ? t('assign.changeDue', lang)
        : editing?.kind === 'remove'
          ? t('assign.removeConfirm', lang, { name: editing.a.user })
          : '';
  return (
    <section
      aria-label={t('assign.title', lang)}
      className="flex flex-col gap-3 sd-card p-4 text-sm"
    >
      <header className="flex items-center gap-2">
        <h2 className="flex-1 font-semibold">{t('assign.title', lang)}</h2>
        {canAssign ? (
          <Button
            size="sm"
            variant="ghost"
            icon="plus"
            className="-my-1.5"
            onClick={() => setEditing({ kind: 'add', user: '', due: '' })}
          >
            {t('assign.add', lang)}
          </Button>
        ) : null}
      </header>
      {list.isError ? <ErrorState lang={lang} lines={errorLines(list.error)} /> : null}
      {list.isSuccess && !items.length ? (
        <span className="text-muted">{t('assign.none', lang)}</span>
      ) : null}
      <ul className={items.length ? 'flex flex-col gap-2' : 'hidden'}>
        {items.map((a) => {
          const actions = menu(a);
          return (
            <li key={a.id} className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
              <Avatar name={a.user} />
              <span className={a.done ? 'text-muted line-through' : 'font-medium'}>{a.user}</span>
              {a.due ? (
                <span className={a.overdue ? 'text-danger' : 'text-muted'}>
                  · {t('assign.dueOn', lang, { date: a.due })}
                </span>
              ) : null}
              {a.overdue ? <Badge tone="danger">{t('assign.overdue', lang)}</Badge> : null}
              {a.done ? <Badge tone="success">{t('assign.done', lang)}</Badge> : null}
              {actions.length ? (
                <DropdownMenu
                  trigger={
                    <Button
                      size="sm"
                      variant="ghost"
                      icon="more"
                      className="ml-auto"
                      aria-label={t('assign.actions', lang, { name: a.user })}
                    />
                  }
                  items={actions}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
      {error && !editing ? <ErrorState lang={lang} lines={error} /> : null}
      <Dialog
        open={editing !== null}
        onOpenChange={(o) => {
          if (!o) {
            setEditing(null);
            setError(null);
          }
        }}
        title={title}
        footer={
          <>
            <Button onClick={() => setEditing(null)}>{t('assign.cancel', lang)}</Button>
            <Button
              variant={editing?.kind === 'remove' ? 'danger' : 'primary'}
              loading={busy}
              disabled={editing?.kind === 'add' && !editing.user}
              onClick={confirm}
            >
              {editing?.kind === 'remove'
                ? t('assign.remove', lang)
                : editing?.kind === 'add'
                  ? t('assign.add', lang)
                  : t('assign.save', lang)}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3 text-sm">
          {editing?.kind === 'add' ? (
            <label className="flex flex-col gap-1">
              {t('assign.person', lang)}
              <NativeSelect
                value={editing.user}
                onChange={(e) => setEditing({ ...editing, user: e.target.value })}
                autoFocus
              >
                <option value="" />
                {free.map((m) => (
                  <option key={m.id} value={m.email}>
                    {m.full_name ? `${m.full_name} <${m.email}>` : m.email}
                  </option>
                ))}
              </NativeSelect>
            </label>
          ) : null}
          {editing?.kind === 'add' || editing?.kind === 'due' ? (
            <label className="flex flex-col gap-1">
              {t('assign.due', lang)}
              <Input
                type="date"
                value={editing.due}
                onChange={(e) => setEditing({ ...editing, due: e.target.value })}
                onKeyDown={enter}
                {...(editing.kind === 'due' ? { autoFocus: true } : {})}
              />
            </label>
          ) : null}
          {error ? <ErrorState lang={lang} lines={error} /> : null}
        </div>
      </Dialog>
    </section>
  );
}
