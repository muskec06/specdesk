// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { NavLink } from 'react-router';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { Badge } from '../components/feedback.js';
import { LANG_NAMES, label, t } from '../i18n.js';
import { navGroups } from '../model/views.js';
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
  return (
    <nav aria-label={t('nav.main', lang)} className="flex flex-col gap-0.5 p-2">
      <NavLink
        to="/"
        end
        onClick={onPick}
        className={({ isActive }) =>
          cn(
            'rounded-sd-sm px-2 py-1.5 text-sm',
            isActive ? 'bg-accent-soft text-accent' : 'hover:bg-surface-2',
          )
        }
      >
        {t('nav.home', lang)}
      </NavLink>
      {source.work ? (
        <NavLink
          to="/_work"
          onClick={onPick}
          className={({ isActive }) =>
            cn(
              'flex items-center gap-2 rounded-sd-sm px-2 py-1.5 text-sm',
              isActive ? 'bg-accent-soft text-accent' : 'hover:bg-surface-2',
            )
          }
        >
          {t('work.title', lang)}
          {waiting ? (
            <Badge tone="accent">{`${waiting}${work.data?.more ? '+' : ''}`}</Badge>
          ) : null}
        </NavLink>
      ) : null}
      {navGroups(model, { lang, roles: me.roles }).map((g, gi) => (
        <div key={gi} className="mt-2 flex flex-col gap-0.5" role="group" aria-label={g.label}>
          {g.label ? (
            <p className="px-2 pt-1 text-xs font-medium tracking-wide text-muted uppercase">
              {g.label}
            </p>
          ) : null}
          {g.items.map((n) => (
            <NavLink
              key={n.object}
              to={n.href}
              onClick={onPick}
              className={({ isActive }) =>
                cn(
                  'rounded-sd-sm px-2 py-1.5 text-sm',
                  isActive ? 'bg-accent-soft text-accent' : 'hover:bg-surface-2',
                )
              }
            >
              {n.label}
            </NavLink>
          ))}
        </div>
      ))}
      {me.studio ? (
        <NavLink
          to="/studio"
          onClick={onPick}
          className={({ isActive }) =>
            cn(
              'mt-2 rounded-sd-sm px-2 py-1.5 text-sm',
              isActive ? 'bg-accent-soft text-accent' : 'hover:bg-surface-2',
            )
          }
        >
          {t('nav.studio', lang)}
        </NavLink>
      ) : null}
      {source.proposals ? (
        <NavLink
          to="/_proposals"
          onClick={onPick}
          className={({ isActive }) =>
            cn(
              'mt-2 flex items-center gap-2 rounded-sd-sm px-2 py-1.5 text-sm',
              isActive ? 'bg-accent-soft text-accent' : 'hover:bg-surface-2',
            )
          }
        >
          {t('nav.proposals', lang)}
          {open.data?.length ? <Badge tone="accent">{open.data.length}</Badge> : null}
        </NavLink>
      ) : null}
      {me.admin ? (
        <NavLink
          to="/admin/integrations"
          onClick={onPick}
          className={({ isActive }) =>
            cn(
              'rounded-sd-sm px-2 py-1.5 text-sm',
              me.studio ? '' : 'mt-2',
              isActive ? 'bg-accent-soft text-accent' : 'hover:bg-surface-2',
            )
          }
        >
          {t('nav.integrations', lang)}
        </NavLink>
      ) : null}
    </nav>
  );
}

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
        <AppName name={label(model.app.label, lang)} />
        <Nav />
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
          <aside className="sd-slide-in absolute inset-y-0 left-0 w-64 bg-surface">
            <AppName name={label(model.app.label, lang)} />
            <Nav onPick={() => setDrawer(false)} />
          </aside>
        </div>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <DemoBanner />
        <header className="flex h-12 items-center gap-2 border-b border-border bg-surface px-3">
          <Button variant="ghost" size="sm" className="md:hidden" onClick={() => setDrawer(true)}>
            {t('nav.menu', lang)}
          </Button>
          <span className="hidden truncate text-sm text-muted sm:inline">{me.tenant?.name}</span>
          <div className="ml-auto flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setPalette(true)}
              aria-keyshortcuts="Control+K Meta+K"
            >
              ⌘K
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
              aria-label={t('theme.toggle', lang)}
              onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
            >
              {theme === 'light' ? '☾' : '☀'}
            </Button>
            <span className="hidden px-2 text-sm sm:inline">
              {me.user.full_name ?? me.user.email}
            </span>
            <Button
              variant="ghost"
              size="sm"
              className="whitespace-nowrap"
              onClick={() => void signOut()}
            >
              {t('action.signOut', lang)}
            </Button>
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
  const logo = model.app.theme?.logo;
  return (
    <div className="flex items-center gap-2 px-4 py-3 font-semibold">
      {logo && source.assetUrl ? (
        <img src={source.assetUrl(logo)} alt="" className="h-6 w-auto max-w-24 object-contain" />
      ) : null}
      <span className="truncate">{name}</span>
    </div>
  );
}
