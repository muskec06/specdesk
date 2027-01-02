// SPDX-License-Identifier: AGPL-3.0-or-later
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useCallback, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { Avatar, Badge } from '../components/feedback.js';
import { Icon, type UiIconName } from '../components/icon.js';
import { BrandMark } from '../components/logo.js';
import { Dialog } from '../components/overlays.js';
import { LANG_NAMES, label, t } from '../i18n.js';
import { currentHref, navGroups } from '../model/views.js';
import { useApp } from './context.js';
import { Bell } from './bell.js';
import { OfflineBanner, useDrafts } from './offline.js';
import { CommandPalette } from './palette.js';
import { reloadToUpdate, useUpdateReady } from './updates.js';
import { fullPage, WindowPageContext } from './window-page.js';

/** Demo mode banner (D-123): sample data, minutes to the next reset, refreshed each minute. */
export function DemoBanner() {
  const { demo, lang } = useApp();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  if (!demo) return null;
  const left = demo.resets_at ? Date.parse(demo.resets_at) - now : undefined;
  const text =
    left === undefined
      ? t('demo.bannerKept', lang)
      : left < 60_000
        ? t('demo.bannerSoon', lang)
        : t('demo.banner', lang, { minutes: String(Math.floor(left / 60_000)) });
  return (
    <div role="status" className="bg-accent-soft px-3 py-1 text-center text-xs text-accent">
      {text}
    </div>
  );
}

/** A new version of the app waits for a reload (faz-18/04); unsaved edits still ask first. */
export function UpdateNotice() {
  const { lang } = useApp();
  if (!useUpdateReady()) return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-center gap-x-3 border-b border-border bg-surface-2 px-3 py-1 text-sm"
    >
      {t('update.ready', lang)}
      <Button size="sm" variant="ghost" onClick={() => void reloadToUpdate()}>
        {t('update.reload', lang)}
      </Button>
    </div>
  );
}

function Nav({ onPick }: { onPick?: () => void }) {
  const { model, me, lang, source } = useApp();
  const open = useQuery({
    queryKey: ['proposals', 'open'],
    queryFn: () => source.proposals!({ status: 'open' }),
    enabled: Boolean(source.proposals),
  });
  const work = useQuery({
    queryKey: ['work', 'count'],
    queryFn: () => source.work!(),
    enabled: Boolean(source.work),
  });
  const waiting =
    (work.data?.approvals?.length ?? 0) +
    (work.data?.assignments.length ?? 0) +
    (work.data?.proposals.length ?? 0) +
    (work.data?.watches?.filter((w) => !w.muted_until).length ?? 0);
  const drafts = useDrafts(source);
  const groups = navGroups(model, { lang, roles: me.roles });
  const path = useLocation().pathname;
  const current = currentHref(path, [
    '/',
    '/_work',
    '/studio',
    '/_drafts',
    '/_proposals',
    '/admin/integrations',
    '/admin/people',
    '/admin/organisation',
    '/admin/personal',
    '/admin/emails',
    ...groups.flatMap((g) => g.items.map((i) => i.href)),
  ]);
  const item = (to: string, icon: UiIconName, text: string, count?: string | number) => (
    <Link
      key={to}
      to={to}
      onClick={onPick}
      aria-current={current === to ? 'page' : undefined}
      className={cn(
        'flex items-center gap-2.5 rounded-sd-sm px-2.5 py-1.5 text-sm transition-colors touch:min-h-11',
        current === to ? 'bg-nav-active font-medium text-nav-on' : 'hover:bg-nav-active/50',
      )}
    >
      <Icon name={icon} className={current === to ? 'text-nav-mark' : 'text-nav-muted'} />
      <span className="min-w-0 flex-1 truncate">{text}</span>
      {count ? <Badge tone="accent">{count}</Badge> : null}
    </Link>
  );
  return (
    <nav aria-label={t('nav.main', lang)} className="flex flex-col gap-0.5 px-3 py-2">
      {item('/', 'home', t('nav.home', lang))}
      {source.work
        ? item(
            '/_work',
            'checklist',
            t('work.title', lang),
            waiting ? `${waiting}${work.data?.more ? '+' : ''}` : undefined,
          )
        : null}
      {drafts.length ? item('/_drafts', 'inbox', t('drafts.title', lang), drafts.length) : null}
      {groups.map((g, gi) => (
        <div key={gi} className="mt-4 flex flex-col gap-0.5" role="group" aria-label={g.label}>
          {g.label ? (
            <p className="px-2.5 pb-1 text-[11px] font-semibold tracking-wider text-nav-muted uppercase">
              {g.label}
            </p>
          ) : null}
          {g.items.map((n) => item(n.href, n.icon, n.label))}
        </div>
      ))}
      {me.studio || source.proposals || me.admin ? (
        <div className="mt-4 flex flex-col gap-0.5 border-t border-nav-active pt-4">
          {me.studio ? item('/studio', 'studio', t('nav.studio', lang)) : null}
          {source.proposals
            ? item('/_proposals', 'proposals', t('nav.proposals', lang), open.data?.length)
            : null}
          {me.admin && source.people ? item('/admin/people', 'users', t('nav.people', lang)) : null}
          {me.admin && source.saveOrganisation
            ? item('/admin/organisation', 'building', t('organisation.title', lang))
            : null}
          {me.admin && me.account && source.personal
            ? item('/admin/personal', 'search', t('nav.personal', lang))
            : null}
          {me.admin && source.emails && model.objects.some((o) => o.emails)
            ? item('/admin/emails', 'mail', t('nav.emails', lang))
            : null}
          {me.admin ? item('/admin/integrations', 'plug', t('nav.integrations', lang)) : null}
        </div>
      ) : null}
    </nav>
  );
}

/** The palette's shortcut as this computer writes it. */
const SHORTCUT = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? '') ? '⌘K' : 'Ctrl K';

/** Layout of the signed-in app: sidebar, top bar, palette (Ctrl/Cmd+K). */
export function Shell({ children }: { children: ReactNode }) {
  const { model, source, me, lang, langs, setLang, theme, setTheme, signOut } = useApp();
  const drafts = useDrafts(source);
  const [leaving, setLeaving] = useState(false);
  const nextLang = langs[(langs.indexOf(lang) + 1) % langs.length]!;
  const [palette, setPalette] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const path = useLocation().pathname;
  const full = fullPage(model, path);
  /** The address of the window page whose menu was asked for. */
  const [left, setLeft] = useState<string>();
  const alone = full === 'window' && left !== path;
  const leave = useCallback(() => setLeft(path), [path]);
  // Nobody stands at a screen on a wall to press a button (D-418).
  const ready = useUpdateReady();
  useEffect(() => {
    if (alone && ready) void reloadToUpdate();
  }, [alone, ready]);
  const windowPage = useMemo(() => ({ alone, leave }), [alone, leave]);

  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const person = me.user.full_name ?? me.user.email;
  /** Who is signed in and their settings, at the foot of the menu. */
  const tool = 'text-nav-muted hover:bg-nav-active hover:text-nav-on';
  const account = (
    <div className="flex flex-col gap-1 border-t border-nav-active p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <div className="flex items-center gap-2.5 px-1.5 text-sm">
        <Avatar name={person} className="h-8 w-8 bg-nav-active text-xs text-nav-mark" />
        <span className="flex min-w-0 flex-col">
          {me.account ? (
            <Link
              to="/_account"
              onClick={() => setDrawer(false)}
              className="truncate font-medium hover:underline"
            >
              {person}
            </Link>
          ) : (
            <span className="truncate font-medium">{person}</span>
          )}
          {me.user.full_name ? (
            <span className="truncate text-xs text-nav-muted">{me.user.email}</span>
          ) : null}
        </span>
      </div>
      <div className="flex items-center">
        {langs.length > 1 ? (
          <Button
            variant="bare"
            size="sm"
            className={tool}
            onClick={() => setLang(nextLang)}
            lang={nextLang}
            title={LANG_NAMES[nextLang]}
          >
            {LANG_NAMES[nextLang]}
          </Button>
        ) : null}
        <Button
          variant="bare"
          size="sm"
          className={cn(tool, 'ml-auto')}
          icon={theme === 'light' ? 'moon' : 'sun'}
          aria-label={t('theme.toggle', lang)}
          title={t('theme.toggle', lang)}
          onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
        />
        <Button
          variant="bare"
          size="sm"
          className={tool}
          icon="sign_out"
          aria-label={t('action.signOut', lang)}
          title={t('action.signOut', lang)}
          onClick={() => (drafts.length ? setLeaving(true) : void signOut())}
        />
      </div>
    </div>
  );
  const brand = <AppName name={label(model.app.label, lang)} tenant={me.tenant?.name} />;

  return (
    <div className={cn('flex bg-bg text-text', full ? 'h-dvh' : 'min-h-screen')}>
      <aside
        className={cn(
          'hidden w-56 shrink-0 border-r border-line bg-nav text-nav-text',
          !alone && 'md:block',
        )}
      >
        <div className="sticky top-0 flex h-screen flex-col">
          {brand}
          <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]">
            <Nav />
          </div>
          {account}
        </div>
      </aside>
      <DialogPrimitive.Root open={drawer} onOpenChange={setDrawer}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="sd-fade-in fixed inset-0 z-40 bg-black/40 md:hidden" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className="sd-slide-in fixed inset-y-0 left-0 z-40 flex w-72 max-w-[85vw] flex-col bg-nav text-nav-text md:hidden"
          >
            <DialogPrimitive.Title className="sr-only">{t('nav.menu', lang)}</DialogPrimitive.Title>
            <div className="flex items-center pr-1">
              <div className="min-w-0 flex-1">{brand}</div>
              <Button
                variant="bare"
                size="sm"
                className={tool}
                icon="close"
                aria-label={t('action.close', lang)}
                onClick={() => setDrawer(false)}
              />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <Nav onPick={() => setDrawer(false)} />
            </div>
            {account}
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
      <div className="flex min-w-0 flex-1 flex-col">
        <DemoBanner />
        <OfflineBanner />
        <UpdateNotice />
        <header
          className={cn(
            'flex h-14 shrink-0 items-center gap-2 border-b border-line bg-surface px-3 md:px-6',
            alone && 'hidden',
          )}
        >
          <Button
            variant="ghost"
            size="sm"
            icon="menu"
            className="md:hidden"
            aria-label={t('nav.menu', lang)}
            onClick={() => setDrawer(true)}
          />
          <span aria-hidden className="min-w-0 truncate text-sm font-semibold md:hidden">
            {label(model.app.label, lang)}
          </span>
          <div className="flex items-center gap-1 max-md:ml-auto md:w-full md:justify-between">
            <Button
              variant="ghost"
              size="sm"
              icon="search"
              className="font-normal text-muted sm:mr-1 sm:w-72 sm:justify-start sm:border sm:border-line sm:bg-bg"
              aria-label={t('nav.search', lang)}
              onClick={() => setPalette(true)}
              aria-keyshortcuts="Control+K Meta+K"
            >
              <span className="hidden flex-1 truncate text-left sm:inline">
                {t('nav.search', lang)}
              </span>
              {/* Drawn by CSS: aria-keyshortcuts tells it to screen readers, the name stays clean. */}
              <span
                data-keys={SHORTCUT}
                className="hidden text-xs before:content-[attr(data-keys)] sm:inline"
              />
            </Button>
            <div className="flex items-center gap-1">
              {full === 'window' ? (
                <Button
                  variant="ghost"
                  size="sm"
                  icon="expand"
                  aria-label={t('nav.wholeWindow', lang)}
                  title={t('nav.wholeWindow', lang)}
                  onClick={() => setLeft(undefined)}
                />
              ) : null}
              <Bell />
            </div>
          </div>
        </header>
        <WindowPageContext.Provider value={windowPage}>
          <main
            className={cn(
              'w-full min-w-0 flex-1',
              full ? 'flex min-h-0 flex-col overflow-auto' : 'mx-auto max-w-[100rem] p-4 md:p-6',
            )}
          >
            {children}
          </main>
        </WindowPageContext.Provider>
        {alone ? (
          <Button
            variant="secondary"
            size="sm"
            icon="menu"
            className="fixed bottom-3 left-3 z-20 opacity-60 hover:opacity-100 focus-visible:opacity-100"
            aria-label={t('nav.leaveWindow', lang)}
            title={t('nav.leaveWindow', lang)}
            onClick={leave}
          />
        ) : null}
      </div>
      <CommandPalette open={palette} onOpenChange={setPalette} />
      <Dialog
        open={leaving}
        onOpenChange={setLeaving}
        title={t('drafts.signOutTitle', lang)}
        description={t('drafts.signOut', lang, { n: String(drafts.length) })}
        footer={
          <>
            <Button onClick={() => setLeaving(false)}>{t('action.cancel', lang)}</Button>
            <Button variant="danger" onClick={() => void signOut()}>
              {t('action.signOut', lang)}
            </Button>
          </>
        }
      />
    </div>
  );
}

/** App mark and name over the company's name. */
function AppName({ name, tenant }: { name: string; tenant: string | undefined }) {
  const { model, source, me } = useApp();
  const { theme } = model.app;
  // An app without a mark of its own shows the organisation's.
  const own = theme?.icon || theme?.logo ? undefined : me.tenant?.logo;
  const logo = own ? source.organisationLogoUrl?.(own) : undefined;
  return (
    <div className="flex items-center gap-2.5 px-4 pt-4 pb-3">
      {logo ? (
        <img
          src={logo}
          alt=""
          className="h-8 w-auto max-w-24 shrink-0 rounded-sd-sm bg-white object-contain p-0.5"
        />
      ) : (
        <BrandMark theme={theme} url={source.assetUrl} name={name} />
      )}
      <span className="flex min-w-0 flex-col leading-tight">
        <span className="truncate font-semibold text-nav-on">{name}</span>
        {tenant ? <span className="truncate text-xs text-nav-muted">{tenant}</span> : null}
      </span>
    </div>
  );
}
