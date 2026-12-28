// SPDX-License-Identifier: AGPL-3.0-or-later
import { studioName } from '../model/studio-names.js';
import { CARD, STACK } from './studio-parts.js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, Navigate, NavLink, useNavigate, useParams } from 'react-router';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { ErrorState, Spinner } from '../components/feedback.js';
import { Checkbox, Input, NativeSelect } from '../components/fields.js';
import { SourceError } from '../model/source.js';
import { t } from '../i18n-studio.js';
import {
  labelFor,
  setPlainLang,
  nameFrom,
  newFieldsOps,
  NO_FIELD,
  shortFields,
} from '../model/object-editor.js';
import { newPageOps, pageNames } from '../model/page-names.js';
import { studioModel, type StudioKind, type StudioPlan } from '../model/studio.js';
import { useSpecModel, useSpecRoles } from './studio-draft.js';
import { RolePicks } from './role-picks.js';
import { useApp } from './context.js';
import { NewFields } from './new-fields.js';
import { lazyPage } from './lazy-page.js';
import { MenuEditor } from './menu-editor.js';
import { ObjectEditor, PackageFields } from './object-editor.js';
import { SourceEditor } from './source-editor.js';

/** Fetched as soon as the studio is open, so that a click finds it there (faz-34/01). */
const ViewEditor = lazyPage(() => import('./view-editor.js').then((m) => m.ViewEditor));
const FirstViews = lazyPage(() => import('./view-editor.js').then((m) => m.FirstViews));
/** Only for people who bring sheets along. */
const FormEditor = lazyPage(() => import('./form-editor.js').then((m) => m.FormEditor));
/** Objects and lists are changed far more often than pages (faz-32/01). */
const PageEditor = lazyPage(() => import('./page-editor.js').then((m) => m.PageEditor));
/** The settings of the app: seldom, and more of them come (faz-33/01). */
const AppEditor = lazyPage(() => import('./app-editor.js').then((m) => m.AppEditor));
const SignalsEditor = lazyPage(() => import('./signals-editor.js').then((m) => m.SignalsEditor));
const ThemeEditor = lazyPage(() => import('./theme-editor.js').then((m) => m.ThemeEditor));
const FromSheet = lazyPage(() => import('./from-sheet.js').then((m) => m.FromSheet));
const KINDS: StudioKind[] = ['object', 'view', 'page', 'app'];

/** Studio shell (D-091): objects, views and pages of the spec, and the check results. */
export function StudioPage() {
  const { source, me, lang } = useApp();
  const model = useSpecModel();
  // Set here, above every editor: a plain text is in the app's first language (D-237).
  setPlainLang(model.app.languages?.[0]);
  const { kind, name } = useParams();
  const [mode, setMode] = useState<'editor' | 'source'>('editor');
  useEffect(() => {
    void ViewEditor.ahead().then(() => FirstViews.ahead());
  }, []);
  const q = useQuery({
    queryKey: ['studio', 'check'],
    queryFn: () => source.studioCheck!(),
    enabled: Boolean(me.studio && source.studioCheck),
  });
  const files = useQuery({
    queryKey: ['studio', 'files'],
    queryFn: () => source.studioFiles!(),
    enabled: Boolean(me.studio && source.studioFiles),
  });
  const app = useQuery({
    queryKey: ['studio', 'file', 'views/_app.yaml'],
    queryFn: () => source.studioFile!('views/_app.yaml'),
    enabled: Boolean(me.studio && source.studioFile),
    retry: false,
  });
  if (!me.studio || !source.studioCheck) return <Navigate to="/" replace />;
  if (q.isPending) return <Spinner label={t('state.loading', lang)} />;
  if (q.isError)
    return (
      <ErrorState
        lang={lang}
        lines={[q.error instanceof Error ? q.error.message : String(q.error)]}
        onRetry={() => void q.refetch()}
      />
    );
  const vm = studioModel(
    model,
    q.data,
    lang,
    kind && name ? { kind, name } : undefined,
    files.data?.map((f) => f.path) ?? [],
    pageNames(app.data?.text ?? ''),
  );

  const tabs =
    vm.selected && vm.selected.source !== 'read-only' && source.studioWrite ? (
      <div role="tablist" className="flex gap-1">
        {(['editor', 'source'] as const).map((m) => (
          <Button
            key={m}
            role="tab"
            size="sm"
            aria-selected={mode === m}
            variant={mode === m ? 'secondary' : 'ghost'}
            onClick={() => setMode(m)}
          >
            {t(`studio.${m}`, lang)}
          </Button>
        ))}
      </div>
    ) : null;

  return (
    <div className="flex flex-col gap-4 md:flex-row md:gap-6">
      <aside
        className="flex w-full flex-col gap-4 md:w-44 md:shrink-0"
        aria-label={t('studio.title', lang)}
      >
        <h1 className="text-xl font-semibold">{t('studio.title', lang)}</h1>
        {KINDS.map((k) => {
          const of = vm.items.filter((i) => i.kind === k);
          if (!of.length) return null;
          return (
            <div key={k} role="group" aria-label={t(`studio.${k}`, lang)} className="flex flex-col">
              <p className="px-2 text-xs font-medium tracking-wide text-muted uppercase">
                {t(`studio.${k}`, lang)}
              </p>
              {of.map((i) => (
                <NavLink
                  key={i.route}
                  to={i.route}
                  className={({ isActive }) =>
                    cn(
                      'flex justify-between rounded-sd-sm px-2 py-1.5 text-sm',
                      isActive ? 'bg-accent-soft font-medium text-accent' : 'hover:bg-surface-2',
                    )
                  }
                >
                  <span>{i.label}</span>
                  {i.errors ? (
                    <span
                      className="text-danger"
                      aria-label={t('studio.errors', lang, { n: i.errors })}
                    >
                      {i.errors}
                    </span>
                  ) : null}
                </NavLink>
              ))}
            </div>
          );
        })}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        {source.studioPlan ? <Migration /> : null}
        <section className="flex flex-col gap-3">
          {vm.selected ? (
            <>
              <header className="flex flex-wrap items-end gap-x-3 gap-y-2">
                <div className="min-w-0 flex-1">
                  <h2 className="text-xl font-semibold">{vm.selected.label}</h2>
                  {vm.selected.source === 'read-only' ? null : (
                    <p className="text-xs text-muted">
                      {t('studio.file', lang)}: <code>{vm.selected.file}</code>
                    </p>
                  )}
                </div>
                {tabs}
              </header>
              {vm.selected.package ? (
                <p className="text-sm text-muted">
                  {t(vm.selected.source === 'extend' ? 'studio.extends' : 'studio.readOnly', lang, {
                    name: vm.selected.name,
                    pkg: vm.selected.package,
                  })}
                </p>
              ) : null}
              {vm.selected.source === 'read-only' ? (
                <PackageFields object={vm.selected.name} />
              ) : null}
              {vm.selected.source === 'read-only' ? null : mode === 'source' &&
                source.studioWrite ? (
                <SourceEditor
                  key={vm.selected.file}
                  path={vm.selected.file}
                  checked={q.data.diagnostics.filter((d) => d.file === vm.selected!.file)}
                />
              ) : vm.selected.kind === 'app' &&
                vm.selected.name === 'theme' &&
                source.studioFile &&
                source.studioPatch ? (
                <ThemeEditor
                  checked={q.data.diagnostics.filter((d) => d.file === vm.selected!.file)}
                />
              ) : vm.selected.kind === 'app' &&
                vm.selected.name === 'settings' &&
                source.studioFile &&
                source.studioPatch ? (
                <AppEditor
                  checked={q.data.diagnostics.filter((d) => d.file === vm.selected!.file)}
                />
              ) : vm.selected.kind === 'app' &&
                vm.selected.name === 'forms' &&
                source.studioFile &&
                source.studioPatch ? (
                <FormEditor
                  files={files.data?.map((f) => f.path) ?? []}
                  checked={q.data.diagnostics.filter((d) => d.file === vm.selected!.file)}
                />
              ) : vm.selected.kind === 'app' &&
                vm.selected.name === 'signals' &&
                source.studioFile &&
                source.studioPatch ? (
                <SignalsEditor
                  checked={q.data.diagnostics.filter((d) => d.file === vm.selected!.file)}
                />
              ) : vm.selected.kind === 'app' && source.studioFile && source.studioPatch ? (
                <MenuEditor
                  checked={q.data.diagnostics.filter((d) => d.file === vm.selected!.file)}
                />
              ) : vm.selected.kind === 'page' && source.studioFile && source.studioPatch ? (
                <PageEditor
                  key={`${vm.selected.file}/${vm.selected.name}`}
                  path={vm.selected.file}
                  page={vm.selected.name}
                  checked={q.data.diagnostics.filter((d) => d.file === vm.selected!.file)}
                />
              ) : vm.selected.kind === 'view' &&
                source.studioWrite &&
                files.data &&
                !files.data.some((f) => f.path === vm.selected!.file) ? (
                <FirstViews
                  key={vm.selected.file}
                  path={vm.selected.file}
                  object={vm.selected.name}
                />
              ) : vm.selected.kind === 'view' && source.studioFile && source.studioPatch ? (
                <ViewEditor
                  key={vm.selected.file}
                  path={vm.selected.file}
                  object={vm.selected.name}
                  checked={q.data.diagnostics.filter((d) => d.file === vm.selected!.file)}
                />
              ) : vm.selected.kind === 'object' && source.studioFile && source.studioPatch ? (
                <ObjectEditor
                  key={vm.selected.file}
                  path={vm.selected.file}
                  extend={vm.selected.source === 'extend' ? vm.selected.name : undefined}
                  checked={q.data.diagnostics.filter((d) => d.file === vm.selected!.file)}
                />
              ) : (
                <p className="mt-2 text-sm">{t('studio.soon', lang)}</p>
              )}
            </>
          ) : (
            <>
              <p className="text-sm text-muted">{t('studio.pick', lang)}</p>
              {source.studioCreateObject ? <NewObject /> : null}
              {source.studioPropose && source.studioPlan && source.importFile ? (
                <FromSheet />
              ) : null}
              {app.data ? <NewPage text={app.data.text} tag={app.data.tag} /> : null}
            </>
          )}
        </section>
        <section aria-label={t('studio.check', lang)} className={cn(CARD, 'flex flex-col gap-2')}>
          <h2 className="text-sm font-semibold">
            {t('studio.check', lang)}:{' '}
            <span className={vm.ok && !vm.groups.length ? 'text-success' : 'text-danger'}>
              {vm.groups.length
                ? t('studio.errors', lang, {
                    n: vm.groups.reduce((n, g) => n + g.diagnostics.length, 0),
                  })
                : t('studio.ok', lang)}
            </span>
          </h2>
          {vm.groups.map((g) => (
            <div key={g.file} className="flex flex-col gap-1">
              <p className="text-sm font-medium">
                {g.item ? <Link to={g.item.route}>{g.file}</Link> : g.file}
              </p>
              <ul className="flex flex-col gap-1 pl-3 text-sm">
                {g.diagnostics.map((d, i) => (
                  <li key={i}>
                    <span className="font-mono">
                      {d.line} {d.code}
                    </span>{' '}
                    {d.message}
                    <span className="block text-muted">{d.hint}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {vm.warnings.length ? (
            <div className="flex flex-col gap-1">
              <p className="text-sm font-medium text-warning">
                {t('studio.warnings', lang, { n: vm.warnings.length })}
              </p>
              <ul className="flex flex-col gap-1 pl-3 text-sm">
                {vm.warnings.map((w, i) => (
                  <li key={i}>
                    <span className="font-mono">
                      {w.item ? <Link to={w.item.route}>{w.file}</Link> : w.file}:{w.line} {w.code}
                    </span>{' '}
                    {w.message}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}

/** A new object: its name, its first fields and who may change it. */
function NewObject() {
  const { source, lang } = useApp();
  const roles = useSpecRoles();
  const client = useQueryClient();
  const navigate = useNavigate();
  const first = { ...NO_FIELD, label: t('studio.name', lang), required: true };
  const [title, setTitle] = useState('');
  // Asked, not assumed: nobody may change the records until a role is ticked (faz-20/03).
  const [change, setChange] = useState<string[]>([]);
  const [unread, setUnread] = useState<string[]>([]);
  const [fields, setFields] = useState([first]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const read = roles.filter((r) => !unread.includes(r));
  const name = nameFrom(title);
  /** `more`: stay here for the next one, with the same roles ticked. */
  const create = async (more: boolean) => {
    const ops = newFieldsOps([], fields, lang);
    if (typeof ops === 'string') return setError(ops);
    setBusy(true);
    setError('');
    try {
      const { tag } = await source.studioCreateObject!(name, shortFields(ops), {
        change,
        read: read.filter((r) => !change.includes(r)),
      });
      // Labels, formats and defaults are more than the short form holds.
      const label = labelFor(title, lang);
      await source.studioPatch!(
        `objects/${name}.yaml`,
        [...(label ? [{ at: 'label', set: label }] : []), ...ops],
        { dryRun: false, ...(tag === undefined ? {} : { base: tag }) },
      );
      await client.invalidateQueries({ queryKey: ['studio'] });
      if (!more) return void navigate(`/studio/object/${name}`);
      setTitle('');
      setFields([first]);
    } catch (e) {
      setError(e instanceof SourceError ? (e.issues[0]?.message ?? e.message) : String(e));
    } finally {
      setBusy(false);
    }
  };
  const ready = name && change.length;
  return (
    <form
      aria-label={t('studio.newObject', lang)}
      className={cn(CARD, 'flex flex-col items-start gap-3')}
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) void create(false);
      }}
    >
      <label className={STACK}>
        {t('studio.objectName', lang)}
        <Input value={title} onChange={(e) => setTitle(e.target.value)} className="w-48" />
      </label>
      <NewFields fields={fields} onChange={setFields} />
      <div className="flex w-full flex-col gap-1">
        <RolePicks
          legend={t('studio.mayChange', lang)}
          name={t('studio.mayChange', lang)}
          hint={t('studio.pickRole', lang)}
          roles={roles}
          value={change}
          onChange={setChange}
        />
        <RolePicks
          legend={t('studio.mayRead', lang)}
          name={t('studio.mayRead', lang)}
          roles={roles}
          value={read}
          fixed={change}
          onChange={(on) => setUnread(roles.filter((r) => !on.includes(r)))}
        />
      </div>
      <div className="flex gap-2">
        <Button type="submit" variant="primary" loading={busy} disabled={!ready}>
          {t('studio.createObject', lang)}
        </Button>
        <Button variant="ghost" disabled={!ready || busy} onClick={() => void create(true)}>
          {t('studio.createAnother', lang)}
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </form>
  );
}

/**
 * "Spec changed, database not migrated" (D-097): the plan of the saved spec files and an
 * Apply button; after an apply the app loads the new model.
 */
function Migration() {
  const { source, lang, reloadModel } = useApp();
  const client = useQueryClient();
  const plan = useQuery({ queryKey: ['studio', 'plan'], queryFn: () => source.studioPlan!() });
  const [result, setResult] = useState<StudioPlan | null>(null);
  const [destructive, setDestructive] = useState(false);
  const [busy, setBusy] = useState(false);
  const apply = async () => {
    setBusy(true);
    try {
      const r = await source.studioApply!(destructive);
      setResult(r);
      setDestructive(false);
      if (r.applied) await reloadModel();
      else await client.invalidateQueries({ queryKey: ['studio', 'plan'] });
    } catch (e) {
      const lines =
        e instanceof SourceError ? e.issues.map((i) => `${i.code} ${i.message}`) : [String(e)];
      setResult({ ok: false, pending: true, applied: false, lines, summary: '' });
    } finally {
      setBusy(false);
    }
  };
  const p = plan.data;
  const show = p && (p.pending || !p.ok);
  if (!show && !result) return null;
  const refused = p ? !p.ok && p.pending : false;
  return (
    <section
      aria-label={t('studio.database', lang)}
      className={cn(CARD, 'flex flex-col gap-2 text-sm', show && 'border-l-4 border-l-warning')}
    >
      {show && p ? (
        <>
          <p className="font-semibold">
            {p.pending ? t('studio.notMigrated', lang) : t('studio.cannotMigrate', lang)}{' '}
            <span className="font-normal text-muted">{p.summary}</span>
          </p>
          {p.lines.length ? (
            <pre aria-label={t('studio.plan', lang)} className="overflow-auto text-xs">
              {p.lines.join('\n')}
            </pre>
          ) : null}
          {p.pending ? (
            <div className="flex flex-wrap items-center gap-3">
              {refused ? (
                <label className="flex items-center gap-1">
                  <Checkbox
                    checked={destructive}
                    onCheckedChange={(v) => setDestructive(v === true)}
                  />
                  {t('studio.allowDestructive', lang)}
                </label>
              ) : null}
              <Button
                size="sm"
                loading={busy}
                disabled={refused && !destructive}
                onClick={() => void apply()}
              >
                {t('studio.apply', lang)}
              </Button>
            </div>
          ) : null}
        </>
      ) : null}
      {result ? (
        <div role={result.ok ? 'status' : 'alert'} className="flex flex-col gap-1">
          <p className={result.ok ? 'text-success' : 'text-danger'}>
            {result.ok ? t('studio.applied', lang) : t('studio.applyFailed', lang)} {result.summary}
          </p>
          {!result.ok && result.lines.length ? (
            <pre className="overflow-auto text-xs">{result.lines.join('\n')}</pre>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/** New dashboard or page in `views/_app.yaml` with one text block (Phase 7/07a). */
function NewPage({ text, tag }: { text: string; tag: string }) {
  const { source, lang } = useApp();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [type, setType] = useState<'dashboard' | 'page'>('dashboard');
  const [error, setError] = useState('');
  const create = async () => {
    const ops = newPageOps(text, name, type, lang);
    if (typeof ops === 'string') return setError(ops);
    setError('');
    try {
      await source.studioPatch!('views/_app.yaml', ops, { dryRun: false, base: tag });
      await client.invalidateQueries({ queryKey: ['studio'] });
      void navigate(`/studio/page/${name.trim()}`);
    } catch (e) {
      setError(e instanceof SourceError ? (e.issues[0]?.message ?? e.message) : String(e));
    }
  };
  return (
    <form
      aria-label={t('studio.newPage', lang)}
      className={cn(CARD, 'flex flex-wrap items-end gap-3')}
      onSubmit={(e) => {
        e.preventDefault();
        void create();
      }}
    >
      <label className={STACK}>
        {t('studio.pageName', lang)}
        <Input value={name} onChange={(e) => setName(e.target.value)} className="w-40" />
      </label>
      <label className={STACK}>
        {t('studio.pageType', lang)}
        <NativeSelect
          value={type}
          onChange={(e) => setType(e.target.value as 'dashboard' | 'page')}
          className="w-auto min-w-36"
        >
          {(['dashboard', 'page'] as const).map((k) => (
            <option key={k} value={k}>
              {studioName('block', k, lang)}
            </option>
          ))}
        </NativeSelect>
      </label>
      <Button type="submit" variant="secondary" disabled={!name.trim()}>
        {t('studio.createPage', lang)}
      </Button>
      {error ? (
        <p role="alert" className="w-full text-sm text-danger">
          {error}
        </p>
      ) : null}
    </form>
  );
}
