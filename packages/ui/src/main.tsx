// SPDX-License-Identifier: AGPL-3.0-or-later
// Browser entry of the app (served by `specdesk serve`).
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import { App } from './app/app.js';
import { createHttpSource } from './model/source.js';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App source={createHttpSource()} />
  </StrictMode>,
);
