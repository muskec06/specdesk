// SPDX-License-Identifier: AGPL-3.0-or-later
import { hasPattern, loadPatterns } from '../model/patterns.js';
import { access, allows, currencyOf, type Field, type ObjectDef } from '@specdesk/spec/browser';
import { clearedLinks } from '../model/filters.js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { Link, useBlocker, useLocation, useNavigate } from 'react-router';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { Avatar, Badge, ErrorState, LoadingRows } from '../components/feedback.js';
import { Icon } from '../components/icon.js';
import { Dialog, DropdownMenu } from '../components/overlays.js';
import { t } from '../i18n-more.js';
import { label } from '../i18n.js';
import { sayError, sayErrorLine, sayProblems } from '../model/say-error.js';
import { currencyTrail } from '../model/activity.js';
import { formatValue } from '../model/format.js';
import { printViews } from '../model/print.js';
import { sendViews } from '../model/send.js';
import { rememberRecord } from '../model/recent.js';
import { lineTexts } from '../model/lines.js';
import { stepName, withOld } from '../model/old-names.js';
import { SourceError, type ApiIssue, type DocLike, type OldNames } from '../model/source.js';
import {
  formView,
  farOfForm,
  loadFormData,
  loadFormFar,
  loadRelated,
  formStart,
  type FormField,
  type FormSectionModel,
  type FormViewModel,
  type TransitionModel,
} from '../model/form-view.js';
import { fieldAt, fmtOf } from '../model/views.js';
import { Activity } from './activity.js';
import { Approvals } from './approvals.js';
import { lazyPage } from './lazy-page.js';
import { Assignees } from './assignments.js';
import { Comments } from './comments.js';
import { WidgetView } from './component-view.js';
import { FieldEditor } from './field-editor.js';
import { useDrafts } from './offline.js';
import { newKey } from '../model/drafts.js';
import { CellText } from './cell-text.js';
import { keepText } from '../model/trash.js';
import { useApp } from './context.js';
import { useUndo } from './undo.js';
import { typing } from './keys.js';
import { usePhone } from './phone.js';
import { RecordCards } from './record-cards.js';
import { FileField } from './file-field.js';
import { TableEditor } from './table-editor.js';
import { editableField, labelClass, rowsToApi, toApi } from './widgets.js';

const CodePicture = lazyPage(
  () => import('./code-picture.js').then((m) => m.CodePicture),
  'nothing',
);
const SendDialog = lazyPage(() => import('./send.js').then((m) => m.SendDialog));
const RecordSilence = lazyPage(
  () => import('./silence.js').then((m) => m.RecordSilence),
  'nothing',
);
const RecordSignals = lazyPage(
  () => import('./record-signals.js').then((m) => m.RecordSignals),
  'nothing',
);
const RepeatDialog = lazyPage(() => import('./repeat.js').then((m) => m.RepeatDialog));

function ReadOnly({
  f,
  object,
  record,
  row,
}: {
  f: FormField;
  object: string;
  record: DocLike | undefined;
  /** As high as an input, when inputs stand beside it. */
  row: boolean;
}): ReactNode {
  const text = f.text || '—';
  if (f.badges || (f.tone && !f.widget))
    return (
      <div
        className={cn(row && 'min-h-row py-1')}
        id={`f-${f.name}`}
        aria-labelledby={`f-${f.name}-label`}
      >
        <CellText cell={{ ...f, text }} />
      </div>
    );
  if (f.widget)
    return (
      <div
        className={cn('text-sm', row && 'min-h-row py-1')}
        id={`f-${f.name}`}
        aria-labelledby={`f-${f.name}-label`}
      >
        <WidgetView
          name={f.widget}
          object={object}
          field={f.name}
          value={f.value}
          record={record}
          text={text}
        />
      </div>
    );
  return (
    <p
      className={cn('text-sm', row && 'min-h-row py-1')}
      id={`f-${f.name}`}
      aria-labelledby={`f-${f.name}-label`}
    >
      {f.link?.href ? (
        <Link to={f.link.href} className="sd-tap inline-block text-accent hover:underline">
          {text}
        </Link>
      ) : (
        text
      )}
    </p>
  );
}

/** Records of other objects that link to this one (form view `related`, D-058). */
function RelatedLists({
  object,
  id,
  version,
}: {
  object: string;
  id: string;
  version: number | undefined;
}) {
  const { source, model, me, lang } = useApp();
  const phone = usePhone();
  const related = useQuery({
    queryKey: ['related', object, id, lang, version],
    queryFn: () => loadRelated(source, model, object, id, { lang, roles: me.roles }),
  });
  if (!related.data?.length) return null;
  return (
    <div className="flex flex-col gap-4">
      {related.data.map((r) => (
        <section
          key={`${r.object}.${r.linkField}`}
          aria-labelledby={`rel-${r.object}-${r.linkField}`}
          className={PANEL}
        >
          <header className="mb-2 flex items-center gap-2 touch:min-h-11">
            <h2 id={`rel-${r.object}-${r.linkField}`} className="text-sm font-semibold">
              {r.title}
            </h2>
            <Link to={r.href} className="sd-tap text-sm text-muted hover:underline">
              {t('related.all', lang, { n: r.total })}
            </Link>
            {r.newHref ? (
              <Link to={r.newHref} className="sd-tap ml-auto text-sm text-accent hover:underline">
                {t('related.new', lang, { object: r.title })}
              </Link>
            ) : null}
          </header>
          {r.rows.length && phone ? (
            <RecordCards label={r.title} columns={r.columns} rows={r.rows} />
          ) : r.rows.length ? (
            <div className="relative overflow-x-auto">
              <table className="w-full text-sm whitespace-nowrap" aria-label={r.title}>
                <thead>
                  <tr className="text-left text-muted">
                    {r.columns.map((c) => (
                      <th
                        key={c.field}
                        className={cn('px-2 py-1 font-medium', c.align === 'right' && 'text-right')}
                      >
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {r.rows.map((row) => (
                    <tr key={row.id} className="border-t border-border">
                      {row.cells.map((c, i) => (
                        <td
                          key={r.columns[i]!.field}
                          className={cn(
                            'px-2 py-1',
                            r.columns[i]!.align === 'right' && 'text-right tabular-nums',
                          )}
                        >
                          {i === 0 ? (
                            <Link to={row.href} className="font-medium text-accent hover:underline">
                              {c.text || '—'}
                            </Link>
                          ) : (
                            <CellText cell={c} />
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-muted">{t('related.none', lang)}</p>
          )}
        </section>
      ))}
    </div>
  );
}

function History({ def, id, doc }: { def: ObjectDef; id: string; doc: object }) {
  const { source, model, lang } = useApp();
  const [open, setOpen] = useState(false);
  const entries = useQuery({
    queryKey: ['history', def.name, id],
    queryFn: () => source.history(def.name, id),
    enabled: open,
  });
  const members = useQuery({
    queryKey: ['members', 'all'],
    queryFn: () => source.members(true),
    enabled: open,
  });
  const who = (uid: string | null) => {
    const m = members.data?.find((x) => x.id === uid);
    return m ? (m.full_name ?? m.email) : (uid ?? '—');
  };
  const fmt = fmtOf(model, { lang }, new Map());
  const at = (iso: string) =>
    formatValue({ name: 'at', type: 'datetime', label: {}, required: false } as Field, iso, fmt);
  const newest = [...(entries.data ?? [])].reverse();
  const trail = currencyTrail(
    def.currency?.field,
    doc,
    newest.map((e) => e.changes),
  );
  const show = (name: string, v: unknown, record: object | undefined, old?: OldNames) => {
    const f = def.fields.find((x) => x.name === name);
    return f ? formatValue(withOld(f, v, old), v, fmt, record) || '—' : String(v ?? '—');
  };
  const nameOf = (name: string) => {
    const f = def.fields.find((x) => x.name === name);
    return f ? label(f.label, lang) : name;
  };
  return (
    <details className={PANEL} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary className="cursor-pointer text-sm font-medium">{t('form.history', lang)}</summary>
      {entries.data?.length === 0 ? (
        <p className="mt-2 text-sm text-muted">{t('form.historyEmpty', lang)}</p>
      ) : null}
      <ol className="mt-2 flex flex-col gap-2 text-sm">
        {newest.map((e, i) => (
          <li key={e.id}>
            <p>
              <span className="text-muted">{at(e.at)}</span> · {who(e.user_id)}{' '}
              {t(
                e.action === 'amend' && !e.changes['replaced_by']?.[1]
                  ? 'history.unamend'
                  : `history.${e.action}`,
                lang,
              )}
              {e.transition !== undefined ? ` ${stepName(def, e.transition, lang, e.names)}` : null}
            </p>
            {e.action === 'erase' && Object.keys(e.changes).length ? (
              <p className="ml-4 text-xs">{Object.keys(e.changes).map(nameOf).join(', ')}</p>
            ) : null}
            {e.action === 'update' || e.action === 'transition' ? (
              <ul className="ml-4 list-disc text-xs">
                {Object.entries(e.changes).flatMap(([k, c]) =>
                  (
                    lineTexts(
                      def.fields.find((f) => f.name === k),
                      c,
                      fmt,
                      trail[i],
                      e.names,
                    ) ?? [
                      `${nameOf(k)}: ${show(k, c[0], trail[i]?.[0], e.names)} → ${show(k, c[1], trail[i]?.[1], e.names)}`,
                    ]
                  ).map((text, n) => <li key={`${k}${n}`}>{text}</li>),
                )}
              </ul>
            ) : null}
          </li>
        ))}
      </ol>
    </details>
  );
}

/** Create (id undefined) or edit one record: typed widgets, errors at fields, delete, history. */
export function FormPage({
  def: given,
  id,
  back,
}: {
  def: ObjectDef;
  id: string | undefined;
  /** Where the link above the title leads (default: the object's list). */
  back?: string;
}) {
  const app = useApp();
  const { source, me, lang, live } = app;
  // Without a network a new record is still written, as a draft (faz-24/04).
  const model = (id ? undefined : app.drafting) ?? app.model;
  const def = model.objects.find((o) => o.name === given.name) ?? given;
  const object = def.name;
  const navigate = useNavigate();
  const client = useQueryClient();
  const search = useLocation().search;
  // Create mode: `?field=value` pre-fills fields (e.g. the link from a related list).
  // `?_copy=<id>` starts with the values of that record (faz-21/01).
  const start = useMemo(() => (id ? {} : formStart(def, search)), [def, id, search]);
  const data = useQuery({
    queryKey: id ? ['form', object, id] : ['form', object, '', search],
    queryFn: async () => (await loadFormData(source, model, object, id, start, lang)) ?? null,
    // The values of a copy are read once per visit: a later change of the original is not mixed in.
    ...(start.copy ? { staleTime: Infinity, gcTime: 0 } : {}),
  });
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [picked, setPicked] = useState<Map<string, string>>(new Map());
  const onTitle = (key: string, title: string) => setPicked((m) => new Map(m).set(key, title));
  const [issues, setIssues] = useState<ApiIssue[]>([]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [conflict, setConflict] = useState(false);
  const undo = useUndo();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [repeating, setRepeating] = useState(false);
  const [amending, setAmending] = useState(false);
  const [confirmTr, setConfirmTr] = useState<TransitionModel | undefined>(undefined);
  const [tab, setTab] = useState(0);
  /** The record of a finished workflow the user asked to edit (D-225). */
  const [editing, setEditing] = useState<string>();
  const draftId = useMemo(
    () => (id ? undefined : (new URLSearchParams(search).get('_draft') ?? undefined)),
    [id, search],
  );
  const draft = useDrafts(source).find((d) => d.id === draftId);
  /** The draft as it was opened: that is not a change yet. */
  const opened = useRef<Record<string, unknown>>(undefined);
  const dirty = Object.keys(values).length > 0 && values !== opened.current;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  useLayoutEffect(() => {
    if (!draft || opened.current) return;
    opened.current = draft.values;
    setValues(draft.values);
    setPicked(new Map(draft.titles));
    setIssues(draft.issues ?? []);
  }, [draft]);
  // It is not sent while it is open here.
  useEffect(
    () => (draftId === undefined ? undefined : source.drafts?.hold(draftId)),
    [draftId, source],
  );
  /** The key a new record is sent under: the same as long as the same is sent. */
  const sent = useRef({ key: '', json: '' });

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirtyRef.current && currentLocation.pathname !== nextLocation.pathname,
  );
  useLayoutEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [dirty]);

  const doc = data.data?.doc;
  /** What the layout shows behind links, new when another record is picked. */
  const names = farOfForm(model, object);
  const links = Object.fromEntries(
    names.map((n) => {
      const link = n.split('.')[0]!;
      return [link, values[link] ?? (link in values ? null : (doc ?? data.data?.prefill)?.[link])];
    }),
  );
  const far = useQuery({
    queryKey: ['form', object, id ?? '', 'far', links],
    queryFn: () => loadFormFar(source, model, object, links),
    enabled: names.length > 0 && data.data != null,
  }).data;
  const [, setMatcher] = useState(false);
  const shaped = hasPattern(model.objects.find((o) => o.name === object));
  useEffect(() => {
    // The form asks again once the matcher is there; without network the server says it.
    if (shaped)
      loadPatterns().then(
        () => setMatcher(true),
        () => {},
      );
  }, [shaped]);
  const vm = data.data
    ? formView(
        model,
        object,
        doc,
        { lang, roles: me.roles, userId: me.user.id },
        {
          values,
          issues,
          edit: !!id && editing === id,
          ...data.data,
          ...(far ? { far } : {}),
          titles: new Map([...data.data.titles, ...picked]),
        },
      )
    : undefined;
  const recentTitle = vm?.id ? vm.title : undefined;
  useEffect(() => {
    if (id && recentTitle) rememberRecord(me.user.id, { object, id, title: recentTitle });
  }, [me.user.id, object, id, recentTitle]);
  const defOf = (name: string) =>
    def.fields.find((x) => x.name === name) ?? fieldAt(model, def, name, lang);
  /** The value; of rows only what was typed, the rest is worked out where they are saved. */
  const typedOnly = (f: FormField) =>
    f.type === 'table' && Array.isArray(f.value)
      ? (f.value as Record<string, unknown>[]).map((r, i) => {
          const bare = { ...r };
          for (const [k, w] of Object.entries(f.table?.rows[i]?.worked ?? {}))
            if (!w.typed) bare[k] = null;
          return bare;
        })
      : f.value;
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
    if (!vm || !vm.canSave || vm.reading || busy) return;
    setBusy(true);
    setSaved(false);
    try {
      const editable = vm.fields.filter((f) => !f.readonly && editableField(defOf(f.name)));
      if (vm.mode === 'create') {
        const input: Record<string, unknown> = {};
        for (const f of editable) {
          if (f.worked && !f.worked.typed) continue;
          const v = apiValue(f.name, typedOnly(f));
          if (v !== null && !(Array.isArray(v) && v.length === 0)) input[f.name] = v;
        }
        const json = JSON.stringify(input);
        if (sent.current.json !== json) sent.current = { key: draftId ?? newKey(), json };
        const { key } = sent.current;
        const { drafts } = source;
        const keep = async (tried: boolean) => {
          const shown = editable.flatMap((f) => {
            const v = f.name in values ? values[f.name] : typedOnly(f);
            if (f.worked && !f.worked.typed) return [];
            return v === undefined || v === null ? [] : [[f.name, v] as const];
          });
          const title = def.title_field === undefined ? undefined : input[def.title_field];
          await drafts!.save({
            id: key,
            object,
            ...(typeof title === 'string' ? { title } : {}),
            values: Object.fromEntries(shown),
            titles: [...data.data!.titles, ...picked],
            input,
            ...(tried ? { tried } : {}),
          });
        };
        /** The record, or undefined when it waits as a draft. */
        const make = async (): Promise<DocLike | undefined> => {
          if (app.drafting) {
            await keep(false);
            return undefined;
          }
          if (draftId !== undefined && drafts) {
            await keep(false);
            return drafts.send(draftId);
          }
          try {
            return await source.insert(object, input, key);
          } catch (e) {
            const lost = e instanceof SourceError && e.unreachable;
            if (!lost || !drafts || !model.app.offline) throw e;
            await keep(true);
            return undefined;
          }
        };
        const created = await make();
        dirtyRef.current = false;
        setValues({});
        if (!created) return void navigate('/_drafts', { replace: true });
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
        setEditing(undefined);
      }
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  // The fields to type in appear with "Edit": start in the first one.
  useEffect(() => {
    if (editing)
      document
        .querySelector<HTMLElement>('#record-form :is(input, select, textarea, [role=combobox])')
        ?.focus();
  }, [editing]);
  // `c` outside fields and dialogs copies the record, like `n` in a list.
  const copyHref = vm?.copyHref;
  useLayoutEffect(() => {
    if (!copyHref) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'c' || typing(e)) return;
      e.preventDefault();
      void navigate(copyHref);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [copyHref, navigate]);
  const saveRef = useRef(save);
  saveRef.current = save;
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void saveRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /** Runs a workflow transition (D-073) on the saved record; errors land at fields. */
  const runTransition = async (tr: TransitionModel) => {
    if (!vm?.id || busy || dirty) return;
    setBusy(true);
    setSaved(false);
    try {
      const updated = await source.transition(
        object,
        vm.id,
        tr.name,
        vm.version!,
        ...(tr.behalf ? [tr.behalf] : []),
      );
      setConfirmTr(undefined);
      // More people have to approve (D-254): the record is the same, its approvals are not.
      if (updated['_approvals'] === undefined) {
        client.setQueryData(['form', object, id ?? ''], {
          doc: updated,
          titles: data.data!.titles,
        });
        if (tr.send && me.mail && source.sendRecord) setSending(tr.send);
      }
      await client.invalidateQueries({ queryKey: ['form', object, id ?? ''] });
      void client.invalidateQueries({ queryKey: ['list', object] });
      void client.invalidateQueries({ queryKey: ['history', object, vm.id] });
      setIssues([]);
    } catch (e) {
      setConfirmTr(undefined);
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  /** Replaces the closed record with a corrected one (D-250) and opens that. */
  const correct = async () => {
    if (!vm?.id || busy || !source.amend) return;
    setBusy(true);
    try {
      const made = await source.amend(object, vm.id, vm.version!);
      void client.invalidateQueries({ queryKey: ['list', object] });
      void client.invalidateQueries({ queryKey: ['form', object, id ?? ''] });
      void client.invalidateQueries({ queryKey: ['history', object, vm.id] });
      setAmending(false);
      void navigate(`/${object}/${made.id}`);
    } catch (e) {
      setAmending(false);
      // Someone corrected it a moment ago: the record shows the way to theirs.
      if (e instanceof SourceError && e.issues.some((x) => x.code === 'DA018')) await reload();
      else fail(e);
    } finally {
      setBusy(false);
    }
  };
  const [sending, setSending] = useState<string>();
  const startTransition = (tr: TransitionModel) => {
    if (tr.sets.length) setConfirmTr(tr);
    else void runTransition(tr);
  };

  const reload = async () => {
    setConflict(false);
    setRemote(undefined);
    setValues({});
    setIssues([]);
    await data.refetch();
  };
  // Someone else changed this record (faz-15/04b): refresh it unless the user is editing.
  const [remote, setRemote] = useState<{ by: string | null; deleted?: true; applied?: true }>();
  const refetchForm = data.refetch;
  useLayoutEffect(() => {
    if (!live || !id) return;
    return live.on((e) => {
      if (e.kind !== 'record' || e.object !== object || e.id !== id) return;
      if (e.by !== null && e.by === me.user.id) return;
      // Only its counts changed (D-279): what the user typed can still be saved.
      if (e.action === 'recount') {
        if (!dirtyRef.current) void refetchForm();
      } else if (e.action === 'delete') setRemote({ by: e.by, deleted: true });
      else if (dirtyRef.current) setRemote({ by: e.by });
      else {
        setRemote({ by: e.by, applied: true });
        void refetchForm();
      }
    });
  }, [live, object, id, me.user.id, refetchForm]);
  const people = useQuery({
    queryKey: ['members', 'all'],
    queryFn: () => source.members(true),
    enabled: remote !== undefined,
  });
  const remoteName = (() => {
    const m = people.data?.find((x) => x.id === remote?.by);
    return m ? (m.full_name ?? m.email) : t('activity.someone', lang);
  })();
  const remove = async () => {
    if (!vm?.id) return;
    setBusy(true);
    try {
      await source.remove(object, vm.id, vm.version);
      setConfirmDelete(false);
      undo.deleted(object, [{ id: vm.id, name: vm.title }], `/${object}`);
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
    return <LoadingRows label={t('state.loading', lang)} />;
  }
  if (data.isError) {
    const e = data.error;
    return (
      <ErrorState
        lang={lang}
        lines={sayProblems(e, lang, model)}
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
  /**
   * Fetched values (D-067): when a link is picked and a field fetching from it is empty,
   * copy the linked record's value (the server does the same on save). A copy that follows its
   * source (D-284) always changes with the link.
   */
  const linkedValue = async (to: string, id: string, path: string[]): Promise<unknown> => {
    const [name = '', ...rest] = path;
    const v = (await source.get(to, id))?.[name];
    if (!rest.length) return v;
    const next = model.objects.find((o) => o.name === to)?.fields.find((f) => f.name === name)?.to;
    return next && typeof v === 'string' ? linkedValue(next, v, rest) : undefined;
  };
  const fetchFor = (
    fields: readonly Field[],
    before: Record<string, unknown>,
    after: Record<string, unknown>,
    set: (name: string, v: unknown, link?: string) => void,
  ) => {
    for (const f of fields) {
      if (!f.fetch) continue;
      const [linkName = '', ...rest] = f.fetch.split('.');
      const id = after[linkName];
      const empty = after[f.name] === null || after[f.name] === undefined || after[f.name] === '';
      if (id === before[linkName] || !(empty || f.live)) continue;
      if (f.live) set(f.name, null);
      if (typeof id !== 'string' || !id) continue;
      // A copied link has no title here yet; it is there after the save.
      if (f.live && f.type === 'link') continue;
      const to = fields.find((x) => x.name === linkName)?.to;
      if (!to) continue;
      linkedValue(to, id, rest).then(
        (v) => {
          if (v !== null && v !== undefined && v !== '')
            set(f.name, f.live ? v : String(v), linkName);
        },
        () => undefined, // not readable here: the server fetches on save
      );
    }
  };

  const current = (n: string) =>
    n in values ? values[n] : (vm?.fields.find((x) => x.name === n)?.value ?? data.data?.doc?.[n]);
  /** The record with what is typed so far. */
  const asTyped = () => ({
    ...data.data?.doc,
    ...Object.fromEntries(def.fields.map((f) => [f.name, current(f.name)])),
  });
  /** The currency an amount is typed in, where records may differ (D-248). */
  const signOf = (f: Field): string | undefined =>
    f.type === 'money' && f.currency_field
      ? currencyOf(f, { [f.currency_field]: current(f.currency_field) }, model.app.currency)
      : undefined;
  const change = (name: string) => (v: unknown) => {
    setSaved(false);
    const fd = defOf(name);
    const cleared = clearedLinks(
      def.fields,
      name,
      v,
      Object.fromEntries(def.fields.map((f) => [f.name, current(f.name)])),
    );
    if (fd.type === 'table' && Array.isArray(v)) {
      const old = (Array.isArray(current(name)) ? current(name) : []) as Record<string, unknown>[];
      const rows = v as Record<string, unknown>[];
      rows.forEach((row, i) =>
        fetchFor(fd.fields ?? [], old[i] ?? {}, row, (n, x) =>
          setValues((prev) => {
            const list = [...((prev[name] as Record<string, unknown>[] | undefined) ?? rows)];
            const r = list[i];
            if (!r || (r[n] !== null && r[n] !== undefined && r[n] !== '')) return prev;
            list[i] = { ...r, [n]: x };
            return { ...prev, [name]: list };
          }),
        ),
      );
    } else if (fd.type === 'link') {
      const before = { [name]: current(name) };
      const after: Record<string, unknown> = { [name]: v };
      for (const f of def.fields)
        if (f.fetch?.startsWith(`${name}.`)) after[f.name] = current(f.name);
      fetchFor(def.fields, before, after, (n, x, link) =>
        setValues((prev) =>
          defOf(n).live
            ? link !== undefined && prev[link] !== v
              ? prev // another one was picked meanwhile
              : { ...prev, [n]: x }
            : prev[n]
              ? prev
              : { ...prev, [n]: x },
        ),
      );
    }
    setValues((old) => ({ ...old, ...cleared, [name]: v }));
  };

  /** An upload or removal saved the record: take its new version. */
  const fileSaved = (updated: DocLike) => {
    client.setQueryData(['form', object, id ?? ''], {
      doc: updated,
      titles: data.data!.titles,
    });
    void client.invalidateQueries({ queryKey: ['list', object] });
    void client.invalidateQueries({ queryKey: ['history', object, updated.id] });
  };

  const field = (f: FormField, titled = false) => {
    const fdef = defOf(f.name);
    const wide = f.type === 'longtext' || f.type === 'table';
    const editable = !f.readonly && editableField(fdef);
    // Tables show the view model's rows: they carry live computed cells (D-066).
    // A worked out one that was given back (null) says what it is; an emptied input stays empty.
    const value =
      f.type === 'table' || !(f.name in values) || (f.worked && values[f.name] === null)
        ? f.value
        : values[f.name];
    return (
      <div key={f.name} className={cn('flex flex-col gap-1', wide && 'sm:col-span-full')}>
        {editable && f.type !== 'table' && f.type !== 'multiselect' ? (
          <label htmlFor={`f-${f.name}`} className={labelClass(f.required)}>
            {f.label}
          </label>
        ) : (
          <span
            id={`f-${f.name}-label`}
            className={titled ? 'sr-only' : labelClass(f.required && !f.readonly)}
          >
            {f.label}
          </span>
        )}
        {f.type === 'attachment' ? (
          <FileField
            object={object}
            id={vm?.id}
            field={fdef}
            value={f.value}
            readonly={f.readonly}
            labelId={`f-${f.name}-label`}
            onSaved={fileSaved}
            lang={lang}
          />
        ) : f.type === 'table' ? (
          <TableEditor
            field={f}
            def={fdef}
            rows={Array.isArray(value) ? (value as Record<string, unknown>[]) : []}
            raw={values[f.name] as Record<string, unknown>[] | undefined}
            bare={(typedOnly(f) ?? []) as Record<string, unknown>[]}
            onChange={change(f.name)}
            onTitle={onTitle}
            valueOf={current}
            signOf={signOf}
            lang={lang}
          />
        ) : editable ? (
          <FieldEditor
            object={object}
            record={asTyped()}
            said={f.error && sayError(f.error, lang, model, `${object}.${f.name}`)}
            id={`f-${f.name}`}
            field={fdef}
            label={f.label}
            value={value}
            text={f.text}
            error={f.error}
            options={f.options}
            onChange={change(f.name)}
            onTitle={onTitle}
            valueOf={current}
            sign={signOf(fdef)}
            lang={lang}
          />
        ) : (
          <ReadOnly f={f} object={object} record={data.data?.doc} row={vm.canSave && !vm.reading} />
        )}
        {f.worked?.text ? (
          <p className="flex items-center gap-2 text-xs text-muted" data-worked>
            {f.worked.typed || value === ''
              ? t('form.workedIs', lang, { value: f.worked.text })
              : t('form.worked', lang)}
            {f.worked.typed ? (
              <button
                type="button"
                aria-label={`${t('form.workedUse', lang)}: ${f.label}`}
                className="text-accent hover:underline"
                onClick={() => change(f.name)(null)}
              >
                {t('form.workedUse', lang)}
              </button>
            ) : null}
          </p>
        ) : null}
        {f.drawn ? (
          <CodePicture
            code={{ ...f.drawn, text: typeof value === 'string' && value ? value : f.drawn.text }}
          />
        ) : null}
        {f.error ? (
          <p id={`f-${f.name}-error`} className="text-xs text-danger">
            {sayError(f.error, lang, model, `${object}.${f.name}`)}
          </p>
        ) : null}
      </div>
    );
  };

  // The approval a stand-in can give leads on (D-255); who has approved is not led to "Send back".
  const needed = (x: { name: string }) => vm.approvals?.some((a) => a.name === x.name);
  const next =
    vm.transitions?.find((x) => x.behalf && needed(x)) ??
    (vm.transitions?.some((x) => !x.allowed && needed(x))
      ? undefined
      : vm.transitions?.find((x) => x.allowed));
  /** Saved records have a side column: who works on it, what was said, what happened. */
  const side = Boolean(vm.id);
  const record = data.data?.doc;
  const maySend =
    vm.id !== undefined &&
    record != null &&
    me.mail === true &&
    source.sendRecord !== undefined &&
    sendViews(model, object).length > 0 &&
    allows(def, access(def, me.roles, 'update'), record, {
      userId: me.user.id,
      assumeLinked: true,
    });
  return (
    <section className="flex max-w-7xl flex-col gap-4 max-sm:pb-20">
      <nav className="text-sm">
        <Link
          to={back ?? `/${object}`}
          className="sd-tap inline-flex items-center gap-1.5 text-muted hover:text-text"
        >
          <Icon name="back" />
          {label(def.label, lang)}
        </Link>
      </nav>
      <div className={vm.summary && 'sd-card flex flex-col gap-3 px-4 py-3'}>
        <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 id="form-title" className="text-xl font-semibold">
            {vm.title}
          </h1>
          {vm.number ? <span className="text-sm text-muted">{vm.number}</span> : null}
          {vm.state ? <Badge tone={vm.state.tone}>{vm.state.label}</Badge> : null}
          <span className="sd-fade-in text-sm text-muted" role="status">
            {dirty ? t('form.unsaved', lang) : saved ? t('form.saved', lang) : ''}
          </span>
          <div className="ml-auto flex flex-wrap gap-2">
            {vm.id ? <PrintAction object={object} id={vm.id} /> : null}
            {maySend ? (
              <Button variant="ghost" icon="mail" disabled={dirty} onClick={() => setSending('')}>
                {t('send.button', lang)}
              </Button>
            ) : null}
            {vm.copyHref ? (
              <Button
                variant="ghost"
                icon="files"
                aria-keyshortcuts="C"
                onClick={() => void navigate(vm.copyHref!)}
              >
                {t('action.copy', lang)}
              </Button>
            ) : null}
            {vm.canRepeat && source.repeat ? (
              <Button variant="ghost" icon="repeat" onClick={() => setRepeating(true)}>
                {t('repeat.button', lang)}
              </Button>
            ) : null}
            {vm.id && repeating ? (
              <RepeatDialog def={def} id={vm.id} onClose={() => setRepeating(false)} />
            ) : null}
            {vm.id && sending !== undefined ? (
              <SendDialog
                object={object}
                id={vm.id}
                view={sending}
                onClose={() => setSending(undefined)}
              />
            ) : null}
            {vm.canAmend && source.amend && !dirty ? (
              <Button variant="secondary" onClick={() => setAmending(true)}>
                {t('amend.button', lang)}
              </Button>
            ) : null}
            {vm.canDelete ? (
              <Button variant="danger-quiet" icon="trash" onClick={() => setConfirmDelete(true)}>
                {t('action.delete', lang)}
              </Button>
            ) : null}
          </div>
          {vm.canSave || vm.transitions?.length ? (
            // On a phone the main actions stay at the bottom, in reach of the thumb (faz-18/03).
            <div className="flex flex-wrap gap-2 max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:z-20 max-sm:border-t max-sm:border-border max-sm:bg-surface max-sm:p-2 max-sm:pb-[max(0.5rem,env(safe-area-inset-bottom))] max-sm:*:flex-auto max-sm:[&_button]:flex-1 max-sm:[&_button]:whitespace-nowrap">
              {(vm.transitions ?? []).map((tr) => {
                const why = dirty ? t('form.saveFirst', lang) : tr.reason;
                return (
                  <span key={`${tr.name}/${tr.behalf ?? ''}`} title={why} className="inline-flex">
                    <Button
                      variant={tr === next && !dirty ? 'primary' : 'secondary'}
                      disabled={!tr.allowed || dirty || busy}
                      aria-description={why}
                      data-transition={tr.behalf ? `${tr.name}/${tr.behalf}` : tr.name}
                      onClick={() => startTransition(tr)}
                    >
                      {tr.label}
                    </Button>
                  </span>
                );
              })}
              {vm.reading ? (
                <Button onClick={() => setEditing(vm.id)}>{t('action.edit', lang)}</Button>
              ) : vm.canSave ? (
                // One main action (D-203): the next workflow step, or Save while there are changes.
                <Button
                  type="submit"
                  form="record-form"
                  variant={vm.id && !dirty ? 'secondary' : 'primary'}
                  loading={busy}
                  aria-keyshortcuts="Control+S Meta+S"
                >
                  {t('action.save', lang)}
                </Button>
              ) : null}
            </div>
          ) : null}
        </header>
        {vm.summary ? <Summary vm={vm} label={t('form.summary', lang)} /> : null}
      </div>
      {/* Its own container: the fixed bar above would stick to it instead of the screen. */}
      <div className="@container">
        <div
          className={cn(
            'grid items-start gap-4',
            side ? '@4xl:grid-cols-[minmax(0,1fr)_19rem]' : 'max-w-4xl',
          )}
        >
          <div className="flex min-w-0 flex-col gap-4">
            {vm.id && model.app.signals?.some((s) => s.of === object) ? (
              <RecordSignals key={`${vm.id} now`} object={object} id={vm.id} />
            ) : null}
            {vm.id && source.silence && model.app.signals?.some((s) => s.of === object) ? (
              <RecordSilence key={vm.id} object={object} id={vm.id} />
            ) : null}
            <form
              id="record-form"
              onSubmit={submit}
              aria-labelledby="form-title"
              className="flex flex-col gap-4"
              noValidate
            >
              {remote && !remote.applied ? (
                <div
                  role="alert"
                  className="flex items-center gap-3 rounded-sd border border-warning p-pad text-sm"
                >
                  <p className="flex-1">
                    {t(remote.deleted ? 'live.deleted' : 'live.changed', lang, {
                      name: remoteName,
                    })}
                  </p>
                  {remote.deleted ? null : (
                    <Button size="sm" onClick={() => void reload()}>
                      {t('live.reload', lang)}
                    </Button>
                  )}
                </div>
              ) : null}
              {remote?.applied && !dirty ? (
                <p role="status" className="sd-fade-in text-sm text-muted">
                  {t('live.updated', lang, { name: remoteName })}
                </p>
              ) : null}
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
              {vm.replacedBy ? (
                <p
                  role="status"
                  className="rounded-sd border border-border bg-surface-2 px-3 py-2 text-sm"
                >
                  {t('amend.replacedBy', lang)}{' '}
                  <Link to={vm.replacedBy.href} className="font-medium text-accent hover:underline">
                    {vm.replacedBy.name}
                  </Link>
                  . {t('amend.replacedText', lang)}
                </p>
              ) : null}
              <Approvals steps={vm.approvals ?? []} />
              {vm.locked ? (
                <p
                  role="status"
                  className="rounded-sd border border-border bg-surface-2 px-3 py-2 text-sm"
                >
                  {t('form.locked', lang)}
                </p>
              ) : null}
              {vm.corrects ? (
                <p className="text-sm text-muted">
                  {t('amend.corrects', lang)}{' '}
                  <Link to={vm.corrects.href} className="text-accent hover:underline">
                    {vm.corrects.name}
                  </Link>
                </p>
              ) : null}
              {vm.copyOf ? (
                <p className="text-sm text-muted">
                  {t('form.copyOf', lang)}{' '}
                  <Link to={vm.copyOf.href} className="text-accent hover:underline">
                    {vm.copyOf.title}
                  </Link>
                  {vm.copyOf.left.length
                    ? `. ${t('form.copyLeft', lang, { fields: vm.copyOf.left.join(', ') })}`
                    : null}
                </p>
              ) : null}
              {vm.errors.length ? (
                <ErrorState
                  lang={lang}
                  lines={vm.errors.map((e) => sayErrorLine(e, model, lang))}
                />
              ) : null}
              <Sections vm={vm} field={field} tab={tab} onTab={setTab} />
              {vm.canSave && !vm.reading ? (
                <p className="text-xs text-muted max-sm:hidden">
                  {t(vm.copyHref ? 'form.keysCopy' : 'form.keys', lang)}
                </p>
              ) : null}
            </form>
            {vm.drawn ? <CodePicture code={vm.drawn} caption="beside" /> : null}
            {vm.id ? <RelatedLists object={object} id={vm.id} version={vm.version} /> : null}
          </div>
          {side ? (
            <div className="flex min-w-0 flex-col gap-4">
              {vm.id && source.assignments ? (
                <Assignees object={object} id={vm.id} canAssign={vm.canSave} />
              ) : null}
              {vm.id && source.comments && def.comments !== false ? (
                <Comments object={object} id={vm.id} canDelete={vm.canDelete} />
              ) : null}
              {vm.id && source.timeline ? (
                <Activity object={object} id={vm.id} version={vm.version} />
              ) : null}
              {vm.id && !source.timeline ? (
                <History
                  def={def}
                  id={vm.id}
                  doc={Object.fromEntries(vm.fields.map((f) => [f.name, f.value]))}
                />
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      <Dialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t('form.deleteTitle', lang, { name: vm.title })}
        description={`${t('form.deleteText', lang)} ${keepText(model, lang)}`}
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
        open={amending}
        onOpenChange={setAmending}
        title={t('amend.title', lang, { name: vm.title })}
        description={t('amend.text', lang)}
        footer={
          <>
            <Button onClick={() => setAmending(false)}>{t('action.cancel', lang)}</Button>
            <Button variant="primary" loading={busy} onClick={() => void correct()}>
              {t('amend.start', lang)}
            </Button>
          </>
        }
      />
      <Dialog
        open={confirmTr !== undefined}
        onOpenChange={(o) => {
          if (!o) setConfirmTr(undefined);
        }}
        title={t('form.transitionTitle', lang, { name: confirmTr?.label ?? '' })}
        description={t('form.transitionText', lang, { fields: confirmTr?.sets.join(', ') ?? '' })}
        footer={
          <>
            <Button onClick={() => setConfirmTr(undefined)}>{t('action.cancel', lang)}</Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={() => confirmTr && void runTransition(confirmTr)}
            >
              {confirmTr?.label}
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

/** The key values of a record in one line under its title (faz-21/01c). */
function Summary({ vm, label: name }: { vm: FormViewModel; label: string }) {
  return (
    <dl aria-label={name} className="flex flex-wrap gap-x-10 gap-y-2 border-t border-line pt-3">
      {vm.summary!.map((n) => {
        const f = vm.fields.find((x) => x.name === n)!;
        return (
          <div key={n} className="min-w-0">
            <dt className="text-xs text-muted">{f.label}</dt>
            <dd
              className={cn(
                'flex min-h-6 items-center gap-1.5 text-sm font-medium break-words',
                f.type === 'money' && 'text-base font-semibold tabular-nums',
              )}
            >
              {f.link?.object === 'user' ? <Avatar name={f.text} /> : null}
              {f.link?.href ? (
                <Link to={f.link.href} className="sd-tap hover:underline">
                  {f.text}
                </Link>
              ) : (
                <CellText cell={f} />
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

const PANEL = 'sd-card p-4';
const GRID = { 1: 'sm:grid-cols-1', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3' } as const;

/** The fields of one section in a grid of its column count. */
function Grid({
  sec,
  vm,
  field,
}: {
  sec: FormSectionModel;
  vm: FormViewModel;
  field: (f: FormField, titled?: boolean) => ReactNode;
}) {
  return (
    <div className={cn('grid grid-cols-1 gap-x-6 gap-y-3', GRID[sec.columns])}>
      {sec.fields.map((n) => {
        const f = vm.fields.find((x) => x.name === n);
        return f ? field(f, sec.fields.length === 1 && sec.label === f.label) : null;
      })}
    </div>
  );
}

/**
 * Form layout (D-052): sections are labelled groups; consecutive tabs form one tablist
 * whose hidden panels stay mounted, so their values and errors are kept.
 */
function Sections({
  vm,
  field,
  tab,
  onTab,
}: {
  vm: FormViewModel;
  field: (f: FormField, titled?: boolean) => ReactNode;
  tab: number;
  onTab: (i: number) => void;
}) {
  const groups: FormSectionModel[][] = [];
  for (const sec of vm.sections) {
    if (!sec.fields.length) continue;
    const last = groups.at(-1);
    if (sec.kind === 'tab' && last?.[0]?.kind === 'tab') last.push(sec);
    else groups.push([sec]);
  }
  const failed = (sec: FormSectionModel) =>
    sec.fields.some((n) => vm.fields.find((f) => f.name === n)?.error);
  return (
    <div className="flex flex-col gap-4">
      {groups.map((g, gi) => {
        const first = g[0]!;
        if (first.kind === 'section') {
          const id = `sec-${gi}`;
          return (
            <section key={id} aria-labelledby={first.label ? id : undefined} className={PANEL}>
              {first.label ? (
                <h2 id={id} className="mb-3 text-sm font-semibold">
                  {first.label}
                </h2>
              ) : null}
              <Grid sec={first} vm={vm} field={field} />
            </section>
          );
        }
        const active = Math.min(tab, g.length - 1);
        const select = (i: number) => {
          onTab(i);
          document.getElementById(`tab-${gi}-${i}`)?.focus();
        };
        return (
          <div key={`tabs-${gi}`} className={PANEL}>
            <div role="tablist" className="mb-3 flex gap-1 overflow-x-auto border-b border-border">
              {g.map((sec, i) => (
                <button
                  key={i}
                  id={`tab-${gi}-${i}`}
                  type="button"
                  role="tab"
                  aria-selected={i === active}
                  aria-controls={`panel-${gi}-${i}`}
                  tabIndex={i === active ? 0 : -1}
                  onClick={() => onTab(i)}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowRight') select((i + 1) % g.length);
                    if (e.key === 'ArrowLeft') select((i - 1 + g.length) % g.length);
                  }}
                  className={cn(
                    '-mb-px shrink-0 border-b-2 px-3 py-1.5 text-sm whitespace-nowrap touch:min-h-11',
                    i === active ? 'border-accent font-medium' : 'border-transparent text-muted',
                    failed(sec) && 'text-danger',
                  )}
                >
                  {sec.label}
                </button>
              ))}
            </div>
            {g.map((sec, i) => (
              <div
                key={i}
                id={`panel-${gi}-${i}`}
                role="tabpanel"
                aria-labelledby={`tab-${gi}-${i}`}
                hidden={i !== active}
              >
                <Grid sec={sec} vm={vm} field={field} />
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

/** "Print" in the form's actions: a link, or a menu when the object has several print views. */
function PrintAction({ object, id }: { object: string; id: string }) {
  const { model, lang } = useApp();
  const navigate = useNavigate();
  const base = `/${object}/${encodeURIComponent(id)}/print`;
  const formats = printViews(model, object);
  if (formats.length > 1)
    return (
      <DropdownMenu
        trigger={
          <Button variant="ghost" icon="printer">
            {t('action.print', lang)}
            <Icon name="chevron_down" />
          </Button>
        }
        items={formats.map((f) => ({
          label: f.label ? label(f.label, lang) : f.name,
          onSelect: () => void navigate(`${base}/${encodeURIComponent(f.name)}`),
        }))}
      />
    );
  return (
    <Button asChild variant="ghost">
      <Link to={base}>
        <Icon name="printer" />
        {t('action.print', lang)}
      </Link>
    </Button>
  );
}
