// SPDX-License-Identifier: AGPL-3.0-or-later
// Browser entry of the app (served by `specdesk serve`).
import * as React from 'react';
import { StrictMode } from 'react';
import * as ReactDOM from 'react-dom';
import { createRoot } from 'react-dom/client';
import * as jsxRuntime from 'react/jsx-runtime';
import './styles/tokens.css';
import { App } from './app/app.js';
import { shareModules } from './app/component-bundle.js';
import * as ui from './index.js';
import { createHttpSource } from './model/source.js';

// App component views (components/<name>.tsx) run on this React (D-153).
shareModules({
  react: React,
  'react/jsx-runtime': jsxRuntime,
  'react-dom': ReactDOM,
  '@specdesk/ui': ui,
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App source={createHttpSource()} />
  </StrictMode>,
);
