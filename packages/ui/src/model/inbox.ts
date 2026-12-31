// SPDX-License-Identifier: AGPL-3.0-or-later
/** The notification inbox (D-076): shared by the header bell and `render --text /_inbox`. */
import type { SpecModel } from '@specdesk/spec/browser';
import { label, t, type Lang } from '../i18n.js';
import type { DataSource, NotificationItem } from './source.js';
import { sayTitle } from './notice-title.js';
import { sayNotice } from './say-error.js';

export const INBOX_SIZE = 20;

export interface InboxItem {
  id: string;
  title: string;
  /** Object label, e.g. "Purchase Order". */
  object: string;
  href?: string;
  at: string;
  unread: boolean;
}

export interface InboxViewModel {
  kind: 'inbox';
  unread: number;
  items: InboxItem[];
}

/** The title of a notice in the language of who reads it; for its email too. */
export function noticeTitle(
  model: Pick<SpecModel, 'app' | 'objects'>,
  n: Pick<NotificationItem, 'title' | 'object' | 'words'>,
  lang: Lang,
): string {
  if (!n.words) return sayNotice(n.title, lang, model);
  const { currency, timezone } = model.app;
  return sayTitle(
    n.words,
    model.objects.find((o) => o.name === n.object),
    { lang, ...(currency ? { currency } : {}), ...(timezone ? { timeZone: timezone } : {}) },
    model.objects,
  );
}

export function inboxView(model: SpecModel, notes: NotificationItem[], lang: Lang): InboxViewModel {
  const items = notes.map((n): InboxItem => {
    const def = model.objects.find((o) => o.name === n.object);
    // A live value without records stands for itself (D-340).
    const from = def ?? model.app.signals?.find((s) => s.name === n.object);
    const item: InboxItem = {
      id: n.id,
      // Without a title: the record is gone or out of the reader's reach.
      title: n.title ? noticeTitle(model, n, lang) : t('inbox.gone', lang),
      // What the platform itself tells (`_history`) is of the app as a whole.
      object: from
        ? label(from.label, lang)
        : n.object.startsWith('_')
          ? label(model.app.label, lang)
          : n.object,
      at: n.created_at,
      unread: n.read_at === null,
    };
    if (n.link && n.title) item.href = n.link;
    return item;
  });
  return { kind: 'inbox', unread: items.filter((i) => i.unread).length, items };
}

export async function loadInbox(
  source: DataSource,
  model: SpecModel,
  lang: Lang,
): Promise<InboxViewModel> {
  const [notes, unread] = await Promise.all([
    source.notifications({ limit: INBOX_SIZE }),
    source.unreadCount(),
  ]);
  return { ...inboxView(model, notes, lang), unread };
}
