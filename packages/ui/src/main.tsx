// SPDX-License-Identifier: AGPL-3.0-or-later
/// <reference types="vite/client" />
// Browser entry of the app (served by `specdesk serve`).
import * as React from 'react';
import { StrictMode } from 'react';
import * as ReactDOM from 'react-dom';
import { createRoot } from 'react-dom/client';
import * as jsxRuntime from 'react/jsx-runtime';
import './styles/tokens.css';
import { App } from './app/app.js';
import { shareModules } from './app/component-bundle.js';
import { startWorker } from './app/updates.js';
import { PREVIEW_PATH } from './model/preview.js';
import { indexedDbKeepStore } from './model/keep-store.js';
import { createDrafts, indexedDbDraftStore } from './model/drafts.js';
import { keepingSource } from './model/keeping.js';
import { forgetRecords } from './model/recent.js';
import { createHttpSource } from './model/http-source.js';

// App component views (components/<name>.tsx) run on this React (D-153).
shareModules(
  { react: React, 'react/jsx-runtime': jsxRuntime, 'react-dom': ReactDOM },
  { '@specdesk/ui': () => import('./index.js') },
);

const root = document.getElementById('root')!;
/** The studio's picture of an unsaved screen, in a frame (faz-22/03b): not the app itself. */
const preview = globalThis.location.pathname === PREVIEW_PATH;
if (preview) {
  void import('./app/preview.js').then(({ PreviewFrame, ownStorage }) => {
    ownStorage();
    createRoot(root).render(<PreviewFrame />);
  });
} else {
  const kept = keepingSource(createHttpSource({ lang: () => document.documentElement.lang }), {
    store: globalThis.indexedDB ? indexedDbKeepStore(globalThis.indexedDB) : undefined,
    storage: globalThis.localStorage,
    onClear: forgetRecords,
  });
  const source = globalThis.indexedDB
    ? { ...kept, drafts: createDrafts(indexedDbDraftStore(globalThis.indexedDB), kept) }
    : kept;
  createRoot(root).render(
    <StrictMode>
      <App source={source} />
    </StrictMode>,
  );
}

// After the page is there: the first visit downloads the files a second time, in the background.
// Not for a public form: its visitors come once and need nothing of the app.
if (import.meta.env.PROD && !preview && !globalThis.location.pathname.startsWith('/f/')) {
  if (document.readyState === 'complete') void startWorker();
  else globalThis.addEventListener('load', () => void startWorker(), { once: true });
}
