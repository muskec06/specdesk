// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Field, ObjectDef } from '@specdesk/spec/browser';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useBlocker, useNavigate } from 'react-router';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { ErrorState } from '../components/feedback.js';
import { Checkbox, Input, NativeSelect, Textarea } from '../components/fields.js';
import { Dialog } from '../components/overlays.js';
import { label, t, type Lang } from '../i18n.js';
import { formatValue } from '../model/format.js';
import { SourceError, type ApiIssue, type DocLike } from '../model/source.js';
import { formView, loadFormData, type FormField } from '../model/views.js';
import { useApp } from './context.js';

const labelClass = (required: boolean) =>
  cn('text-xs font-medium text-muted', required && "after:ml-0.5 after:content-['*']");

/** Editor value → API value; empty means no value. */
function toApi(type: Field['type'], v: unknown): unknown {
  if (typeof v !== 'string') return v ?? null;
  const s = v.trim();
  if (s === '') return null;
  if (type === 'int') return /^-?\d+$/.test(s) ? Number(s) : s;
  if (type === 'datetime') return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s) ? `${s}:00.000Z` : s;
  return type === 'text' || type === 'longtext' ? v : s;
}

/** API value → editor value (datetimes edit in UTC, like they display). */
function toEditor(type: Field['type'], v: unknown): string {
  if (v === null || v === undefined) return '';
  if (type === 'datetime' && typeof v === 'string') return v.slice(0, 16);
  return String(v);
}

const INPUT_TYPE: Partial<Record<Field['type'], string>> = {
  int: 'number',
  date: 'date',
  datetime: 'datetime-local',
};
const FORMAT_TYPE = { email: 'email', phone: 'tel', url: 'url' } as const;

function Widget({
  f,
  def,
  value,
  onChange,
  lang,
}: {
  f: FormField;
  def: Field;
  value: unknown;
  onChange: (v: unknown) => void;
  lang: Lang;
}) {
  const id = `f-${f.name}`;
  const common = {
    id,
    'aria-invalid': f.error ? true : undefined,
    'aria-describedby': f.error ? `${id}-error` : undefined,
    'aria-required': f.required || undefined,
  };
  switch (f.type) {
    case 'longtext':
      return (
        <Textarea
          {...common}
          value={toEditor(f.type, value)}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    case 'bool':
      return (
        <Checkbox
          id={id}
          aria-label={f.label}
          checked={value === true}
          onCheckedChange={(v) => onChange(v)}
        />
      );
    case 'select':
      return (
        <NativeSelect
          {...common}
          className="w-full"
          value={toEditor(f.type, value)}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">{t('select.placeholder', lang)}</option>
          {(f.options ?? []).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </NativeSelect>
      );
    default: {
      const type =
        INPUT_TYPE[f.type] ?? (def.format ? FORMAT_TYPE[def.format] : undefined) ?? 'text';
      const numeric = f.type === 'decimal' || f.type === 'money';
      return (
        <div className="flex items-center gap-2">
          <Input
            {...common}
            type={type}
            inputMode={numeric ? 'decimal' : undefined}
            className={cn(numeric && 'text-right tabular-nums')}
            value={toEditor(f.type, value)}
            onChange={(e) => onChange(e.target.value)}
          />
          {f.type === 'datetime' ? (
            <span className="text-xs text-muted">{t('form.utc', lang)}</span>
          ) : null}
        </div>
      );
    }
  }
}

function ReadOnly({ f, lang }: { f: FormField; lang: Lang }): ReactNode {
  if (f.table) {
    return (
      <div className="overflow-x-auto rounded-sd border border-border">
        <table className="w-full text-sm" aria-labelledby={`f-${f.name}-label`}>
          <thead className="bg-surface-2 text-left text-xs text-muted">
            <tr>
              {f.table.columns.map((c) => (
                <th
                  key={c.field}
                  className={cn('px-pad py-1 font-medium', c.align === 'right' && 'text-right')}
                >
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {f.table.rows.map((r, i) => (
              <tr key={i} className="border-t border-border">
                {r.cells.map((c, j) => (
                  <td
                    key={j}
                    className={cn(
                      'px-pad py-1',
                      f.table!.columns[j]?.align === 'right' && 'text-right tabular-nums',
                    )}
                  >
                    {c.href ? <Link to={c.href}>{c.text}</Link> : c.text}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {f.table.rows
          .flatMap((r, i) => r.errors.map((e) => `#${i + 1} ${e}`))
          .map((e) => (
            <p key={e} className="px-pad py-1 text-xs text-danger">
              {e}
            </p>
          ))}
      </div>
    );
  }
  if (f.type === 'attachment') {
    return (
      <p className="text-sm text-muted" aria-labelledby={`f-${f.name}-label`}>
        {f.text || t('form.files', lang)}
      </p>
    );
  }
  const text = f.text || '—';
  return (
    <p className="min-h-row py-1 text-sm" id={`f-${f.name}`} aria-labelledby={`f-${f.name}-label`}>
      {f.link?.href ? (
        <Link to={f.link.href} className="text-accent hover:underline">
          {text}
        </Link>
      ) : (
        text
      )}
    </p>
  );
}

function History({ def, id }: { def: ObjectDef; id: string }) {
  const { source, model, lang } = useApp();
  const [open, setOpen] = useState(false);
  const entries = useQuery({
    queryKey: ['history', def.name, id],
    queryFn: () => source.history(def.name, id),
    enabled: open,
  });
  const members = useQuery({
    queryKey: ['members'],
    queryFn: () => source.members(),
    enabled: open,
  });
  const who = (uid: string | null) => {
    const m = members.data?.find((x) => x.id === uid);
    return m ? (m.full_name ?? m.email) : (uid ?? '—');
  };
  const fmt = { lang, ...(model.app.currency ? { currency: model.app.currency } : {}) };
  const at = (iso: string) =>
    formatValue({ name: 'at', type: 'datetime', label: {}, required: false } as Field, iso, fmt);
  const show = (name: string, v: unknown) => {
    const f = def.fields.find((x) => x.name === name);
    return f ? formatValue(f, v, fmt) || '—' : String(v ?? '—');
  };
  const nameOf = (name: string) => {
    const f = def.fields.find((x) => x.name === name);
    return f ? label(f.label, lang) : name;
  };
  return (
    <details
      className="rounded-sd border border-border p-pad"
      onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}
    >
      <summary className="cursor-pointer text-sm font-medium">{t('form.history', lang)}</summary>
      {entries.data?.length === 0 ? (
        <p className="mt-2 text-sm text-muted">{t('form.historyEmpty', lang)}</p>
      ) : null}
      <ol className="mt-2 flex flex-col gap-2 text-sm">
        {[...(entries.data ?? [])].reverse().map((e) => (
          <li key={e.id}>
            <p>
              <span className="text-muted">{at(e.at)}</span> · {who(e.user_id)}{' '}
              {t(`history.${e.action}`, lang)}
            </p>
            {e.action === 'update' ? (
              <ul className="ml-4 list-disc text-xs">
                {Object.entries(e.changes).map(([k, [a, b]]) => (
                  <li key={k}>
                    {nameOf(k)}: {show(k, a)} → {show(k, b)}
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ol>
    </details>
  );
}

/** Create (id undefined) or edit one record: typed widgets, errors at fields, delete, history. */
export function FormPage({ def, id }: { def: ObjectDef; id: string | undefined }) {
  const { model, source, me, lang } = useApp();
  const object = def.name;
  const navigate = useNavigate();
  const client = useQueryClient();
  const data = useQuery({
    queryKey: ['form', object, id ?? ''],
    queryFn: async () => (await loadFormData(source, model, object, id)) ?? null,
  });
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [issues, setIssues] = useState<ApiIssue[]>([]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const dirty = Object.keys(values).length > 0;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirtyRef.current && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [dirty]);

  const doc = data.data?.doc;
  const vm = data.data
    ? formView(
        model,
        object,
        doc,
        { lang, roles: me.roles, userId: me.user.id },
        {
          values,
          issues,
          titles: data.data.titles,
        },
      )
    : undefined;

  const fail = (e: unknown) => {
    if (e instanceof SourceError) {
      if (e.issues.some((i) => i.code === 'DA004')) setConflict(true);
      setIssues(e.issues.filter((i) => i.code !== 'DA004'));
    } else setIssues([{ target: object, code: 'UI001', message: String(e) }]);
  };

  const save = async () => {
    if (!vm || !vm.canSave || busy) return;
    setBusy(true);
    setSaved(false);
    try {
      const editable = vm.fields.filter(
        (f) => !f.readonly && !f.table && f.type !== 'attachment' && !f.link,
      );
      if (vm.mode === 'create') {
        const input: Record<string, unknown> = {};
        for (const f of editable) {
          const v = toApi(f.type, f.value);
          if (v !== null) input[f.name] = v;
        }
        const created: DocLike = await source.insert(object, input);
        dirtyRef.current = false;
        setValues({});
        void client.invalidateQueries({ queryKey: ['list', object] });
        void navigate(`/${object}/${created.id}`, { replace: true });
      } else {
        const patch: Record<string, unknown> & { version: number } = { version: vm.version! };
        for (const f of editable)
          if (f.name in values) patch[f.name] = toApi(f.type, values[f.name]);
        const updated = await source.update(object, vm.id!, patch);
        client.setQueryData(['form', object, id ?? ''], {
          doc: updated,
          titles: data.data!.titles,
        });
        void client.invalidateQueries({ queryKey: ['list', object] });
        void client.invalidateQueries({ queryKey: ['history', object, vm.id] });
        setValues({});
        setIssues([]);
        setSaved(true);
      }
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void saveRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const reload = async () => {
    setConflict(false);
    setValues({});
    setIssues([]);
    await data.refetch();
  };
  const remove = async () => {
    if (!vm?.id) return;
    setBusy(true);
    try {
      await source.remove(object, vm.id, vm.version);
      setConfirmDelete(false);
      void client.invalidateQueries({ queryKey: ['list', object] });
      void navigate(`/${object}`);
    } catch (e) {
      setConfirmDelete(false);
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  if (data.isPending) {
    return (
      <div role="status" aria-busy="true" className="flex flex-col gap-3">
        <span className="sr-only">{t('state.loading', lang)}</span>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-row animate-pulse rounded-sd-sm bg-surface-2" />
        ))}
      </div>
    );
  }
  if (data.isError) {
    const e = data.error;
    return (
      <ErrorState
        lang={lang}
        lines={e instanceof SourceError ? e.lines() : [e.message]}
        onRetry={() => void data.refetch()}
      />
    );
  }
  if (!vm) {
    return <ErrorState lang={lang} title={t('form.notFound', lang)} lines={[]} />;
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save();
  };
  const change = (name: string) => (v: unknown) => {
    setSaved(false);
    setValues((old) => ({ ...old, [name]: v }));
  };

  return (
    <section className="flex max-w-3xl flex-col gap-4">
      <nav className="text-sm">
        <Link to={`/${object}`} className="text-muted hover:underline">
          ← {label(def.label, lang)}
        </Link>
      </nav>
      <form
        onSubmit={submit}
        aria-labelledby="form-title"
        className="flex flex-col gap-4"
        noValidate
      >
        <header className="flex flex-wrap items-center gap-2">
          <h1 id="form-title" className="text-xl font-semibold">
            {vm.title}
          </h1>
          <span className="text-sm text-muted" role="status">
            {dirty ? t('form.unsaved', lang) : saved ? t('form.saved', lang) : ''}
          </span>
          <div className="ml-auto flex gap-2">
            {vm.canDelete ? (
              <Button variant="danger" onClick={() => setConfirmDelete(true)}>
                {t('action.delete', lang)}
              </Button>
            ) : null}
            {vm.canSave ? (
              <Button
                type="submit"
                variant="primary"
                loading={busy}
                aria-keyshortcuts="Control+S Meta+S"
              >
                {t('action.save', lang)}
              </Button>
            ) : null}
          </div>
        </header>
        {conflict ? (
          <div
            role="alert"
            className="flex items-center gap-3 rounded-sd border border-warning p-pad text-sm"
          >
            <p className="flex-1">{t('form.conflict', lang)}</p>
            <Button size="sm" onClick={() => void reload()}>
              {t('form.reload', lang)}
            </Button>
          </div>
        ) : null}
        {vm.errors.length ? <ErrorState lang={lang} lines={vm.errors} /> : null}
        <div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
          {vm.fields.map((f) => {
            const fdef = def.fields.find((x) => x.name === f.name)!;
            const wide = f.type === 'longtext' || f.type === 'table';
            const editable = !f.readonly && !f.table && !f.link && f.type !== 'attachment';
            return (
              <div key={f.name} className={cn('flex flex-col gap-1', wide && 'sm:col-span-2')}>
                {editable ? (
                  <label htmlFor={`f-${f.name}`} className={labelClass(f.required)}>
                    {f.label}
                  </label>
                ) : (
                  <span id={`f-${f.name}-label`} className={labelClass(f.required)}>
                    {f.label}
                  </span>
                )}
                {editable ? (
                  <Widget
                    f={f}
                    def={fdef}
                    value={f.name in values ? values[f.name] : f.value}
                    onChange={change(f.name)}
                    lang={lang}
                  />
                ) : (
                  <ReadOnly f={f} lang={lang} />
                )}
                {f.error ? (
                  <p id={`f-${f.name}-error`} className="text-xs text-danger">
                    {f.error}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
        {vm.canSave ? <p className="text-xs text-muted">{t('form.keys', lang)}</p> : null}
      </form>
      {vm.id ? <History def={def} id={vm.id} /> : null}

      <Dialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t('form.deleteTitle', lang, { name: vm.title })}
        description={t('form.deleteText', lang)}
        footer={
          <>
            <Button onClick={() => setConfirmDelete(false)}>{t('action.cancel', lang)}</Button>
            <Button variant="danger" loading={busy} onClick={() => void remove()}>
              {t('action.delete', lang)}
            </Button>
          </>
        }
      />
      <Dialog
        open={blocker.state === 'blocked'}
        onOpenChange={(o) => {
          if (!o) blocker.reset?.();
        }}
        title={t('form.leaveTitle', lang)}
        description={t('form.leaveText', lang)}
        footer={
          <>
            <Button onClick={() => blocker.reset?.()}>{t('form.stay', lang)}</Button>
            <Button variant="danger" onClick={() => blocker.proceed?.()}>
              {t('form.discard', lang)}
            </Button>
          </>
        }
      />
    </section>
  );
}
