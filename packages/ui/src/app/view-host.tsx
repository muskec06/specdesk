// SPDX-License-Identifier: AGPL-3.0-or-later
/** What stands around the view of an app component on a page (D-417): who it is, and its questions. */
import { createContext, useMemo, useState, type ReactNode } from 'react';
import { Button } from '../components/button.js';
import { Dialog } from '../components/overlays.js';
import { t } from '../i18n.js';
import { componentModule } from '../model/components.js';
import { useApp } from './context.js';

export interface Question {
  title: string;
  text: string;
  /** The button that goes on. */
  yes: string;
  danger?: boolean;
}

export interface ViewHost {
  name: string;
  /** Objects its module says it changes. */
  writes: readonly string[];
  /** What the filters of the page say of an object. */
  narrowed: Readonly<Record<string, string>>;
  /** Routes its module says it calls, and what the filters of the page have for them. */
  calls: readonly string[];
  chosen: Readonly<Record<string, string>>;
  ask(q: Question): Promise<boolean>;
}

/** Null outside a block of a page: a field widget changes nothing but its value. */
export const ViewHostContext = createContext<ViewHost | null>(null);

const NOTHING: Record<string, string> = {};

export function ViewHostProvider({
  name,
  props,
  narrowed = NOTHING,
  chosen = NOTHING,
  children,
}: {
  name: string;
  props: Record<string, unknown>;
  narrowed?: Record<string, string> | undefined;
  chosen?: Record<string, string> | undefined;
  children: ReactNode;
}) {
  const { lang } = useApp();
  const [asked, setAsked] = useState<Question & { answer: (yes: boolean) => void }>();
  const writes = (componentModule(name)?.writes ?? []).map((w) =>
    componentModule(name)?.props[w]?.startsWith('object') ? String(props[w]) : w,
  );
  const said = writes.join();
  const host = useMemo<ViewHost>(
    () => ({
      name,
      writes: said.split(','),
      narrowed,
      calls: componentModule(name)?.calls ?? [],
      chosen,
      ask: (q) =>
        new Promise((answer) =>
          setAsked((before) => {
            before?.answer(false);
            return { ...q, answer };
          }),
        ),
    }),
    [name, said, narrowed, chosen],
  );
  const end = (yes: boolean) => {
    asked?.answer(yes);
    setAsked(undefined);
  };
  return (
    <ViewHostContext.Provider value={host}>
      {children}
      <Dialog
        open={asked !== undefined}
        onOpenChange={(open) => {
          if (!open) end(false);
        }}
        title={asked?.title ?? ''}
        description={asked?.text ?? ''}
        footer={
          <>
            <Button onClick={() => end(false)}>{t('action.cancel', lang)}</Button>
            <Button variant={asked?.danger ? 'danger' : 'primary'} onClick={() => end(true)}>
              {asked?.yes}
            </Button>
          </>
        }
      />
    </ViewHostContext.Provider>
  );
}
