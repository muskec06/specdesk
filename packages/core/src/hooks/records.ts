// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Ctx, Input, RecordService } from '../data/records.js';
import type { HookCalls } from './calls.js';
import type { HookRecords } from './types.js';

const LIST_KEYS = ['filter', 'where', 'sort', 'limit', 'offset'];

/** For a hook of before_save or of a transition that writes the record it runs for. */
export const OWN_RECORD =
  'this record is written after the hook; change the fields of doc instead, as in doc.note = "x"';

/** The same for a transition of it. */
export const OWN_STEP =
  'this record is written after the hook; run its transition in the after_save hook';

/** In a route with `method: get` (D-420). */
export const ONLY_READS = 'a route with method: get only reads; write in one with method: post';

/** `list(object, { status: 'open' })` used to return every record (faz-17/04c1). */
function checkList(name: string, object: string, query: unknown): void {
  if (query === undefined) return;
  const at = `${name}.list('${object}')`;
  if (typeof query !== 'object' || query === null || Array.isArray(query))
    throw new Error(`${at}: the query is an object, e.g. { filter: { status: 'open' } }`);
  const wrong = Object.keys(query).find((k) => !LIST_KEYS.includes(k));
  if (wrong !== undefined)
    throw new Error(
      `${at}: unknown key '${wrong}'; write { filter: { ${wrong}: value } } (keys: ${LIST_KEYS.join(', ')})`,
    );
}

/**
 * `ctx.records` of hooks and jobs: full access as `ctx`, platform writes. Hooks are plain
 * TypeScript that nobody type-checks for an agent, so wrong calls say what is wrong.
 */
export function hookRecords(
  svc: RecordService,
  ctx: Ctx,
  calls: HookCalls,
  /** The record this hook runs for, when it is written only after the hook. */
  pending?: { object: string; id: unknown },
  /** Of a route (D-420): under another name, with the rights of `ctx`, or for reading alone. */
  how: { at?: string; caller?: boolean; reads?: boolean } = {},
): HookRecords {
  const name = how.at ?? 'ctx.records';
  const at = (fn: string, object: string) => `${name}.${fn}('${object}')`;
  const system = how.caller ? {} : { system: true };
  const writes = (fn: string, object: string) => {
    if (how.reads) throw new Error(`${at(fn, object)}: ${ONLY_READS}`);
  };
  /** Such a write would only make the save itself fail, as somebody else's change. */
  const notItself = (fn: string, object: string, id: string) => {
    if (pending && pending.object === object && pending.id === id)
      throw new Error(`${at(fn, object)}: ${OWN_RECORD}`);
  };
  return {
    get: (o, id) => calls.call(at('get', o), () => svc.get(ctx, o, id)),
    list: (o, query) =>
      calls.call(at('list', o), async () => {
        checkList(name, o, query);
        return svc.list(ctx, o, query);
      }),
    insert: (o, input) =>
      calls.call(at('insert', o), async () => {
        writes('insert', o);
        return svc.insert(ctx, o, input, system);
      }),
    update: (o, id, patch) =>
      calls.call(at('update', o), async () => {
        writes('update', o);
        notItself('update', o, id);
        const { version } = (patch as { version?: unknown } | undefined) ?? {};
        // `version: rec.version` of a record that is not there is a mistake, not "any version".
        if (version === undefined && !('version' in (patch ?? {})))
          return svc.update(ctx, o, id, { ...patch, version: 0 }, { ...system, latest: true });
        if (!Number.isInteger(version))
          throw new Error(
            `${at('update', o)}: version is the number read, { version: rec.version, ... }`,
          );
        return svc.update(ctx, o, id, patch as Input & { version: number }, system);
      }),
    remove: (o, id, version) =>
      calls.call(at('remove', o), async () => {
        writes('remove', o);
        notItself('remove', o, id);
        return svc.remove(ctx, o, id, version);
      }),
    transition: (o, id, name, values) =>
      calls.call(at('transition', o), async () => {
        writes('transition', o);
        if (pending && pending.object === o && pending.id === id)
          throw new Error(`${at('transition', o)}: ${OWN_STEP}`);
        return svc.transition(ctx, o, id, name, undefined, {
          ...system,
          ...(values === undefined ? {} : { values }),
        });
      }),
  };
}
