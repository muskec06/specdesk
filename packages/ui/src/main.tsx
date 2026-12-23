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
import * as ui from './index.js';
import { indexedDbKeepStore } from './model/keep-store.js';
import { keepingSource } from './model/keeping.js';
import { forgetRecords } from './model/recent.js';
import { createHttpSource } from './model/source.js';

// App component views (components/<name>.tsx) run on this React (D-153).
shareModules({
  react: React,
  'react/jsx-runtime': jsxRuntime,
  'react-dom': ReactDOM,
  '@specdesk/ui': ui,
});

const source = keepingSource(createHttpSource(), {
  store: globalThis.indexedDB ? indexedDbKeepStore(globalThis.indexedDB) : undefined,
  storage: globalThis.localStorage,
  onClear: forgetRecords,
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App source={source} />
  </StrictMode>,
);

// After the page is there: the first visit downloads the files a second time, in the background.
// Not for a public form: its visitors come once and need nothing of the app.
if (import.meta.env.PROD && !globalThis.location.pathname.startsWith('/f/')) {
  if (document.readyState === 'complete') void startWorker();
  else globalThis.addEventListener('load', () => void startWorker(), { once: true });
}
