// SPDX-License-Identifier: AGPL-3.0-or-later
import type { SpecModel } from '@specdesk/spec/browser';
import { createContext, useContext } from 'react';
import type { Lang } from '../i18n.js';
import type { OfflineState } from '../model/keeping.js';
import type { LiveBus } from '../model/live.js';
import type { SignalFeed } from '../model/signals.js';
import type { AppSource, DemoInfo, Me } from '../model/source.js';

export type Theme = 'light' | 'dark';

export interface AppState {
  model: SpecModel;
  source: AppSource;
  me: Me;
  lang: Lang;
  setLang: (lang: Lang) => void;
  /** UI languages the app offers (D-116), in its order. */
  langs: Lang[];
  theme: Theme;
  setTheme: (theme: Theme) => void;
  signOut: () => Promise<void>;
  /** Loads user, roles and spec again, e.g. after the user's own roles changed. */
  reload: () => void;
  /** Loads the spec again, e.g. after the studio migrated the database (D-097). */
  reloadModel: () => Promise<void>;
  /** Demo mode of the server (D-123); the shell shows a banner. */
  demo?: DemoInfo | null;
  /** Set while kept answers are shown (faz-18/05): nothing can be saved. */
  offline?: OfflineState;
  /** The model with its rights, set while offline when new records can be kept as drafts. */
  drafting?: SpecModel;
  /** Live changes of records (faz-15/04b); unset when the source has none. */
  live?: LiveBus;
  /** Values of signals (D-322), in an app that has them, once their part is loaded. */
  signals?: SignalFeed;
}

export const AppContext = createContext<AppState | null>(null);

/** The signed-in app state; only inside the shell. */
export function useApp(): AppState {
  const s = useContext(AppContext);
  if (!s) throw new Error('useApp outside <AppContext>');
  return s;
}

const KEY = 'specdesk.prefs';

/** Language and theme, kept in localStorage. */
export function loadPrefs(): { lang: Lang; theme: Theme } {
  try {
    const p = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? '{}') as {
      lang?: string;
      theme?: string;
    };
    // Before anybody chose one: the browser's language.
    const lang = p.lang ?? globalThis.navigator?.language ?? 'en';
    return { lang: /^tr\b/.test(lang) ? 'tr' : 'en', theme: p.theme === 'dark' ? 'dark' : 'light' };
  } catch {
    return { lang: 'en', theme: 'light' };
  }
}

export function savePrefs(p: { lang: Lang; theme: Theme }): void {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(p));
  } catch {
    // Private mode or no storage: preferences last for this page only.
  }
}
