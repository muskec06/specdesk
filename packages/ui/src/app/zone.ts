// SPDX-License-Identifier: AGPL-3.0-or-later
/** Times people type and read are on the app's clock, wherever their browser is (faz-22/01b). */
import { createContext, useContext } from 'react';
import { AppContext } from './context.js';

/** For pages without the app around them (public forms). */
export const ZoneContext = createContext<string | undefined>(undefined);

/** The app's time zone; undefined is UTC. */
export function useZone(): string | undefined {
  const page = useContext(ZoneContext);
  return useContext(AppContext)?.model.app.timezone ?? page;
}
