// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { Avatar, Badge } from '../components/feedback.js';
import { Icon, type UiIconName } from '../components/icon.js';
import { Logo } from '../components/logo.js';
import { LANG_NAMES, label, t } from '../i18n.js';
import { currentHref, navGroups } from '../model/views.js';
import { useApp } from './context.js';
import { Bell } from './bell.js';
import { CommandPalette } from './palette.js';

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
    <div role="status" className="bg-accent-soft px-3 py-1.5 text-center text-sm text-accent">
      {text}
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
  const waiting = (work.data?.assignments.length ?? 0) + (work.data?.proposals.length ?? 0);
  const groups = navGroups(model, { lang, roles: me.roles });
  const path = useLocation().pathname;
  const current = currentHref(path, [
    '/',
    '/_work',
    '/studio',
    '/_proposals',
    '/admin/integrations',
    ...groups.flatMap((g) => g.items.map((i) => i.href)),
  ]);
  const item = (to: string, icon: UiIconName, text: string, count?: string | number) => (
    <Link
      key={to}
      to={to}
      onClick={onPick}
      aria-current={current === to ? 'page' : undefined}
      className={cn(
        'flex items-center gap-2.5 rounded-sd-sm px-2 py-1.5 text-sm',
        current === to ? 'bg-accent-soft font-medium text-accent' : 'hover:bg-surface-2',
      )}
    >
      <Icon name={icon} className={current === to ? undefined : 'text-muted'} />
      <span className="min-w-0 flex-1 truncate">{text}</span>
      {count ? <Badge tone="accent">{count}</Badge> : null}
    </Link>
  );
  return (
    <nav aria-label={t('nav.main', lang)} className="flex flex-col gap-0.5 p-2">
      {item('/', 'home', t('nav.home', lang))}
      {source.work
        ? item(
            '/_work',
            'checklist',
            t('work.title', lang),
            waiting ? `${waiting}${work.data?.more ? '+' : ''}` : undefined,
          )
        : null}
      {groups.map((g, gi) => (
        <div key={gi} className="mt-3 flex flex-col gap-0.5" role="group" aria-label={g.label}>
          {g.label ? (
            <p className="px-2 pb-1 text-xs font-medium tracking-wide text-muted uppercase">
              {g.label}
            </p>
          ) : null}
          {g.items.map((n) => item(n.href, n.icon, n.label))}
        </div>
      ))}
      {me.studio || source.proposals || me.admin ? (
        <div className="mt-3 flex flex-col gap-0.5 border-t border-border pt-3">
          {me.studio ? item('/studio', 'studio', t('nav.studio', lang)) : null}
          {source.proposals
            ? item('/_proposals', 'proposals', t('nav.proposals', lang), open.data?.length)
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
  const { model, me, lang, langs, setLang, theme, setTheme, signOut } = useApp();
  const nextLang = langs[(langs.indexOf(lang) + 1) % langs.length]!;
  const [palette, setPalette] = useState(false);
  const [drawer, setDrawer] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="flex min-h-screen bg-bg text-text">
      <aside className="hidden w-60 shrink-0 border-r border-border bg-surface md:block">
        <div className="sticky top-0 max-h-screen overflow-y-auto">
          <AppName name={label(model.app.label, lang)} />
          <Nav />
        </div>
      </aside>
      {drawer ? (
        <div
          className="fixed inset-0 z-40 md:hidden"
          role="dialog"
          aria-label={t('nav.menu', lang)}
        >
          <button
            type="button"
            aria-label={t('action.close', lang)}
            className="sd-fade-in absolute inset-0 bg-black/40"
            onClick={() => setDrawer(false)}
          />
          <aside className="sd-slide-in absolute inset-y-0 left-0 w-64 overflow-y-auto bg-surface">
            <AppName name={label(model.app.label, lang)} />
            <Nav onPick={() => setDrawer(false)} />
          </aside>
        </div>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <DemoBanner />
        <header className="flex h-12 items-center gap-2 border-b border-border bg-surface px-3">
          <Button
            variant="ghost"
            size="sm"
            icon="menu"
            className="md:hidden"
            aria-label={t('nav.menu', lang)}
            onClick={() => setDrawer(true)}
          />
          <span className="hidden truncate text-sm text-muted sm:inline">{me.tenant?.name}</span>
          <div className="ml-auto flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              icon="search"
              className="font-normal text-muted sm:mr-1 sm:w-56 sm:justify-start sm:border sm:border-border"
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
            <Bell />
            {langs.length > 1 ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setLang(nextLang)}
                lang={nextLang}
                title={LANG_NAMES[nextLang]}
              >
                {/* Phones get the short code: the shown text is the name, as axe asks. */}
                <span className="sm:hidden">{nextLang.toUpperCase()}</span>
                <span className="hidden sm:inline">{LANG_NAMES[nextLang]}</span>
              </Button>
            ) : null}
            <Button
              variant="ghost"
              size="sm"
              icon={theme === 'light' ? 'moon' : 'sun'}
              aria-label={t('theme.toggle', lang)}
              title={t('theme.toggle', lang)}
              onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
            />
            <span className="hidden items-center gap-2 px-2 text-sm sm:inline-flex">
              <Avatar name={me.user.full_name ?? me.user.email} />
              {me.user.full_name ?? me.user.email}
            </span>
            <Button
              variant="ghost"
              size="sm"
              icon="sign_out"
              aria-label={t('action.signOut', lang)}
              title={t('action.signOut', lang)}
              onClick={() => void signOut()}
            />
          </div>
        </header>
        <main className="min-w-0 flex-1 p-4">{children}</main>
      </div>
      <CommandPalette open={palette} onOpenChange={setPalette} />
    </div>
  );
}

/** App name with the theme logo (faz-12/01) when the app has one. */
function AppName({ name }: { name: string }) {
  const { model, source } = useApp();
  return (
    <div className="flex items-center gap-2 px-4 py-3 font-semibold">
      <Logo theme={model.app.theme} url={source.assetUrl} className="h-6 max-w-24" />
      <span className="truncate">{name}</span>
    </div>
  );
}
