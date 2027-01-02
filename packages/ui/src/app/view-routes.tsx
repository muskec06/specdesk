// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Routes of the app in the views of its components (D-421): `useRoute` asks one that reads,
 * `useCall` calls one that writes. Who may, what may be sent and what comes back is for app.yaml
 * to say; a refusal stands where those of `useRecords` and `useActions` stand.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useContext, useRef, useState } from 'react';
import { asObject, contextOf, routeFor, sent, type ComponentContext } from '../model/components.js';
import type { DocLike } from '../model/source.js';
import { fmtOf, linkTargets, loadTitles, type ViewOptions } from '../model/views.js';
import { useApp } from './context.js';
import { ViewHostContext } from './view-host.js';
import { NO_TITLES, problemsOf, type ViewProblem } from './view-records.js';

/** A route as hooks/_types.d.ts has it: `useRoute<Routes['free_rooms']>('free_rooms', …)`. */
export interface RouteTypes {
  sends: object;
  gives: unknown;
}

export interface ViewRoute<G> {
  /** What it gives; undefined while nothing came, and for who may not call it. */
  data: G | undefined;
  /** The person's roles may call it. */
  may: boolean;
  loading: boolean;
  problems: ViewProblem[];
  /** Formats what it gives, links by their titles. */
  ctx: ComponentContext;
}

export interface ViewCall<R extends RouteTypes> {
  may: boolean;
  /** It is on its way: rest the buttons. */
  busy: boolean;
  /** Why the last call was refused, each with the value it is about; empty again with the next one. */
  problems: ViewProblem[];
  clear(): void;
  /** Gives the answer, or undefined when it was refused: see `problems`. */
  call(takes: R['sends']): Promise<R['gives'] | undefined>;
}

function useReach(name: string, hook: string, method: 'get' | 'post') {
  const { model, me, lang, source } = useApp();
  const host = useContext(ViewHostContext);
  if (!host) throw new Error(`${hook} works in a block of a page, not in a field widget`);
  if (!host.calls.includes(name))
    throw new Error(
      `component '${host.name}' calls ${name}: export const calls = ['${name}'] as const in its .ts`,
    );
  const route = routeFor(model.app.routes, name, me.roles);
  if (route && route.method !== method)
    throw new Error(`${hook}('${name}'): its method is ${route.method}`);
  const o: ViewOptions = { lang, roles: me.roles, userId: me.user.id };
  /** The words of its values come first: an object may have the same name. */
  const spec = {
    app: model.app,
    objects: route ? [asObject(route, 'takes'), ...model.objects] : model.objects,
  };
  return { model, source, lang, host, route, o, spec };
}

/**
 * What a route with `method: get` gives for these values. Values the view leaves out come from the
 * filters of the page with the same name. Asked again when a record of the app changes.
 */
export function useRoute<R extends RouteTypes = RouteTypes>(
  name: string,
  takes: R['sends'] = {},
): ViewRoute<R['gives']> {
  const { model, source, lang, host, route, o, spec } = useReach(name, 'useRoute', 'get');
  const values = route ? sent(route, takes, host.chosen) : {};
  const gives = route && asObject(route, 'gives');
  const q = useQuery({
    queryKey: ['route', name, values, lang],
    queryFn: async () => {
      const data = await source.route!(route!, values);
      const rows = (Array.isArray(data) ? data : [data]) as DocLike[];
      return { data, titles: await loadTitles(source, model, linkTargets(gives!, rows)) };
    },
    enabled: route !== undefined,
    // Other values show the answer before until their own is there.
    placeholderData: (before) => before,
  });
  return {
    data: q.data?.data as R['gives'] | undefined,
    may: route !== undefined,
    loading: route !== undefined && q.isPending,
    problems: q.isError ? problemsOf(q.error, name, lang, spec) : [],
    ctx: contextOf(
      gives,
      fmtOf(model, o, q.data?.titles ?? NO_TITLES),
      undefined,
      model.objects,
      model.app.routes,
    ),
  };
}

/** Whatever shows records: nobody can say which ones the function of a route wrote. */
const SHOWS_RECORDS = new Set(
  'activity board calendar form history list notifications page pick print related report route work'.split(
    ' ',
  ),
);

/** Calls a route with `method: post`; what it wrote is read again wherever it is shown. */
export function useCall<R extends RouteTypes = RouteTypes>(name: string): ViewCall<R> {
  const { source, lang, route, spec } = useReach(name, 'useCall', 'post');
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const [problems, setProblems] = useState<ViewProblem[]>([]);
  return {
    may: route !== undefined,
    busy,
    problems,
    clear: () => setProblems([]),
    call: async (takes) => {
      if (running.current || !route) return undefined;
      running.current = true;
      setBusy(true);
      setProblems([]);
      try {
        return await source.route!(route, sent(route, takes, {}));
      } catch (e) {
        setProblems(problemsOf(e, name, lang, spec));
        return undefined;
      } finally {
        void client.invalidateQueries({
          predicate: (q) => SHOWS_RECORDS.has(String(q.queryKey[0])),
        });
        running.current = false;
        setBusy(false);
      }
    },
  };
}
