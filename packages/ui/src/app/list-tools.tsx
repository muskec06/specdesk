// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ObjectDef } from '@specdesk/spec/browser';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '../components/button.js';
import { Icon } from '../components/icon.js';
import { Checkbox, Input, NativeSelect } from '../components/fields.js';
import { Dialog } from '../components/overlays.js';
import { label, t } from '../i18n.js';
import { SourceError } from '../model/source.js';
import {
  copyHref,
  savedKey,
  runBulk,
  type BulkResult,
  type ListDraft,
  type ListViewModel,
} from '../model/views.js';
import { keepText } from '../model/trash.js';
import { useApp } from './context.js';
import { useUndo } from './undo.js';
import { Widget, toApi } from './widgets.js';

const issueText = (e: unknown): string =>
  e instanceof SourceError ? e.lines().join('\n') : e instanceof Error ? e.message : String(e);

/**
 * Saved filters (D-053): pick one to apply its query, save the current query under a name
 * (optionally shared with the tenant), delete an own filter while it is applied.
 */
export function SavedFilters({
  object,
  vm,
  query,
  draft = {},
  onApply,
  onReset,
}: {
  object: string;
  vm: ListViewModel;
  query: string;
  /** Columns or density changed on screen (faz-16/03b): saved with the view. */
  draft?: ListDraft;
  onApply: (query: string) => void;
  /** Drops the on-screen changes. */
  onReset?: () => void;
}) {
  const { source, lang } = useApp();
  const client = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [shared, setShared] = useState(false);
  const [error, setError] = useState<string>();
  const active = vm.saved.find((f) => f.active);
  const refresh = () => client.invalidateQueries({ queryKey: ['list', object] });
  const view = vm.applied;
  const dirty = vm.draft === true || !!draft.columns || !!draft.density;
  const layout = {
    ...(draft.columns ? { columns: draft.columns } : {}),
    ...(draft.density ? { density: draft.density } : {}),
  };
  const act = (p: Promise<unknown>) =>
    void p
      .then(() => {
        setError(undefined);
        onReset?.();
        return refresh();
      })
      .catch((err: unknown) => setError(issueText(err)));

  async function save(e: FormEvent) {
    e.preventDefault();
    try {
      await source.saveFilter({ object, name, query: savedKey(query), shared, ...layout });
      setSaving(false);
      onReset?.();
      setName('');
      setShared(false);
      setError(undefined);
      await refresh();
    } catch (err) {
      setError(issueText(err));
    }
  }

  if (saving) {
    return (
      <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => void save(e)}>
        <Input
          aria-label={t('saved.name', lang)}
          placeholder={t('saved.name', lang)}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="w-48"
          autoFocus
          required
        />
        {vm.canCreate ? (
          <label className="flex items-center gap-1 text-sm">
            <Checkbox checked={shared} onCheckedChange={setShared} />
            {t('saved.share', lang)}
          </label>
        ) : null}
        <Button type="submit" size="sm" variant="primary">
          {t('action.save', lang)}
        </Button>
        <Button size="sm" onClick={() => setSaving(false)}>
          {t('action.cancel', lang)}
        </Button>
        {error ? (
          <p role="alert" className="w-full text-xs text-danger">
            {error}
          </p>
        ) : null}
      </form>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {vm.saved.length ? (
        <NativeSelect
          aria-label={t('saved.pick', lang)}
          value={active?.id ?? ''}
          onChange={(e) => {
            const f = vm.saved.find((x) => x.id === e.target.value);
            onApply(f ? f.query : '');
          }}
        >
          <option value="">{t('saved.pick', lang)}</option>
          {vm.saved.map((f) => (
            <option key={f.id} value={f.id}>
              {f.shared ? `${f.name} · ${t('saved.shared', lang)}` : f.name}
            </option>
          ))}
        </NativeSelect>
      ) : null}
      {(savedKey(query) && !active) || dirty ? (
        <Button size="sm" variant="ghost" onClick={() => setSaving(true)}>
          {t(dirty ? 'view.saveAs' : 'saved.save', lang)}
        </Button>
      ) : null}
      {dirty && view?.mine ? (
        <Button size="sm" variant="ghost" onClick={() => act(source.updateFilter(view.id, layout))}>
          {t('view.update', lang, { name: view.name })}
        </Button>
      ) : null}
      {dirty ? (
        <Button size="sm" variant="ghost" onClick={onReset}>
          {t('view.reset', lang)}
        </Button>
      ) : null}
      {view && !view.default && source.setDefaultFilter ? (
        <Button size="sm" variant="ghost" onClick={() => act(source.setDefaultFilter!(view.id))}>
          {t('view.makeDefault', lang)}
        </Button>
      ) : null}
      {view?.default && source.clearDefaultFilter ? (
        <Button size="sm" variant="ghost" onClick={() => act(source.clearDefaultFilter!(object))}>
          {t('view.clearDefault', lang)}
        </Button>
      ) : null}
      {active?.mine ? (
        <Button
          size="sm"
          variant="ghost"
          aria-label={t('saved.delete', lang, { name: active.name })}
          onClick={() => void source.deleteFilter(active.id).then(refresh)}
        >
          <Icon name="close" />
        </Button>
      ) : null}
      {view?.dropped?.length ? (
        <p role="status" className="w-full text-xs text-muted">
          {t('view.dropped', lang, { name: view.name, fields: view.dropped.join(', ') })}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="w-full text-xs text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Actions on the selected rows: delete, or set one field (D-056). One request per row;
 * the result lists rows that failed with their error.
 */
export function BulkBar({
  def,
  vm,
  ids,
  onDone,
}: {
  def: ObjectDef;
  vm: ListViewModel;
  ids: string[];
  onDone: () => void;
}) {
  const { source, model, lang } = useApp();
  const undo = useUndo();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [field, setField] = useState('');
  const [value, setValue] = useState<unknown>(null);
  const [transition, setTransition] = useState('');
  const [title, setTitle] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BulkResult>();
  const fdef = def.fields.find((f) => f.name === field);
  const rows = vm.rows
    .filter((r) => ids.includes(r.id))
    .map((r) => ({ id: r.id, version: r.version, name: r.cells[0]?.text || r.id }));

  async function run(action: Parameters<typeof runBulk>[3]) {
    setBusy(true);
    const r = await runBulk(source, def.name, rows, action);
    setBusy(false);
    setConfirm(false);
    // The notice with "Undo" says how many were deleted; here only what failed.
    const gone = action.kind === 'delete' && !!source.restore;
    setResult(gone && !r.failed.length ? undefined : r);
    if (gone) undo.deleted(def.name, r.ok);
    setField('');
    setValue(null);
    setTransition('');
    onDone();
    await client.invalidateQueries({ queryKey: ['list', def.name] });
  }

  const report = result ? (
    <div role="status" className="text-sm">
      <p>{t('bulk.result', lang, { done: result.done, failed: result.failed.length })}</p>
      {result.failed.length ? (
        <ul className="text-xs text-danger">
          {result.failed.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      ) : null}
    </div>
  ) : null;
  if (!rows.length) return report;

  return (
    <div className="flex flex-col gap-2">
      <div
        role="toolbar"
        aria-label={t('bulk.toolbar', lang)}
        className="flex flex-wrap items-center gap-2 rounded-sd border border-border bg-surface-2 px-pad py-1.5 text-sm max-sm:sticky max-sm:bottom-0 max-sm:z-20"
      >
        <span>{t('list.selected', lang, { n: rows.length })}</span>
        {vm.canCreate && rows.length === 1 ? (
          <Button
            size="sm"
            icon="files"
            onClick={() => void navigate(copyHref(def.name, rows[0]!.id))}
          >
            {t('action.copy', lang)}
          </Button>
        ) : null}
        {vm.bulk.length ? (
          <>
            <NativeSelect
              aria-label={t('bulk.field', lang)}
              value={field}
              onChange={(e) => {
                setField(e.target.value);
                setValue(null);
                setTitle('');
              }}
            >
              <option value="">{t('bulk.field', lang)}</option>
              {vm.bulk.map((n) => {
                const f = def.fields.find((x) => x.name === n)!;
                return (
                  <option key={n} value={n}>
                    {label(f.label, lang)}
                  </option>
                );
              })}
            </NativeSelect>
            {fdef ? (
              <>
                <div className="w-56 max-sm:w-full">
                  <Widget
                    id="bulk-value"
                    field={fdef}
                    label={label(fdef.label, lang)}
                    ariaLabel={t('bulk.value', lang)}
                    value={value}
                    text={title}
                    options={fdef.options?.map((o) => ({
                      value: o.value,
                      label: label(o.label, lang),
                    }))}
                    onChange={setValue}
                    onTitle={(_id, x) => setTitle(x)}
                    lang={lang}
                  />
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  loading={busy}
                  onClick={() => void run({ kind: 'set', field, value: toApi(fdef.type, value) })}
                >
                  {t('bulk.apply', lang)}
                </Button>
              </>
            ) : null}
          </>
        ) : null}
        {vm.transitions.length ? (
          <>
            <NativeSelect
              aria-label={t('bulk.transition', lang)}
              value={transition}
              onChange={(e) => setTransition(e.target.value)}
            >
              <option value="">{t('bulk.transition', lang)}</option>
              {vm.transitions.map((tr) => (
                <option key={tr.name} value={tr.name}>
                  {tr.label}
                </option>
              ))}
            </NativeSelect>
            {transition ? (
              <Button
                size="sm"
                variant="primary"
                loading={busy}
                onClick={() => void run({ kind: 'transition', name: transition })}
              >
                {t('bulk.run', lang)}
              </Button>
            ) : null}
          </>
        ) : null}
        {vm.canDelete ? (
          <Button
            size="sm"
            variant="danger-quiet"
            icon="trash"
            className="ml-auto"
            onClick={() => setConfirm(true)}
          >
            {t('bulk.delete', lang)}
          </Button>
        ) : null}
      </div>
      {report}
      <Dialog
        open={confirm}
        onOpenChange={setConfirm}
        title={t('bulk.deleteTitle', lang, { n: rows.length })}
        description={`${t('bulk.deleteText', lang)} ${keepText(model, lang)}`}
        footer={
          <>
            <Button onClick={() => setConfirm(false)}>{t('action.cancel', lang)}</Button>
            <Button variant="danger" loading={busy} onClick={() => void run({ kind: 'delete' })}>
              {t('action.delete', lang)}
            </Button>
          </>
        }
      />
    </div>
  );
}
