// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Ctx, RecordService } from '../data/records.js';
import type { HookCalls } from './calls.js';
import type { HookRecords } from './types.js';

const LIST_KEYS = ['filter', 'where', 'sort', 'limit', 'offset'];

/** `list(object, { status: 'open' })` used to return every record (faz-17/04c1). */
function checkList(object: string, query: unknown): void {
  if (query === undefined) return;
  const at = `ctx.records.list('${object}')`;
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
export function hookRecords(svc: RecordService, ctx: Ctx, calls: HookCalls): HookRecords {
  const at = (fn: string, object: string) => `ctx.records.${fn}('${object}')`;
  return {
    get: (o, id) => calls.call(at('get', o), () => svc.get(ctx, o, id)),
    list: (o, query) =>
      calls.call(at('list', o), async () => {
        checkList(o, query);
        return svc.list(ctx, o, query);
      }),
    insert: (o, input) =>
      calls.call(at('insert', o), () => svc.insert(ctx, o, input, { system: true })),
    update: (o, id, patch) =>
      calls.call(at('update', o), async () => {
        if (!Number.isInteger((patch as { version?: unknown } | undefined)?.version))
          throw new Error(
            `ctx.records.update('${o}'): the patch needs the version read, { version: rec.version, ... }`,
          );
        return svc.update(ctx, o, id, patch, { system: true });
      }),
    remove: (o, id, version) => calls.call(at('remove', o), () => svc.remove(ctx, o, id, version)),
  };
}
