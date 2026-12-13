// SPDX-License-Identifier: AGPL-3.0-or-later
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../components/button.js';
import { Spinner } from '../components/feedback.js';
import { Checkbox, Input, NativeSelect } from '../components/fields.js';
import { t } from '../i18n.js';
import { objectFields } from '../model/object-editor.js';
import type { StudioDiagnostic } from '../model/studio.js';
import {
  addListViewOps,
  listOps,
  listSettings,
  objectViews,
  removeViewOps,
  viewRoute,
  type ListSettings,
  type SortKey,
} from '../model/view-editor.js';
import { useApp } from './context.js';
import { useStudioDraft } from './studio-draft.js';

/** Views of one object (Phase 7/04a): list view settings and a text preview with sample data. */
export function ViewEditor({
  path,
  object,
  checked,
}: {
  path: string;
  object: string;
  checked: StudioDiagnostic[];
}) {
  const { source, lang } = useApp();
  const d = useStudioDraft(path, checked);
  const [picked, setPicked] = useState<string | undefined>();
  const [newView, setNewView] = useState('');
  const objectFile = useQuery({
    queryKey: ['studio', 'file', `objects/${object}.yaml`],
    queryFn: () => source.studioFile!(`objects/${object}.yaml`),
  });
  const { views, error } = objectViews(d.text ?? '', lang, d.diagnostics);
  const current = views.find((v) => v.name === picked) ?? views.find((v) => v.type === 'list');
  const route = current ? viewRoute(object, current.name) : undefined;
  const preview = useQuery({
    queryKey: ['studio', 'preview', path, d.file.data?.tag, JSON.stringify(d.ops), route],
    queryFn: () => source.studioPreview!(path, d.ops, route!),
    enabled: Boolean(route && source.studioPreview && d.file.data),
    placeholderData: (prev) => prev,
  });

  if (d.file.isPending) return <Spinner label={t('state.loading', lang)} />;
  if (d.file.isError) return <p className="text-sm text-danger">{String(d.file.error)}</p>;
  const fields = objectFields(objectFile.data?.text ?? '').rows.map((r) => r.name);

  return (
    <section aria-label={t('studio.views', lang)} className="flex flex-col gap-3">
      <h3 className="font-semibold">{t('studio.views', lang)}</h3>
      {d.bar}
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      <div className="flex flex-wrap items-center gap-2" role="tablist">
        {views.map((v) => (
          <Button
            key={v.name}
            role="tab"
            aria-selected={v.name === current?.name}
            variant={v.name === current?.name ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setPicked(v.name)}
          >
            {v.name} <span className="text-muted">({v.type})</span>
            {v.problems.length ? <span className="text-danger"> !</span> : null}
          </Button>
        ))}
        <Input
          aria-label={t('studio.newView', lang)}
          placeholder={t('studio.newView', lang)}
          value={newView}
          onChange={(e) => setNewView(e.target.value)}
          className="w-36"
        />
        <Button
          variant="secondary"
          size="sm"
          disabled={!newView.trim()}
          onClick={() => {
            const r = addListViewOps(views, newView, fields.slice(0, 4));
            d.add(r);
            if (typeof r !== 'string') {
              setPicked(newView.trim());
              setNewView('');
            }
          }}
        >
          {t('studio.addView', lang)}
        </Button>
      </div>
      {current ? (
        <div className="flex flex-col gap-3">
          {current.problems.map((p, i) => (
            <p key={i} className="text-sm text-danger">
              <span className="font-mono">{p.code}</span> {p.message}{' '}
              <span className="text-muted">{p.hint}</span>
            </p>
          ))}
          {current.type === 'list' ? (
            // Edits wait for the dry run of the last one: settings are read from its text.
            <fieldset disabled={d.pendingCheck} className="contents">
              <ListForm
                key={`${current.name}/${d.version}`}
                view={current.name}
                settings={listSettings(d.text ?? '', current.name)}
                fields={fields}
                onOps={d.add}
              />
            </fieldset>
          ) : (
            <p className="text-sm text-muted">{t('studio.viewSoon', lang)}</p>
          )}
          <div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                d.add(removeViewOps(current.name));
                setPicked(undefined);
              }}
            >
              {t('studio.removeView', lang, { name: current.name })}
            </Button>
          </div>
          {route && source.studioPreview ? (
            <figure className="flex flex-col gap-1">
              <figcaption className="text-sm font-medium">
                {t('studio.preview', lang)} <code className="text-muted">{route}</code>
              </figcaption>
              <pre
                aria-label={t('studio.preview', lang)}
                className="overflow-auto rounded-sd-sm bg-surface-2 p-2 text-xs"
              >
                {preview.data?.text ?? (preview.isError ? String(preview.error) : '…')}
              </pre>
            </figure>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function ListForm({
  view,
  settings,
  fields,
  onOps,
}: {
  view: string;
  settings: ListSettings;
  fields: string[];
  onOps: (ops: ReturnType<typeof listOps>) => void;
}) {
  const { lang } = useApp();
  const cols = settings.columns;
  const setCols = (columns: string[]) => onOps(listOps(view, settings, { columns }));
  const setSort = (sort: SortKey[]) => onOps(listOps(view, settings, { sort }));
  const move = (i: number, by: number) => {
    const next = [...cols];
    const [c] = next.splice(i, 1);
    next.splice(Math.max(0, Math.min(next.length, i + by)), 0, c!);
    setCols(next);
  };
  return (
    <div className="flex flex-col gap-3 text-sm">
      <div role="group" aria-label={t('studio.columns', lang)} className="flex flex-col gap-1">
        <p className="font-medium">{t('studio.columns', lang)}</p>
        <ol className="flex flex-col gap-1">
          {cols.map((c, i) => (
            <li key={c} className="flex items-center gap-1">
              <span className="w-40 font-mono">{c}</span>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`${c} ${t('studio.up', lang)}`}
                onClick={() => move(i, -1)}
              >
                ↑
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`${c} ${t('studio.down', lang)}`}
                onClick={() => move(i, 1)}
              >
                ↓
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label={`${c} ${t('studio.remove', lang)}`}
                onClick={() => setCols(cols.filter((x) => x !== c))}
              >
                ×
              </Button>
            </li>
          ))}
        </ol>
        <NativeSelect
          aria-label={t('studio.addColumn', lang)}
          value=""
          onChange={(e) => e.target.value && setCols([...cols, e.target.value])}
          className="w-56"
        >
          <option value="">{t('studio.addColumn', lang)}</option>
          {fields
            .filter((f) => !cols.includes(f))
            .map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
        </NativeSelect>
      </div>
      <div role="group" aria-label={t('studio.sort', lang)} className="flex flex-col gap-1">
        <p className="font-medium">{t('studio.sort', lang)}</p>
        {settings.sort.map((k, i) => (
          <div key={k.field} className="flex items-center gap-2">
            <span className="w-40 font-mono">{k.field}</span>
            <label className="flex items-center gap-1">
              <Checkbox
                aria-label={`${k.field} ${t('studio.descending', lang)}`}
                checked={k.desc}
                onCheckedChange={(v) =>
                  setSort(settings.sort.map((x, j) => (j === i ? { ...x, desc: v === true } : x)))
                }
              />
              {t('studio.descending', lang)}
            </label>
            <Button
              variant="ghost"
              size="sm"
              aria-label={`${k.field} ${t('studio.removeSort', lang)}`}
              onClick={() => setSort(settings.sort.filter((_, j) => j !== i))}
            >
              ×
            </Button>
          </div>
        ))}
        <NativeSelect
          aria-label={t('studio.addSort', lang)}
          value=""
          onChange={(e) =>
            e.target.value && setSort([...settings.sort, { field: e.target.value, desc: false }])
          }
          className="w-56"
        >
          <option value="">{t('studio.addSort', lang)}</option>
          {['record_name', 'created_at', 'updated_at', ...fields]
            .filter((f) => !settings.sort.some((k) => k.field === f))
            .map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
        </NativeSelect>
      </div>
      <div className="flex flex-wrap gap-3">
        <label className="flex flex-col gap-1">
          {t('studio.filter', lang)}
          <Input
            defaultValue={settings.filter}
            placeholder="active=true"
            onBlur={(e) => onOps(listOps(view, settings, { filter: e.target.value }))}
            className="w-64"
          />
        </label>
        <label className="flex flex-col gap-1">
          {t('studio.pageSize', lang)}
          <Input
            defaultValue={settings.pageSize}
            onBlur={(e) => onOps(listOps(view, settings, { pageSize: e.target.value }))}
            className="w-24"
          />
        </label>
      </div>
    </div>
  );
}
