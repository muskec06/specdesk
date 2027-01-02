// SPDX-License-Identifier: AGPL-3.0-or-later
/** Pages that are one component (D-418): which one is open, and whether the menu stands beside it. */
import type { SpecModel } from '@specdesk/spec/browser';
import { createContext, useContext, useEffect } from 'react';

export interface WindowPage {
  /** The page has the whole window now. */
  alone: boolean;
  /** Brings the menu and the top bar back. */
  leave(): void;
}

export const WindowPageContext = createContext<WindowPage>({
  alone: false,
  leave: () => undefined,
});

/** What the page at `path` covers, when it is one component. */
export function fullPage(model: SpecModel, path: string): 'page' | 'window' | undefined {
  const name = path === '/' ? 'home' : /^\/p\/([^/]+)\/?$/.exec(path)?.[1];
  return name === undefined ? undefined : model.pages?.find((p) => p.name === name)?.full;
}

/** The text form of a page whose view does not show: nobody is left in it without a menu. */
export function PageText({ text }: { text: string }) {
  const { leave } = useContext(WindowPageContext);
  useEffect(() => leave(), [leave]);
  return (
    <pre data-page-text className="h-full overflow-auto p-4 text-sm whitespace-pre-wrap md:p-6">
      {text}
    </pre>
  );
}
