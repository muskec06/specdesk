// SPDX-License-Identifier: AGPL-3.0-or-later
/** The parts of a form page: sections, fields to read, linked records, history, printing. */
import type { Field, ObjectDef } from '@specdesk/spec/browser';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { Avatar } from '../components/feedback.js';
import { Icon } from '../components/icon.js';
import { DropdownMenu } from '../components/overlays.js';
import { t } from '../i18n-more.js';
import { label } from '../i18n.js';
import { currencyTrail } from '../model/activity.js';
import {
  loadRelated,
  type FormField,
  type FormSectionModel,
  type FormViewModel,
} from '../model/form-view.js';
import { formatValue } from '../model/format.js';
import { lineTexts } from '../model/lines.js';
import { stepName, withOld } from '../model/old-names.js';
import { printViews } from '../model/print.js';
import type { DocLike, OldNames } from '../model/source.js';
import { fmtOf } from '../model/views.js';
import { CellText } from './cell-text.js';
import { WidgetView } from './component-view.js';
import { useApp } from './context.js';
import { usePhone } from './phone.js';
import { RecordCards } from './record-cards.js';

export function ReadOnly({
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
export function RelatedLists({
  object,
  id,
  version,
  typed,
}: {
  object: string;
  id: string;
  version: number | undefined;
  /** Objects whose records are rows of the form above. */
  typed: readonly string[];
}) {
  const { source, model, me, lang } = useApp();
  const phone = usePhone();
  const related = useQuery({
    queryKey: ['related', object, id, lang, version, typed.join()],
    queryFn: () => loadRelated(source, model, object, id, { lang, roles: me.roles }, typed),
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

export function History({ def, id, doc }: { def: ObjectDef; id: string; doc: object }) {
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

/** The key values of a record in one line under its title (faz-21/01c). */
export function Summary({ vm, label: name }: { vm: FormViewModel; label: string }) {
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
export function Sections({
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
export function PrintAction({ object, id }: { object: string; id: string }) {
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
