// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Field, ObjectDef } from '@specdesk/spec/browser';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useBlocker, useNavigate } from 'react-router';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { ErrorState } from '../components/feedback.js';
import { Dialog } from '../components/overlays.js';
import { label, t, type Lang } from '../i18n.js';
import { formatValue } from '../model/format.js';
import { SourceError, type ApiIssue, type DocLike } from '../model/source.js';
import { formView, loadFormData, type FormField } from '../model/views.js';
import { useApp } from './context.js';
import { TableEditor } from './table-editor.js';
import { Widget, editableField, labelClass, rowsToApi, toApi } from './widgets.js';

function ReadOnly({ f, lang }: { f: FormField; lang: Lang }): ReactNode {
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
  const [picked, setPicked] = useState<Map<string, string>>(new Map());
  const onTitle = (key: string, title: string) => setPicked((m) => new Map(m).set(key, title));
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
          titles: new Map([...data.data.titles, ...picked]),
        },
      )
    : undefined;
  const defOf = (name: string) => def.fields.find((x) => x.name === name)!;
  const apiValue = (name: string, v: unknown) => {
    const fd = defOf(name);
    return fd.type === 'table' ? rowsToApi(fd, v) : toApi(fd.type, v);
  };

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
      const editable = vm.fields.filter((f) => !f.readonly && editableField(defOf(f.name)));
      if (vm.mode === 'create') {
        const input: Record<string, unknown> = {};
        for (const f of editable) {
          const v = apiValue(f.name, f.value);
          if (v !== null && !(Array.isArray(v) && v.length === 0)) input[f.name] = v;
        }
        const created: DocLike = await source.insert(object, input);
        dirtyRef.current = false;
        setValues({});
        void client.invalidateQueries({ queryKey: ['list', object] });
        void navigate(`/${object}/${created.id}`, { replace: true });
      } else {
        const patch: Record<string, unknown> & { version: number } = { version: vm.version! };
        for (const f of editable)
          if (f.name in values) patch[f.name] = apiValue(f.name, values[f.name]);
        const updated = await source.update(object, vm.id!, patch);
        client.setQueryData(['form', object, id ?? ''], {
          doc: updated,
          titles: new Map([...data.data!.titles, ...picked]),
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
            const fdef = defOf(f.name);
            const wide = f.type === 'longtext' || f.type === 'table';
            const editable = !f.readonly && editableField(fdef);
            const value = f.name in values ? values[f.name] : f.value;
            return (
              <div key={f.name} className={cn('flex flex-col gap-1', wide && 'sm:col-span-2')}>
                {editable && f.type !== 'table' ? (
                  <label htmlFor={`f-${f.name}`} className={labelClass(f.required)}>
                    {f.label}
                  </label>
                ) : (
                  <span id={`f-${f.name}-label`} className={labelClass(f.required)}>
                    {f.label}
                  </span>
                )}
                {f.type === 'table' ? (
                  <TableEditor
                    field={f}
                    def={fdef}
                    rows={Array.isArray(value) ? (value as Record<string, unknown>[]) : []}
                    onChange={change(f.name)}
                    onTitle={onTitle}
                    lang={lang}
                  />
                ) : editable ? (
                  <Widget
                    id={`f-${f.name}`}
                    field={fdef}
                    label={f.label}
                    value={value}
                    text={f.text}
                    error={f.error}
                    options={f.options}
                    onChange={change(f.name)}
                    onTitle={onTitle}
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
