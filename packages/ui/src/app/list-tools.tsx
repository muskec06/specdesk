// SPDX-License-Identifier: AGPL-3.0-or-later
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Button } from '../components/button.js';
import { Icon } from '../components/icon.js';
import { Checkbox, Input, NativeSelect } from '../components/fields.js';
import { t } from '../i18n.js';
import { savedKey, type ListDraft, type ListViewModel } from '../model/list-view.js';
import { useApp } from './context.js';
import { sayProblem } from '../model/say-error.js';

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
  const { source, model, lang } = useApp();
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
      .catch((err: unknown) => setError(sayProblem(err, lang, model)));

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
      setError(sayProblem(err, lang, model));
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
      {view?.gone ? (
        <p role="status" className="w-full text-xs text-warning">
          {t('view.gone', lang, { name: view.name, what: view.gone.join(', ') })}{' '}
          {view.mine ? (
            <button
              type="button"
              className="underline"
              onClick={() =>
                act(
                  source
                    .updateFilter(view.id, { query: view.fits! })
                    .then(() => onApply(view.fits!)),
                )
              }
            >
              {t('view.keepRest', lang)}
            </button>
          ) : null}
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
