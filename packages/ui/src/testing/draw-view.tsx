// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * `@specdesk/ui/testing`: draws the view of an app's component over sample records, without a
 * server and without a browser (D-417). It needs a `document`, such as jsdom gives; what is on the
 * screen is read with the DOM or a testing library of the app's choice.
 */
import type { PageDef, SpecModel } from '@specdesk/spec/browser';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import type { ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { ComponentBlock } from '../app/component-block.js';
import { registerComponentView, type ComponentViewProps } from '../app/component-view.js';
import { AppContext, type AppState } from '../app/context.js';
import { ErrorState } from '../components/feedback.js';
import { registerComponent, routeFor, type ComponentModule } from '../model/components.js';
import { loadDashboard } from '../model/dashboard.js';
import type { ComponentBlockModel } from '../model/dashboard-models.js';
import type { DocLike, SignalValue } from '../model/source.js';
import { fakeSource, type FakeSource } from './fake-source.js';

export interface DrawOptions<P> {
  model: SpecModel;
  name: string;
  /** What components/<name>.ts exports: `import * as module from './<name>.ts'`. */
  module: ComponentModule<P>;
  /** The default export of components/<name>.tsx. */
  view: ComponentType<ComponentViewProps<P>>;
  props?: P;
  /** Of the person who looks at it. */
  roles: string[];
  lang?: 'en' | 'tr';
  /** By object; each with `id`, `record_name` and `version`. */
  records?: Record<string, DocLike[]>;
  /** What each signal says now: `{ temperature: { m1: 61.5 } }`, by the id of the record or the key. */
  signals?: Record<string, Record<string, SignalValue['value']>>;
  /**
   * What each route answers (D-421): `{ free_rooms: (takes) => [...] }`. It may throw a
   * `SourceError`, and change `drawn.source.records`; each call stands in `drawn.source.writes`.
   */
  routes?: Record<string, (takes: Record<string, unknown>) => unknown>;
}

export interface Drawn {
  /** Stands in `document.body` until `close()`. */
  element: HTMLElement;
  /** `records` as they are now, `writes` as lines, `failures` by id for what shall be refused. */
  source: FakeSource;
  close(): void;
}

/** What jsdom lacks and the dialogs use for pointer and scroll handling. */
function fillIn(): void {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  proto['hasPointerCapture'] ??= () => false;
  proto['releasePointerCapture'] ??= () => undefined;
  proto['scrollIntoView'] ??= () => undefined;
  globalThis.ResizeObserver ??= class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
}

export async function drawView<P = Record<string, unknown>>(o: DrawOptions<P>): Promise<Drawn> {
  fillIn();
  registerComponent(o.name, o.module);
  registerComponentView(o.name, o.view);
  const lang = o.lang ?? 'en';
  const page: PageDef = {
    name: 'drawn',
    type: 'page',
    label: {},
    columns: 1,
    blocks: [{ kind: 'component', name: o.name, props: { ...o.props }, span: 1, spanMd: 1 }],
  };
  const { model } = o;
  const source = fakeSource({
    model,
    roles: o.roles,
    signedIn: true,
    records: structuredClone(o.records ?? {}),
  });
  if (o.signals)
    source.signals = (watch) =>
      Promise.resolve(
        watch.flatMap(({ signal, key }) => {
          const readers = model.app.signals?.find((s) => s.name === signal)?.read ?? [];
          if (!readers.some((r) => o.roles.includes(r))) return [];
          return Object.entries(o.signals?.[signal] ?? {})
            .filter(([k]) => key === undefined || k === key)
            .map(([k, value]) => {
              const at = new Date().toISOString();
              return { signal, key: k, value, at, age: 0, stale: false };
            });
        }),
      );
  const unanswered = (name: string) =>
    new Error(`drawView has no answer of ${name}: routes: { ${name}: (takes) => … }`);
  for (const name of o.module.calls ?? [])
    if (routeFor(model.app.routes, name, o.roles)?.method === 'get' && !o.routes?.[name])
      throw unanswered(name);
  source.route = async ({ name, method }, takes) => {
    const answer = o.routes?.[name];
    if (!answer) {
      // The view says only that it failed.
      console.error(unanswered(name));
      throw unanswered(name);
    }
    (method === 'post' ? source.writes : source.calls).push(
      `route ${name} ${JSON.stringify(takes)}`,
    );
    return structuredClone(await answer(takes));
  };
  const me = await source.me();
  const nothing = () => undefined;
  const state: AppState = {
    model,
    source,
    me,
    lang,
    langs: [lang],
    setLang: nothing,
    theme: 'light',
    setTheme: nothing,
    signOut: () => Promise.resolve(),
    reload: nothing,
    reloadModel: () => Promise.resolve(),
  };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const Page = () => {
    const q = useQuery({
      queryKey: ['page', 'drawn'],
      queryFn: () =>
        loadDashboard(source, model, page, { lang, roles: me.roles, userId: me.user.id }),
    });
    if (q.isError) return <ErrorState lang={lang} lines={[String(q.error)]} />;
    // None: the person may not read what the component shows.
    const block = q.data?.blocks[0] as ComponentBlockModel | undefined;
    return block ? <ComponentBlock b={block} card="" /> : null;
  };
  const element = document.createElement('div');
  document.body.append(element);
  const root = createRoot(element);
  root.render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AppContext.Provider value={state}>
          <Page />
        </AppContext.Provider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return {
    element,
    source,
    close: () => {
      root.unmount();
      element.remove();
      client.clear();
    },
  };
}
