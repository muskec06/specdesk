// SPDX-License-Identifier: AGPL-3.0-or-later
import { refValue } from '../model/fetched.js';
import { clearedLinks } from '../model/filters.js';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../components/button.js';
import { t } from '../i18n-more.js';
import { sayError, sayErrorLine } from '../model/say-error.js';
import { quickEntry } from '../model/dashboard.js';
import type { RecordBlockModel } from '../model/dashboard-models.js';
import { recordTitle } from '../model/format.js';
import { SourceError, type ApiIssue } from '../model/source.js';
import { objectDef } from '../model/views.js';
import { useApp } from './context.js';
import { FieldEditor } from './field-editor.js';
import { labelClass, toApi } from './widgets.js';
import { widgetEdits } from '../model/components.js';

/** A `record` block (faz-12/03c): one record's fields and changes, or a quick-entry form. */
export function RecordBlock({ b, card }: { b: RecordBlockModel; card: string }) {
  const { lang } = useApp();
  if (b.form) return <QuickEntry b={b} card={card} />;
  return (
    <section className={card} aria-label={b.label}>
      <header className="mb-2 flex items-baseline gap-2">
        <h2 className="flex-1 text-sm font-semibold">{b.label}</h2>
        {b.href ? (
          <Link to={b.href} className="text-sm font-medium underline">
            {b.title}
          </Link>
        ) : null}
      </header>
      {b.title ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          {b.fields.map((f) => (
            <div key={f.name} className="contents">
              <dt className="text-muted">{f.label}</dt>
              <dd className="min-w-0 truncate">
                {f.href ? <Link to={f.href}>{f.text}</Link> : f.text}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-sm text-muted">{t('dash.noRecord', lang)}</p>
      )}
      {b.history?.length ? (
        <section className="mt-3" aria-label={t('form.history', lang)}>
          <h3 className="mb-1 text-xs font-medium text-muted">{t('form.history', lang)}</h3>
          <ol className="flex flex-col gap-1 border-l-2 border-border pl-3 text-xs">
            {b.history.map((h, i) => (
              <li key={i}>
                <span className="text-muted">{h.at}</span> · {h.what}
                {h.changes.length ? <span> — {h.changes.join('; ')}</span> : null}
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </section>
  );
}

function QuickEntry({ b, card }: { b: RecordBlockModel; card: string }) {
  const { model, source, lang, me } = useApp();
  const client = useQueryClient();
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [issues, setIssues] = useState<ApiIssue[]>([]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<{ title: string; href: string } | undefined>();
  const def = objectDef(model, b.object);
  const o = { lang, roles: me.roles, userId: me.user.id };
  const vm = quickEntry(model, b.object, b.fieldNames, o, { values, issues });
  const prefix = `q-${b.object}`;
  const save = async () => {
    if (busy) return;
    setBusy(true);
    setSaved(undefined);
    try {
      const input: Record<string, unknown> = {};
      for (const f of vm.fields) {
        const fd = def.fields.find((x) => x.name === f.name);
        if (!fd || f.readonly) continue;
        const v = toApi(fd.type, f.value);
        if (v !== null) input[f.name] = v;
      }
      const created = await source.insert(b.object, input);
      setValues({});
      setIssues([]);
      setSaved({ title: recordTitle(def, created), href: `/${b.object}/${created.id}` });
      void client.invalidateQueries({ queryKey: ['list', b.object] });
      void client.invalidateQueries({ queryKey: ['page'] });
    } catch (e) {
      setIssues(
        e instanceof SourceError
          ? e.issues
          : [{ target: b.object, code: 'UI001', message: String(e) }],
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className={card} aria-label={b.label}>
      <h2 className="mb-2 text-sm font-semibold">{b.label}</h2>
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {vm.fields.map((f) => {
          const fd = def.fields.find((x) => x.name === f.name)!;
          const id = `${prefix}-${f.name}`;
          return (
            <div key={f.name} className="flex flex-col gap-1">
              {fd.type === 'bool' && !widgetEdits(fd) ? null : (
                <label htmlFor={id} className={labelClass(f.required)}>
                  {f.label}
                </label>
              )}
              <FieldEditor
                object={b.object}
                record={Object.fromEntries(vm.fields.map((x) => [x.name, x.value]))}
                said={f.error && sayError(f.error, lang, model, `${b.object}.${f.name}`)}
                id={id}
                field={fd}
                label={f.label}
                value={f.value}
                text={f.text}
                error={f.error}
                options={f.options}
                onChange={(v) =>
                  setValues((s) => ({
                    ...s,
                    ...clearedLinks(def.fields, f.name, v, s),
                    [f.name]: v,
                  }))
                }
                valueOf={(n) =>
                  refValue(def.fields, n, (m) => vm.fields.find((x) => x.name === m)?.value)
                }
                lang={lang}
              />
              {f.error ? (
                <p id={`${id}-error`} className="text-xs text-danger">
                  {sayError(f.error, lang, model, `${b.object}.${f.name}`)}
                </p>
              ) : null}
            </div>
          );
        })}
        {vm.errors.map((e) => (
          <p key={e} className="text-xs text-danger" role="alert">
            {sayErrorLine(e, model, lang)}
          </p>
        ))}
        <div className="flex items-center gap-2">
          <Button type="submit" variant="primary" size="sm" loading={busy}>
            {t('action.save', lang)}
          </Button>
          {saved ? (
            <span role="status" className="text-xs text-muted">
              {t('form.saved', lang)}: <Link to={saved.href}>{saved.title}</Link>
            </span>
          ) : null}
        </div>
      </form>
    </section>
  );
}
