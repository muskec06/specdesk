// SPDX-License-Identifier: AGPL-3.0-or-later
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { cn } from '../cn.js';
import { Button } from '../components/button.js';
import { Icon } from '../components/icon.js';
import { t } from '../i18n.js';
import { loadInbox, type InboxItem } from '../model/inbox.js';
import { useApp } from './context.js';

/** How often the bell asks for new notifications. */
export const INBOX_POLL_MS = 60_000;

/** Header bell (D-076): unread count, a panel of recent notifications, mark read. */
export function Bell() {
  const { source, model, lang } = useApp();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const q = useQuery({
    queryKey: ['notifications', lang],
    queryFn: () => loadInbox(source, model, lang),
    refetchInterval: INBOX_POLL_MS,
  });
  const unread = q.data?.unread ?? 0;
  const refresh = () => client.invalidateQueries({ queryKey: ['notifications'] });

  useLayoutEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        button.current?.focus();
      }
    };
    const onClick = (e: MouseEvent) => {
      const n = e.target as Node;
      if (!panel.current?.contains(n) && !button.current?.contains(n)) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onClick);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onClick);
    };
  }, [open]);

  const openItem = async (i: InboxItem) => {
    if (i.unread) await source.markRead(i.id);
    setOpen(false);
    void refresh();
    if (i.href) void navigate(i.href);
  };
  const readAll = async () => {
    await source.markAllRead();
    void refresh();
  };

  return (
    <div className="relative">
      <Button
        ref={button}
        variant="ghost"
        size="sm"
        aria-label={t('inbox.bell', lang, { n: unread })}
        aria-expanded={open}
        aria-controls="inbox-panel"
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="bell" />
        {unread ? (
          <span
            aria-hidden="true"
            className="ml-1 rounded-full bg-accent px-1.5 text-xs tabular-nums text-accent-text"
          >
            {unread > 99 ? '99+' : unread}
          </span>
        ) : null}
      </Button>
      {open ? (
        <div
          ref={panel}
          id="inbox-panel"
          role="region"
          aria-label={t('inbox.title', lang)}
          className="sd-pop-in absolute right-0 z-20 mt-1 flex w-80 max-sm:fixed max-sm:inset-x-2 max-sm:w-auto flex-col gap-1 rounded-sd border border-border bg-surface p-2 shadow-pop"
        >
          <div className="flex items-center gap-2 px-1">
            <h2 className="flex-1 text-sm font-semibold">{t('inbox.title', lang)}</h2>
            {unread ? (
              <Button size="sm" variant="ghost" onClick={() => void readAll()}>
                {t('inbox.markAll', lang)}
              </Button>
            ) : null}
          </div>
          {q.data && !q.data.items.length ? (
            <p className="px-1 py-2 text-sm text-muted">{t('inbox.empty', lang)}</p>
          ) : null}
          <ul className="flex max-h-96 flex-col overflow-auto">
            {(q.data?.items ?? []).map((i) => (
              <li key={i.id}>
                <button
                  type="button"
                  className={cn(
                    'flex w-full flex-col rounded-sd-sm px-2 py-1.5 text-left text-sm touch:min-h-11 touch:justify-center hover:bg-surface-2',
                    i.unread && 'font-medium',
                  )}
                  onClick={() => void openItem(i)}
                >
                  <span>
                    {i.unread ? <span className="sr-only">{t('inbox.new', lang)} </span> : null}
                    {i.title}
                  </span>
                  <span className="text-xs text-muted">{i.object}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
