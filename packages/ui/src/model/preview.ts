// SPDX-License-Identifier: AGPL-3.0-or-later
/** What the studio and the frame that draws an unsaved screen say to each other (faz-22/03b). */
import type { Lang } from '../i18n.js';

/** The page the frame shows; the server lets its own pages frame it. */
export const PREVIEW_PATH = '/_preview';

/** Studio → frame: draw this. */
export interface PreviewAsk {
  type: 'specdesk:draw';
  /** App of the unsaved spec (POST /_studio/sandbox). */
  id: string;
  /** Counts restarts of an app the server had given back: the same id is drawn again. */
  start: number;
  route: string;
  lang: Lang;
  theme: 'light' | 'dark';
}

/** Frame → studio: it listens; a picture is up; the app `id` is not there any more. */
export type PreviewSays =
  | { type: 'specdesk:ready' }
  | { type: 'specdesk:drawn'; id: string }
  | { type: 'specdesk:gone'; id: string };

/** The message of an event when it is one of ours, from this address and that window. */
export function heard<T extends PreviewAsk | PreviewSays>(
  e: MessageEvent,
  from: unknown,
): T | undefined {
  if (e.source !== from || e.origin !== globalThis.location.origin) return undefined;
  const m = e.data as { type?: unknown } | null;
  return typeof m?.type === 'string' && m.type.startsWith('specdesk:') ? (m as T) : undefined;
}
