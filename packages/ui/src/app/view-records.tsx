// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Records in the views of app components (D-417): read with `useRecords` and `useRecord`, changed
 * with `useActions` and `Steps`. They go the way of every screen: the rights of the person, the
 * rules, versions and steps of the spec; what one view saves the others show.
 */
import { can, type ObjectDef } from '@specdesk/spec/browser';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useContext, useRef, useState } from 'react';
import { Button } from '../components/button.js';
import { t } from '../i18n-more.js';
import { contextOf, type ComponentContext } from '../model/components.js';
import { formView, loadStepData, type ApprovalModel } from '../model/form-view.js';
import { recordTitle } from '../model/format.js';
import { liveKeys } from '../model/live.js';
import { sayIssue, sayIssueAt, sayProblems } from '../model/say-error.js';
import { NOT_KEPT, SourceError, type DocLike } from '../model/source.js';
import { keepText } from '../model/trash.js';
import { fmtOf, linkTargets, loadTitles, type ViewOptions } from '../model/views.js';
import { useApp } from './context.js';
import { ViewHostContext } from './view-host.js';

/** What went wrong, in the person's language. */
export interface ViewProblem {
  text: string;
  /** The field it is about, where it is about one, and the same without its name, to stand at it. */
  field?: string;
  short?: string;
}

/** A step of the workflow from where the record stands. */
export interface ViewStep {
  name: string;
  label: string;
  /** The state it leads to, and its name in words. */
  to: string;
  toLabel: string;
  allowed: boolean;
  /** Why not, in words. */
  reason?: string;
  /** Run for somebody the person stands in for: their id. */
  behalf?: string;
}

export interface ViewRecords {
  rows: DocLike[];
  total: number;
  /** Nothing was read yet. */
  loading: boolean;
  problems: ViewProblem[];
  /** Formats values of this object, links by their titles. */
  ctx: ComponentContext;
}

export interface ViewRecord {
  /** Undefined while it loads, and when there is none the person may read. */
  record: DocLike | undefined;
  title: string;
  loading: boolean;
  problems: ViewProblem[];
  /** Steps for the person's roles; `Steps` draws them. */
  steps: ViewStep[];
  /** Steps that need several people, and who agreed so far. */
  approvals: ApprovalModel[];
  /** What the person may do with this record. */
  may: { change: boolean; remove: boolean };
  ctx: ComponentContext;
}

export interface ViewActions {
  /** Whether the person may make records of this object. */
  mayCreate: boolean;
  /** Something is on its way: rest the buttons. */
  busy: boolean;
  /** Why the last action was refused; empty again with the next one. */
  problems: ViewProblem[];
  clear(): void;
  /** Each gives the saved record, or undefined when it was refused: see `problems`. */
  create(values: Record<string, unknown>): Promise<DocLike | undefined>;
  change(record: DocLike, values: Record<string, unknown>): Promise<DocLike | undefined>;
  /** Asks first where the form would, and where the step ends the record. */
  run(record: DocLike, step: ViewStep): Promise<DocLike | undefined>;
  /** Asks first; true when it is gone. */
  remove(record: DocLike): Promise<boolean>;
}

export const NO_TITLES = new Map<string, string>();

export function problemsOf(
  e: unknown,
  object: string,
  lang: ViewOptions['lang'],
  spec: Parameters<typeof sayIssue>[2],
): ViewProblem[] {
  const own = e instanceof SourceError && e.status < 500 && !e.unreachable;
  if (own && e.issues.length && !e.issues.some((i) => i.code === NOT_KEPT))
    return e.issues.map((i) => {
      const at = new RegExp(`^${object}\\.(\\w+)`).exec(i.target)?.[1];
      return {
        text: sayIssueAt(i, lang, spec),
        ...(at ? { field: at, short: sayIssue(i, lang, spec) } : {}),
      };
    });
  return sayProblems(e, lang, spec).map((text) => ({
    text: text === NOT_KEPT ? t('offline.notKept', lang) : text,
  }));
}

function useReach(object: string) {
  const { model, me, lang, source } = useApp();
  // What the person may know nothing of is not in their spec: that is no mistake of the view.
  const def: ObjectDef | undefined = model.objects.find((d) => d.name === object);
  const o: ViewOptions = { lang, roles: me.roles, userId: me.user.id };
  const reads = !!def && can(def, me.roles, 'read');
  const ctx = (titles: Map<string, string> | undefined) =>
    contextOf(
      def,
      fmtOf(model, o, titles ?? NO_TITLES),
      undefined,
      model.objects,
      model.app.routes,
    );
  return { model, source, lang, def, o, reads, ctx };
}

/**
 * Records of an object by a list query (`status=open&sort=-created_at&limit=20`; 50 unless said),
 * narrowed by the filters of the page as its other blocks are.
 * Empty for a person who may not read them. Read again when one of them changes.
 */
export function useRecords(object: string, query = ''): ViewRecords {
  const { model, source, lang, def, reads, ctx } = useReach(object);
  const narrowed = useContext(ViewHostContext)?.narrowed[object];
  const asked = [query, narrowed].filter(Boolean).join('&');
  const q = useQuery({
    queryKey: ['list', object, 'view', asked, lang],
    queryFn: async () => {
      const page = await source.list(object, asked);
      const titles = await loadTitles(source, model, linkTargets(def!, page.rows));
      return { rows: page.rows, total: page.total, titles };
    },
    enabled: reads,
    // Another query shows the rows before until its own are there.
    placeholderData: (before) => before,
  });
  return {
    rows: q.data?.rows ?? [],
    total: q.data?.total ?? 0,
    loading: reads && q.isPending,
    problems: q.isError ? problemsOf(q.error, object, lang, model) : [],
    ctx: ctx(q.data?.titles),
  };
}

type StepData = Awaited<ReturnType<typeof loadStepData>>;

/** What the form says of a record: its steps, and what may be done. */
function said(reach: ReturnType<typeof useReach>, record: DocLike | undefined, data: StepData) {
  const { model, def, o } = reach;
  if (!def || !record) return undefined;
  const vm = formView(model, def.name, record, o, data);
  return {
    steps: (vm.transitions ?? [])
      // One that leads on to an email is run on the record, where the email is seen first.
      .filter((s) => !s.send)
      .map((s): ViewStep => ({
        name: s.name,
        label: s.label,
        to: s.to,
        toLabel: s.toLabel,
        allowed: s.allowed,
        ...(s.reason ? { reason: s.reason } : {}),
        ...(s.behalf ? { behalf: s.behalf } : {}),
      })),
    approvals: vm.approvals ?? [],
    change: vm.canSave,
    remove: vm.canDelete,
  };
}

/** One record with its steps; `id` undefined reads none, for a view where none is chosen yet. */
export function useRecord(object: string, id: string | undefined): ViewRecord {
  const reach = useReach(object);
  const { model, source, lang, def, reads, ctx } = reach;
  const on = reads && id !== undefined;
  const q = useQuery({
    queryKey: ['list', object, 'view-one', id, lang],
    queryFn: async () => {
      const record = await source.get(object, id!);
      if (!record) return null;
      const [titles, steps] = await Promise.all([
        loadTitles(source, model, linkTargets(def!, [record])),
        loadStepData(source, def!, record),
      ]);
      return { record, titles, steps };
    },
    enabled: on,
  });
  const record = on ? q.data?.record : undefined;
  const what = said(reach, record, q.data?.steps ?? {});
  return {
    record,
    title: def && record ? recordTitle(def, record) : '',
    loading: on && q.isPending,
    problems: on && q.isError ? problemsOf(q.error, object, lang, model) : [],
    steps: what?.steps ?? [],
    approvals: what?.approvals ?? [],
    may: { change: what?.change ?? false, remove: what?.remove ?? false },
    ctx: ctx(q.data?.titles),
  };
}

/** Changes records of an object that the component names in its `writes`. */
export function useActions(object: string): ViewActions {
  const { model, source, lang, def, o } = useReach(object);
  const client = useQueryClient();
  const host = useContext(ViewHostContext);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const [problems, setProblems] = useState<ViewProblem[]>([]);
  if (!host) throw new Error('useActions works in a block of a page, not in a field widget');
  if (!host.writes.includes(object))
    throw new Error(
      `component '${host.name}' changes ${object}: export const writes = ['${object}'] as const in its .ts`,
    );

  /** One at a time; whatever came of it, the screens are read again. */
  const act = async <T,>(
    action: string,
    work: () => Promise<T>,
    idOf: (made: T) => string | undefined,
  ): Promise<T | undefined> => {
    if (running.current) return undefined;
    running.current = true;
    setBusy(true);
    setProblems([]);
    let made: T | undefined;
    try {
      made = await work();
      return made;
    } catch (e) {
      setProblems(problemsOf(e, object, lang, model));
      return undefined;
    } finally {
      const id = (made === undefined ? undefined : idOf(made)) ?? '';
      const change = { kind: 'record', object, id, action, by: null } as Parameters<
        typeof liveKeys
      >[0];
      for (const queryKey of [
        ...liveKeys(change),
        ['form', object, ...(id ? [id] : [])],
        ['history', object, ...(id ? [id] : [])],
        ['work'],
      ])
        void client.invalidateQueries({ queryKey });
      running.current = false;
      setBusy(false);
    }
  };

  return {
    mayCreate: !!def && can(def, o.roles, 'create'),
    busy,
    problems,
    clear: () => setProblems([]),
    create: (values) =>
      act(
        'insert',
        () => source.insert(object, values),
        (r) => r.id,
      ),
    change: (record, values) =>
      act(
        'update',
        () => source.update(object, record.id, { ...values, version: record.version }),
        (r) => r.id,
      ),
    run: async (record, step) => {
      const rule = def?.workflow?.transitions.find((x) => x.name === step.name);
      const sets = Object.keys(rule?.set ?? {}).map((n) => {
        const f = def!.fields.find((x) => x.name === n);
        return contextOf(def, { lang }).label(f?.label ?? { en: n });
      });
      // As the form and My work do (D-413): what it writes is told, an end without approvals asked.
      const ends = !!def?.workflow?.final.includes(step.to) && !rule?.approvals;
      if (
        (sets.length || ends) &&
        !(await host.ask({
          title: t('form.transitionTitle', lang, { name: step.label }),
          text: sets.length
            ? t('form.transitionText', lang, { fields: sets.join(', ') })
            : `${recordTitle(def!, record)} → ${step.toLabel}`,
          yes: step.label,
        }))
      )
        return undefined;
      return act(
        'update',
        () =>
          source.transition(
            object,
            record.id,
            step.name,
            record.version,
            ...(step.behalf ? [step.behalf] : []),
          ),
        (r) => r.id,
      );
    },
    remove: async (record) => {
      const sure = await host.ask({
        title: t('form.deleteTitle', lang, { name: def ? recordTitle(def, record) : '' }),
        text: `${t('form.deleteText', lang)} ${keepText(model, lang)}`,
        yes: t('action.delete', lang),
        danger: true,
      });
      if (!sure) return false;
      const gone = await act(
        'delete',
        async () => {
          await source.remove(object, record.id, record.version);
          return true;
        },
        () => record.id,
      );
      return gone === true;
    },
  };
}

/** What was refused, read out at once; nothing where there is nothing. */
export function Problems({ of, className }: { of: readonly ViewProblem[]; className?: string }) {
  if (!of.length) return null;
  return (
    <div role="alert" className={`text-sm text-danger ${className ?? ''}`}>
      {of.map((p, i) => (
        <p key={i}>{p.text}</p>
      ))}
    </div>
  );
}

/**
 * The buttons of a record's next steps, and what was refused under them. A step of other roles has
 * no button; one that waits for something says for what.
 */
export function Steps({
  object,
  record,
  size = 'sm',
  onDone,
}: {
  object: string;
  record: DocLike;
  size?: 'sm' | 'md';
  onDone?: (record: DocLike) => void;
}) {
  const reach = useReach(object);
  const { source, def, lang } = reach;
  const actions = useActions(object);
  // Who agreed already, and who may not, is in the history: only the server reads it.
  const asks = !!def?.workflow?.transitions.some((x) => x.approvals ?? x.notBy);
  const q = useQuery({
    queryKey: ['list', object, 'view-steps', record.id, record.version, lang],
    queryFn: () => loadStepData(source, def!, record),
    enabled: asks && reach.reads,
  });
  const what = said(reach, record, q.data ?? {});
  if (!what || (asks && q.isPending)) return null;
  const title = recordTitle(def!, record);
  const open = what.steps.filter((s) => s.allowed);
  const waits = what.steps.filter((s) => !s.allowed && s.reason);
  if (!open.length && !waits.length && !actions.problems.length) return null;
  return (
    <div className="flex flex-col gap-1">
      {open.length ? (
        <div className="flex flex-wrap gap-2">
          {open.map((s, i) => (
            <Button
              key={`${s.name}/${s.behalf ?? ''}`}
              size={size}
              variant={i ? 'secondary' : 'primary'}
              disabled={actions.busy}
              aria-label={`${s.label}: ${title}`}
              onClick={() => void actions.run(record, s).then((r) => r && onDone?.(r))}
            >
              {s.label}
            </Button>
          ))}
        </div>
      ) : null}
      {waits.map((s) => (
        <p key={`${s.name}/${s.behalf ?? ''}`} className="text-xs text-muted">
          {s.label}: {s.reason}
        </p>
      ))}
      <Problems of={actions.problems} />
    </div>
  );
}
