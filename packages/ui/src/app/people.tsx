// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * People screen (faz-20/02b): admins add colleagues, change their roles, deactivate them and
 * make password links. A link that is not emailed is shown once and kept nowhere.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { Navigate } from 'react-router';
import { Button, IconButton } from '../components/button.js';
import { Avatar, Badge, ErrorState, Spinner, type Tone } from '../components/feedback.js';
import { Checkbox, Input, NativeSelect } from '../components/fields.js';
import { Icon } from '../components/icon.js';
import { Dialog, DropdownMenu, type MenuItem } from '../components/overlays.js';
import { t } from '../i18n-more.js';
import { LANG_NAMES, appLangs, type Lang } from '../i18n.js';
import { peopleError, peopleView, personHistory, type PersonRow } from '../model/people.js';
import { roleLabel } from '../model/role-label.js';
import type { LinkResult, PersonItem } from '../model/source-people.js';
import { useApp } from './context.js';
import { usePhone } from './phone.js';
import { SignInRulesButton, SignInsDialog } from './sign-in-rules.js';

const TONE: Record<PersonItem['status'], Tone> = {
  active: 'success',
  invited: 'accent',
  deactivated: 'neutral',
};

/** What to tell after a person was added or got a link. */
interface Fresh {
  name: string;
  email: string;
  link?: LinkResult | undefined;
}

export function PeoplePage() {
  const { source, model, me, lang, reload } = useApp();
  const client = useQueryClient();
  const phone = usePhone();
  const [fresh, setFresh] = useState<Fresh>();
  const [open, setOpen] = useState<
    { what: 'roles' | 'off' | 'step' | 'history' | 'sign-ins'; id: string } | 'add'
  >();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const q = useQuery({
    queryKey: ['people'],
    queryFn: () => source.people!.list(),
    enabled: Boolean(me.admin && source.people),
  });
  if (!me.admin || !source.people) return <Navigate to="/" replace />;
  if (q.isPending) return <Spinner label={t('state.loading', lang)} />;
  if (q.isError)
    return (
      <ErrorState
        lang={lang}
        lines={[peopleError(q.error, lang)]}
        onRetry={() => void q.refetch()}
      />
    );
  const api = source.people;
  const data = q.data;
  const vm = peopleView(data, lang, model.app);
  const chosen = typeof open === 'object' ? data.people.find((p) => p.id === open.id) : undefined;
  const nameOf = (p: PersonItem) => p.full_name ?? p.email;

  const show = (next: typeof open) => {
    setError(undefined);
    setOpen(next);
  };
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await f();
      setOpen(undefined);
    } catch (e) {
      setError(peopleError(e, lang));
    } finally {
      setBusy(false);
      void client.invalidateQueries({ queryKey: ['people'] });
      void client.invalidateQueries({ queryKey: ['members'] });
    }
  };
  const add = (input: { email: string; full_name?: string; roles: string[]; lang?: string }) =>
    run(async () => {
      const { person, link } = await api.add(input);
      setFresh({ name: nameOf(person), email: person.email, link });
    });
  const update = (id: string, next: { roles?: string[]; active?: boolean }) =>
    run(async () => {
      await api.update(id, next);
      if (next.active === false) setFresh(undefined);
      // Own roles decide what this app shows.
      if (id === me.user.id) reload();
    });
  const newLink = (r: PersonRow) =>
    run(async () => {
      setFresh({ name: r.name, email: r.email, link: await api.link(r.id) });
    });

  const menu = (r: PersonRow) => {
    const items: MenuItem[] = [
      ...(vm.links && r.id !== me.user.id && r.status !== 'deactivated'
        ? [
            {
              label: t(r.status === 'invited' ? 'people.inviteAgain' : 'people.resetLink', lang),
              onSelect: () => void newLink(r),
            },
          ]
        : []),
      { label: t('people.history', lang), onSelect: () => show({ what: 'history', id: r.id }) },
      ...(me.account && source.account
        ? [
            {
              label: t('people.signIns', lang),
              onSelect: () => show({ what: 'sign-ins', id: r.id }),
            },
          ]
        : []),
      ...(r.secondStep && r.id !== me.user.id && source.secondStep
        ? [
            {
              label: t('people.resetStep', lang),
              onSelect: () => show({ what: 'step', id: r.id }),
              danger: true,
            },
          ]
        : []),
      r.status === 'deactivated'
        ? {
            label: t('people.activate', lang),
            onSelect: () => void update(r.id, { active: true }),
          }
        : {
            label: t('people.deactivate', lang),
            onSelect: () => show({ what: 'off', id: r.id }),
            danger: true,
          },
    ];
    return (
      <div className="flex items-center justify-end gap-1">
        <Button size="sm" disabled={busy} onClick={() => show({ what: 'roles', id: r.id })}>
          {t('people.roles', lang)}
        </Button>
        <DropdownMenu
          trigger={
            <IconButton
              icon={<Icon name="more" />}
              size="sm"
              disabled={busy}
              aria-label={t('people.more', lang, { name: r.name })}
            />
          }
          items={items}
        />
      </div>
    );
  };
  const status = (r: PersonRow) => (
    <>
      <Badge tone={TONE[r.status]}>{r.statusText}</Badge>
      {r.secondStep ? (
        <>
          {' '}
          <Badge>{r.secondStep}</Badge>
        </>
      ) : null}
      {r.link ? <span className="block pt-0.5 text-xs text-muted">{r.link}</span> : null}
    </>
  );

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{vm.title}</h1>
        <div className="flex flex-wrap gap-2">
          {me.account && source.account ? <SignInRulesButton roles={data.roles} /> : null}
          <Button variant="primary" icon="plus" onClick={() => show('add')}>
            {t('people.add', lang)}
          </Button>
        </div>
      </div>
      {error && !open ? <ErrorState lang={lang} lines={[error]} /> : null}
      {fresh ? <FreshLink fresh={fresh} lang={lang} onClose={() => setFresh(undefined)} /> : null}
      {phone ? (
        <ul className="flex flex-col gap-2" aria-label={vm.title}>
          {vm.rows.map((r) => (
            <li key={r.id} className="rounded-sd-sm border border-border bg-surface p-3 text-sm">
              <div className="flex items-start gap-3">
                <Avatar name={r.name} />
                <div className="min-w-0 flex-1">
                  <p className="font-medium break-words">{r.name}</p>
                  {r.email !== r.name ? (
                    <p className="text-muted [overflow-wrap:anywhere]">{r.email}</p>
                  ) : null}
                  <p className="py-1">{r.roles}</p>
                  {status(r)}
                </div>
              </div>
              <div className="pt-2">{menu(r)}</div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="relative overflow-x-auto rounded-sd-sm border border-border">
          <table className="w-full border-collapse text-sm" aria-label={vm.title}>
            <thead className="bg-surface-2 text-left text-xs text-muted">
              <tr>
                {vm.columns.map((c) => (
                  <th key={c} className="px-pad py-1">
                    {c}
                  </th>
                ))}
                <th className="px-pad py-1">
                  <span className="sr-only">{t('people.actions', lang)}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {vm.rows.map((r) => (
                <tr
                  key={r.id}
                  className={
                    r.status === 'deactivated'
                      ? 'border-t border-border text-muted'
                      : 'border-t border-border'
                  }
                >
                  <td className="px-pad py-1.5 font-medium">{r.name}</td>
                  <td className="px-pad py-1.5">{r.email}</td>
                  <td className="px-pad py-1.5">{r.roles}</td>
                  <td className="px-pad py-1.5">{status(r)}</td>
                  <td className="px-pad py-1.5 whitespace-nowrap">{r.lastSeen}</td>
                  <td className="px-pad py-1.5">{menu(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open === 'add' ? (
        <AddDialog
          roles={data.roles}
          lang={lang}
          busy={busy}
          error={error}
          onClose={() => show(undefined)}
          onAdd={(input) => void add(input)}
        />
      ) : null}
      {chosen && typeof open === 'object' && open.what === 'roles' ? (
        <RolesDialog
          person={chosen}
          roles={data.roles}
          lang={lang}
          busy={busy}
          error={error}
          onClose={() => show(undefined)}
          onSave={(roles) => void update(chosen.id, { roles })}
        />
      ) : null}
      {chosen && typeof open === 'object' && open.what === 'history' ? (
        <HistoryDialog
          person={chosen}
          people={data.people}
          lang={lang}
          onClose={() => show(undefined)}
        />
      ) : null}
      {chosen && typeof open === 'object' && open.what === 'sign-ins' ? (
        <SignInsDialog id={chosen.id} name={nameOf(chosen)} onClose={() => show(undefined)} />
      ) : null}
      <Dialog
        open={chosen !== undefined && typeof open === 'object' && open.what === 'step'}
        onOpenChange={(o) => {
          if (!o) show(undefined);
        }}
        title={t('people.resetStepTitle', lang, { name: chosen ? nameOf(chosen) : '' })}
        description={t('people.resetStepText', lang)}
        footer={
          <>
            <Button onClick={() => show(undefined)}>{t('action.cancel', lang)}</Button>
            <Button
              variant="danger"
              loading={busy}
              onClick={() => void run(() => source.secondStep!.reset(chosen!.id))}
            >
              {t('people.resetStep', lang)}
            </Button>
          </>
        }
      >
        {error ? <ErrorState lang={lang} lines={[error]} /> : null}
      </Dialog>
      <Dialog
        open={chosen !== undefined && typeof open === 'object' && open.what === 'off'}
        onOpenChange={(o) => {
          if (!o) show(undefined);
        }}
        title={t('people.deactivateTitle', lang, { name: chosen ? nameOf(chosen) : '' })}
        description={t('people.deactivateText', lang)}
        footer={
          <>
            <Button onClick={() => show(undefined)}>{t('action.cancel', lang)}</Button>
            <Button
              variant="danger"
              loading={busy}
              onClick={() => void update(chosen!.id, { active: false })}
            >
              {t('people.deactivate', lang)}
            </Button>
          </>
        }
      >
        {error ? <ErrorState lang={lang} lines={[error]} /> : null}
      </Dialog>
    </section>
  );
}

/** Tells where the link went; one that was not emailed is here to copy, once. */
function FreshLink({ fresh, lang, onClose }: { fresh: Fresh; lang: Lang; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const { link, name, email } = fresh;
  const url = link?.path ? `${globalThis.location.origin}${link.path}` : undefined;
  const copy = async () => {
    await navigator.clipboard?.writeText(url!);
    setCopied(true);
  };
  return (
    <div role="status" className="rounded-sd-sm border border-accent bg-accent-soft p-3 text-sm">
      <p>
        {!link
          ? t('people.added', lang, { name })
          : url
            ? t('people.linkShown', lang, { name })
            : t('people.linkSent', lang, { email })}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {url ? (
          <>
            <code
              className="min-w-0 rounded-sd-sm bg-surface px-2 py-1 break-all"
              aria-label={t('people.link', lang)}
            >
              {url}
            </code>
            <Button size="sm" onClick={() => void copy().catch(() => undefined)}>
              {t(copied ? 'people.copied' : 'people.copy', lang)}
            </Button>
          </>
        ) : null}
        <Button size="sm" variant="ghost" onClick={onClose}>
          {t('action.close', lang)}
        </Button>
      </div>
    </div>
  );
}

function RoleBoxes({
  roles,
  value,
  onChange,
  lang,
}: {
  roles: string[];
  value: string[];
  onChange: (roles: string[]) => void;
  lang: Lang;
}) {
  const id = useId();
  const { model } = useApp();
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="pb-1 text-sm">{t('people.col.roles', lang)}</legend>
      {roles.map((r) => (
        <div key={r} className="flex items-start gap-2 text-sm touch:min-h-9">
          <span className="flex h-5 items-center">
            <Checkbox
              id={`${id}-${r}`}
              checked={value.includes(r)}
              onCheckedChange={(on) =>
                onChange(roles.filter((x) => (x === r ? on : value.includes(x))))
              }
            />
          </span>
          <label htmlFor={`${id}-${r}`}>
            {roleLabel(r, model.app, lang)}
            {r === 'admin' ? (
              <span className="block text-xs text-muted">{t('people.adminHint', lang)}</span>
            ) : null}
          </label>
        </div>
      ))}
    </fieldset>
  );
}

interface FormDialogProps {
  roles: string[];
  lang: Lang;
  busy: boolean;
  error: string | undefined;
  onClose: () => void;
}

function AddDialog({
  roles,
  lang,
  busy,
  error,
  onClose,
  onAdd,
}: FormDialogProps & {
  onAdd: (input: { email: string; full_name?: string; roles: string[]; lang?: string }) => void;
}) {
  const form = useId();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const langs = appLangs(useApp().model);
  const [reads, setReads] = useState<Lang>(langs[0]!);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const full = name.trim();
    onAdd({
      email: email.trim(),
      ...(full ? { full_name: full } : {}),
      roles: picked,
      ...(langs.length > 1 ? { lang: reads } : {}),
    });
  };
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      title={t('people.add', lang)}
      footer={
        <>
          <Button onClick={onClose}>{t('action.cancel', lang)}</Button>
          <Button
            type="submit"
            form={form}
            variant="primary"
            loading={busy}
            disabled={!picked.length}
          >
            {t('people.addSubmit', lang)}
          </Button>
        </>
      }
    >
      <form id={form} onSubmit={submit} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1 text-sm">
          {t('people.col.email', lang)}
          <Input
            type="email"
            required
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {t('people.fullName', lang)}
          <Input autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        {langs.length > 1 ? (
          <label className="flex flex-col gap-1 text-sm">
            {t('print.language', lang)}
            <NativeSelect value={reads} onChange={(e) => setReads(e.target.value as Lang)}>
              {langs.map((l) => (
                <option key={l} value={l}>
                  {LANG_NAMES[l]}
                </option>
              ))}
            </NativeSelect>
          </label>
        ) : null}
        <RoleBoxes roles={roles} value={picked} onChange={setPicked} lang={lang} />
        {error ? <ErrorState lang={lang} lines={[error]} /> : null}
      </form>
    </Dialog>
  );
}

function RolesDialog({
  person,
  roles,
  lang,
  busy,
  error,
  onClose,
  onSave,
}: FormDialogProps & { person: PersonItem; onSave: (roles: string[]) => void }) {
  // Roles the spec no longer has are not offered; saving drops them.
  const [picked, setPicked] = useState(() => roles.filter((r) => person.roles.includes(r)));
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      title={t('people.rolesOf', lang, { name: person.full_name ?? person.email })}
      footer={
        <>
          <Button onClick={onClose}>{t('action.cancel', lang)}</Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={!picked.length}
            onClick={() => onSave(picked)}
          >
            {t('action.save', lang)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <RoleBoxes roles={roles} value={picked} onChange={setPicked} lang={lang} />
        {error ? <ErrorState lang={lang} lines={[error]} /> : null}
      </div>
    </Dialog>
  );
}

function HistoryDialog({
  person,
  people,
  lang,
  onClose,
}: {
  person: PersonItem;
  people: PersonItem[];
  lang: Lang;
  onClose: () => void;
}) {
  const { source, model } = useApp();
  const q = useQuery({
    queryKey: ['people', 'history', person.id],
    queryFn: () => source.people!.history(person.id),
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      title={t('people.historyOf', lang, { name: person.full_name ?? person.email })}
      footer={<Button onClick={onClose}>{t('action.close', lang)}</Button>}
    >
      {q.isPending ? (
        <Spinner label={t('state.loading', lang)} />
      ) : q.isError ? (
        <ErrorState lang={lang} lines={[peopleError(q.error, lang)]} />
      ) : (
        <ol className="flex flex-col gap-3 text-sm">
          {personHistory(q.data, people, lang, model.app).map((e) => (
            <li key={e.id}>
              <p>{e.what}</p>
              <p className="text-xs text-muted">
                {e.who} · {e.at}
              </p>
            </li>
          ))}
        </ol>
      )}
    </Dialog>
  );
}
